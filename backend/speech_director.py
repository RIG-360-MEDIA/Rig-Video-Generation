"""
speech_director.py
──────────────────
The "speech direction" layer that sits between clean broadcast prose
(from the LLM) and the TTS engine call. Its job is to extract the most
natural, professional, expressive speech the engine is capable of —
without modifying any engine adapter.

Why this exists:
  Engines that get raw text guess every pause length, every emphasis,
  every prosodic shift. The result is flat, inconsistent, and varies
  unpredictably across engines (Voxtral vs Fish vs Edge each guess
  differently). A real broadcast anchor doesn't guess — they DIRECT
  every phrase: where to slow down, where to land a number, where to
  drop pitch on the closer. This module does the same to our text.

What it produces:
  A ``DirectedOutput`` carrying three fields that every existing engine
  adapter already understands:
    • text:           the script as the engine sees it (raw or marked up)
    • tone_preset:    a style key the engine maps to its native tags
    • manual_tags:    additional inline tags for fine control (Fish only)
    • speaking_rate:  per-section pace override (engines that support it)

How it works (engine-agnostic core, engine-aware rendering):
  Direction analysis is the same regardless of engine — we parse the
  prose into "moves" (a sequence of text spans + pause markers, with
  section + emphasis annotations). Then ``render_for(engine_type)``
  serialises those moves into engine-native control:

    • Fish (S2 Pro v2 / 1.5)
        Their primary engine. Fish's tag system + cloned voice gives
        the most realism — we use [tone tags] for style baseline,
        surgical [emphasis] / [break:Nms] tags ONLY where the
        director identified them, and never over-tag (which would
        fight Fish's natural prosody).

    • XTTS v2
        Cloning-based; tone follows reference. The director's main
        contribution is speaking_rate (overall + slowed signoff)
        and ensuring the script preserves punctuation Fish/XTTS
        both honour.

    • Voxtral TTS
        Preset-voice; very limited control. We pass speaking_rate
        and the cleaned script — nothing more, because the preset
        already encodes professional broadcast tone.

    • Edge TTS
        Cloud preset. Lowest priority engine. Render path exists
        for completeness but is intentionally minimal (set rate
        and keep the script clean).

Feature flag:
  When ``SPEECH_DIRECTION_ENABLED`` is False (default), the director's
  ``direct()`` returns a passthrough DirectedOutput — same behaviour as
  today. This lets us ship the new code without changing observable
  audio until we've verified each engine's render path on the live
  GPU. Turning it on is one env var flip.

Documentation:
  See ``docs/speech-direction.md`` for the design rationale, calibration
  rationale for pause lengths, and the prompt-side conventions (ALL-CAPS
  for emphasis, ellipsis for dramatic pause) that this module reads.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from typing import List, Literal, Optional, Tuple

from config import get_settings
from engine.base_engine import EngineType

logger = logging.getLogger(__name__)


# ── Public types ──────────────────────────────────────────────────────────


StyleIntent = Literal[
    "neutral",         # default — balanced, broadcast-standard pace
    "urgent",          # short, punchy, slightly faster, more emphasis
    "investigative",   # measured, deliberate, slight pitch drop
    "human",           # warm, slower, dramatic pauses
    "analytical",      # precise, clear, controlled
]

PauseIntensity = Literal["light", "natural", "dramatic"]
EmphasisIntensity = Literal["subtle", "natural", "strong"]


@dataclass
class DirectionSettings:
    """Caller-facing knobs that tune the director's output.

    Every field is optional with a sane default — the director produces
    professional broadcast audio with all defaults.
    """

    style_intent: StyleIntent = "neutral"
    pause_intensity: PauseIntensity = "natural"
    emphasis_intensity: EmphasisIntensity = "natural"
    # Overrides the per-style baseline. None = use baseline.
    # Range clamped to [0.85, 1.15] internally — outside that is
    # broadcast-unsafe (too slow → sluggish, too fast → breathless).
    speaking_rate_override: Optional[float] = None


@dataclass
class DirectedOutput:
    """What the director produces — one per (text, engine) pair.

    These map 1:1 onto the existing GenerationRequest fields so the
    engines need zero code changes. The main.py /generate handler
    copies these onto the request before calling engine.generate().
    """

    text: str
    tone_preset: Optional[str] = None
    manual_tags: Optional[str] = None
    speaking_rate: float = 1.0
    # Per-style Fish inference parameters (Task #67). Populated by the
    # Fish renderer; left None by all other renderers (engines that
    # don't consume them silently ignore). Calibrated for broadcast
    # quality; engines that ignore them are unaffected.
    inference_temperature: Optional[float] = None
    inference_top_p: Optional[float] = None
    inference_repetition_penalty: Optional[float] = None
    # Diagnostic / observability — never sent to the engine, surfaced
    # to logs and (optionally) frontend so a future "see how the
    # director read your script" panel can render it.
    direction_notes: List[str] = field(default_factory=list)


# ── Calibrated tables (single source of truth) ────────────────────────────


# Style intent → tone_preset key understood by Fish's TONE_PRESETS map +
# baseline speaking_rate that fits a professional anchor for that style.
#
# These values are calibrated against typical news-channel pacing
# (NDTV / BBC World / Aaj Tak) and ARE editable — env vars override
# is intentionally NOT added here because changing these would require
# corresponding prompt tweaks (calm urgency reads wrong; analytical
# excitement reads wrong). Keep the style ↔ preset coupling explicit.
_STYLE_BASELINE: dict = {
    "neutral":        {"tone_preset": "professional",  "rate": 1.00},
    "urgent":         {"tone_preset": "breaking_news", "rate": 1.04},
    "investigative":  {"tone_preset": "calm",          "rate": 0.96},
    "human":          {"tone_preset": "soft_feature",  "rate": 0.94},
    "analytical":     {"tone_preset": "professional",  "rate": 0.98},
}


# Per-style Fish inference parameters (Task #67). Calibrated against
# Fish Speech docs + broadcast use cases:
#
#   • temperature  — lower (0.5-0.7) for stable broadcast voice,
#                    higher (0.7-0.85) for expressive content.
#   • top_p        — 0.85 typical, 0.92 for human-interest (more
#                    expressive prosody variation).
#   • repetition_penalty — 1.2-1.3 prevents loops without flattening
#                    natural prosody patterns.
#
# These are consumed by Fish (1.5 + S2 Pro V2) engines via the
# GenerationRequest.inference_* fields. Other engines silently ignore.
# Tuning these requires GPU A/B testing — the values below are a
# conservative broadcast-safe starting point.
_STYLE_INFERENCE_PARAMS: dict = {
    "neutral":       {"temperature": 0.70, "top_p": 0.88, "repetition_penalty": 1.20},
    "urgent":        {"temperature": 0.65, "top_p": 0.85, "repetition_penalty": 1.25},
    "investigative": {"temperature": 0.68, "top_p": 0.86, "repetition_penalty": 1.22},
    "human":         {"temperature": 0.75, "top_p": 0.92, "repetition_penalty": 1.20},
    "analytical":    {"temperature": 0.65, "top_p": 0.85, "repetition_penalty": 1.22},
}


# Pause durations in ms per (punctuation kind, intensity). The director
# converts these into engine-specific markup — Fish gets [break:Nms],
# Edge gets <break time="Nms"/>, XTTS/Voxtral get the underlying
# punctuation in the text (they already honour it natively, just less
# precisely).
_PAUSE_MS: dict = {
    "comma":      {"light": 100, "natural": 150, "dramatic": 200},
    "semicolon":  {"light": 200, "natural": 300, "dramatic": 400},
    "period":     {"light": 250, "natural": 400, "dramatic": 600},
    "em_dash":    {"light": 150, "natural": 250, "dramatic": 400},
    "ellipsis":   {"light": 400, "natural": 700, "dramatic": 1000},
    "paragraph":  {"light": 500, "natural": 800, "dramatic": 1200},
    # The "signoff" pause is the deliberate beat BEFORE the closing
    # sentence — it gives the listener a chance to register the body
    # of the script before the closer lands.
    "signoff":    {"light": 600, "natural": 900, "dramatic": 1400},
}


# Speaking-rate multipliers for the special sections. The hook gets a
# small slowdown (so the opening lands), the signoff gets a bigger one
# (so the close feels final, not rushed).
_HOOK_RATE_MULT = 0.95
_SIGNOFF_RATE_MULT = 0.90


# Emphasis-intensity multipliers — Fish's [emphasis] tag is a single
# binary signal (on/off), but the DIRECTOR can choose whether to add it
# in the first place based on intensity. "Subtle" only emphasises words
# that are unmistakable signals (ALL-CAPS); "strong" also emphasises
# weight words like "killed", "dead", "none".
_WEIGHT_WORDS = {
    "dead", "killed", "none", "never", "condemned", "guilty",
    "destroyed", "lost", "missing", "broken", "fatal",
    "मौत", "मृत्यु", "गिरफ्तार", "विस्फोट", "हादसा",  # Hindi
}


# ── Public API ────────────────────────────────────────────────────────────


def is_enabled() -> bool:
    """True when SPEECH_DIRECTION_ENABLED env var is set."""
    return getattr(get_settings(), "SPEECH_DIRECTION_ENABLED", False)


def direct(
    text: str,
    engine_type: EngineType,
    settings: DirectionSettings,
    language: Optional[str] = None,
) -> DirectedOutput:
    """Convert a clean broadcast script into engine-native directed text.

    NEVER raises. On any internal error (malformed input, unknown engine,
    etc.) returns a passthrough DirectedOutput so the request still
    succeeds — direction is an enhancement, not a hard dependency.

    When the SPEECH_DIRECTION_ENABLED feature flag is OFF, returns a
    passthrough with the engine's existing tone_preset machinery
    untouched. This is the "safe to deploy" mode.

    Args:
        text: The clean broadcast prose from the LLM (or the user).
        engine_type: Which engine will consume the output. Determines
            the rendering style (Fish tags vs Edge SSML vs Voxtral
            speed-only vs XTTS speed-only).
        settings: Caller-facing tuning knobs (style intent, intensities,
            rate override).
        language: Two-letter language code ("en", "hi", "hinglish").
            Used for language-specific weight-word matching. Optional.

    Returns:
        DirectedOutput with text + tone_preset + manual_tags +
        speaking_rate populated. The caller copies these onto the
        GenerationRequest unconditionally — None values mean "let
        the engine use its default".
    """
    if not is_enabled():
        return DirectedOutput(text=text, direction_notes=["direction disabled"])

    try:
        analysis = _analyse(text, settings, language)
        if engine_type in (EngineType.FISH_S2_PRO_V2, EngineType.FISH_S2_PRO):
            return _render_for_fish(analysis, settings)
        if engine_type == EngineType.XTTS_V2:
            return _render_for_xtts(analysis, settings)
        if engine_type == EngineType.VOXTRAL_TTS:
            return _render_for_voxtral(analysis, settings)
        if engine_type == EngineType.EDGE_TTS:
            return _render_for_edge(analysis, settings)
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "speech_director: rendering failed (%s) — returning passthrough",
            exc,
        )

    # Unknown engine or rendering error — passthrough.
    return DirectedOutput(text=text, direction_notes=["passthrough fallback"])


# ── Internal: analysis ────────────────────────────────────────────────────


@dataclass
class _Span:
    """One segment of text (a sentence or sentence-fragment) with the
    annotations the renderers consume."""

    text: str
    is_hook: bool = False
    is_signoff: bool = False
    emphasised_words: List[str] = field(default_factory=list)


@dataclass
class _Analysis:
    """Engine-agnostic representation of a directed script."""

    spans: List[_Span]
    style: StyleIntent
    pause_intensity: PauseIntensity
    emphasis_intensity: EmphasisIntensity
    baseline_rate: float
    signoff_rate: float


_SENTENCE_SPLIT = re.compile(r"(?<=[.!?…])\s+")
_ALL_CAPS_WORD = re.compile(r"\b([A-Z]{3,})\b")  # 3+ letter all-caps


def _clamp_rate(value: float) -> float:
    """Keep speaking rate in broadcast-safe bounds [0.85, 1.15]."""
    return max(0.85, min(1.15, value))


def _analyse(
    text: str,
    settings: DirectionSettings,
    language: Optional[str],
) -> _Analysis:
    """Split prose into spans and annotate hook / signoff / emphasis.

    Deliberately conservative: only marks spans we are SURE about.
    The hook is always the first sentence of the first paragraph.
    The signoff is the last sentence of the last paragraph. If the
    script has fewer than 2 sentences total, no special sections.
    """
    baseline = _STYLE_BASELINE.get(settings.style_intent, _STYLE_BASELINE["neutral"])
    base_rate = settings.speaking_rate_override
    if base_rate is None:
        base_rate = baseline["rate"]
    base_rate = _clamp_rate(base_rate)

    # Split into paragraphs first (preserves the section signal) then
    # into sentences within each paragraph.
    paragraphs = [p.strip() for p in text.split("\n\n") if p.strip()]
    spans: List[_Span] = []
    for p_idx, para in enumerate(paragraphs):
        sentences = [s.strip() for s in _SENTENCE_SPLIT.split(para) if s.strip()]
        for s_idx, sent in enumerate(sentences):
            spans.append(_Span(text=sent))

    if len(spans) >= 2:
        spans[0].is_hook = True
        spans[-1].is_signoff = True

    # Emphasis detection
    intensity = settings.emphasis_intensity
    for span in spans:
        for caps in _ALL_CAPS_WORD.findall(span.text):
            span.emphasised_words.append(caps)
        if intensity == "strong":
            # Also pick up weight words for strong emphasis
            for word in re.findall(r"\b\w+\b", span.text.lower()):
                if word in _WEIGHT_WORDS:
                    span.emphasised_words.append(word)

    return _Analysis(
        spans=spans,
        style=settings.style_intent,
        pause_intensity=settings.pause_intensity,
        emphasis_intensity=intensity,
        baseline_rate=base_rate,
        signoff_rate=_clamp_rate(base_rate * _SIGNOFF_RATE_MULT),
    )


# ── Renderers — one per engine family ────────────────────────────────────


def _render_for_fish(
    a: _Analysis,
    settings: DirectionSettings,
) -> DirectedOutput:
    """Fish (1.5 / S2 Pro V2) — our primary engine. Conservative
    rendering: Fish's cloned voice carries most of the realism on its
    own. We supply ONLY the signals Fish needs that it can't infer:

      • tone_preset — sets the overall style baseline (Fish's tone tags)
      • speaking_rate — global pace, propagated via voice profile
      • [break:Nms] — exactly ONE inline pause before the closing
        sentence, so the signoff lands with finality

    What we deliberately DON'T do for Fish:
      • Inline [emphasis] tags — Fish already emphasises ALL-CAPS
        words naturally; an extra tag fights against that prosody
      • Inline [slow] tags mid-text — speaking_rate is a cleaner,
        uniform pace control with no compounding side-effects
      • Per-sentence tags — too many tags confuse Fish's planner

    DESIGN PRINCIPLE: Fish gives the best results when the prose is
    clean and the natural reference voice does the work. Tag minimally.
    """
    baseline = _STYLE_BASELINE.get(a.style, _STYLE_BASELINE["neutral"])
    tone_preset = baseline["tone_preset"]
    infer = _STYLE_INFERENCE_PARAMS.get(a.style, _STYLE_INFERENCE_PARAMS["neutral"])

    signoff_pause_ms = _PAUSE_MS["signoff"][a.pause_intensity]

    # Reconstruct the directed text. Single inline marker — the signoff
    # beat — and that's it. Everything else flows from tone_preset +
    # speaking_rate, which the engine wires up via existing fields.
    pieces: List[str] = []
    notes: List[str] = []
    for i, span in enumerate(a.spans):
        if span.is_signoff and i > 0:
            pieces.append(f"[break:{signoff_pause_ms}ms]")
            notes.append(f"signoff beat ({signoff_pause_ms}ms) before close")
        pieces.append(span.text)

    directed_text = " ".join(pieces).strip()
    rate = a.baseline_rate

    notes.insert(
        0,
        f"fish render: style={a.style} rate={rate:.2f} preset={tone_preset} "
        f"temp={infer['temperature']} top_p={infer['top_p']} "
        f"rep_pen={infer['repetition_penalty']}",
    )
    return DirectedOutput(
        text=directed_text,
        tone_preset=tone_preset,
        manual_tags=None,
        speaking_rate=rate,
        inference_temperature=infer["temperature"],
        inference_top_p=infer["top_p"],
        inference_repetition_penalty=infer["repetition_penalty"],
        direction_notes=notes,
    )


def _render_for_xtts(
    a: _Analysis,
    settings: DirectionSettings,
) -> DirectedOutput:
    """XTTS v2 — cloning-based, tone follows reference. Our main lever
    is ``speed`` (the engine's speaking_rate parameter). Punctuation
    in the text already handles pauses well at XTTS's level.

    We DO NOT add inline tags — XTTS would read them verbatim
    (e.g. "open bracket emphasis close bracket"). The text stays
    clean prose; only the rate parameter and tone_preset move.
    """
    baseline = _STYLE_BASELINE.get(a.style, _STYLE_BASELINE["neutral"])

    notes = [
        f"xtts render: style={a.style} rate={a.baseline_rate:.2f}",
        "no inline tags (XTTS reads them as text)",
    ]
    return DirectedOutput(
        text=" ".join(s.text for s in a.spans),
        tone_preset=baseline["tone_preset"],
        manual_tags=None,
        speaking_rate=a.baseline_rate,
        direction_notes=notes,
    )


def _render_for_voxtral(
    a: _Analysis,
    settings: DirectionSettings,
) -> DirectedOutput:
    """Voxtral — preset-voice. Very limited control. The preset voice
    already encodes professional Hindi/Hinglish broadcast tone, so the
    director's only contribution is speaking_rate.

    Like XTTS, we never inject tags — Voxtral would read them verbatim.
    """
    notes = [
        f"voxtral render: style={a.style} rate={a.baseline_rate:.2f}",
        "preset voice — minimal direction control available",
    ]
    return DirectedOutput(
        text=" ".join(s.text for s in a.spans),
        tone_preset=None,  # Voxtral doesn't consume our tone_preset map
        manual_tags=None,
        speaking_rate=a.baseline_rate,
        direction_notes=notes,
    )


def _render_for_edge(
    a: _Analysis,
    settings: DirectionSettings,
) -> DirectedOutput:
    """Edge TTS — lowest priority, draft-only. Renderer exists for
    completeness but is intentionally minimal. Edge supports SSML in
    principle, but our /generate path passes Edge raw text today;
    full SSML wiring is deferred until the primary engines are tuned.

    For now: pass clean text + a speaking rate hint via the voice
    profile. The Edge engine itself maps speaking_rate to its
    output_format parameter when supported.
    """
    notes = [
        f"edge render: style={a.style} rate={a.baseline_rate:.2f}",
        "edge is a draft fallback — minimal direction applied",
    ]
    return DirectedOutput(
        text=" ".join(s.text for s in a.spans),
        tone_preset=None,
        manual_tags=None,
        speaking_rate=a.baseline_rate,
        direction_notes=notes,
    )


__all__ = [
    "DirectionSettings",
    "DirectedOutput",
    "StyleIntent",
    "PauseIntensity",
    "EmphasisIntensity",
    "direct",
    "is_enabled",
]
