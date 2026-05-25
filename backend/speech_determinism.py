"""
speech_determinism.py
─────────────────────
Two pieces of the "same input → same audio" guarantee:

  1. Seed derivation
     Hash the request fingerprint into a stable 32-bit seed. The seed
     is passed to each engine that supports seeded sampling (Fish,
     Voxtral, XTTS). Edge TTS is already deterministic for fixed
     inputs. With this in place, every regeneration of an unchanged
     script + voice + style produces audibly identical audio.

  2. Output content cache
     Cache directory keyed by the same fingerprint. On /generate,
     check the cache; if hit, copy to the request's output_path and
     skip the engine call entirely — instant response, identical
     bytes. On miss, generate then store the result.

Why this design (instead of multi-shot / random-seed-per-call):
  Determinism is a feature, not a side effect. Newsrooms accept a
  take and expect it to stay accepted. Regenerating to "see if it
  sounds better" without changing the input is not quality control —
  it's noise. We tune parameters so the first take is great, seed it
  so it's reproducible, cache it so it's free to recall.

Feature flag:
  ``SPEECH_DETERMINISM_ENABLED`` (default True). When False, seed is
  None (engines use random) and cache is bypassed. Useful for A/B
  testing or debugging.

Safety:
  All public functions catch their own exceptions and degrade
  gracefully — a failure in this module never breaks /generate, at
  worst it falls back to today's random-seed behaviour.
"""

from __future__ import annotations

import hashlib
import logging
import shutil
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

logger = logging.getLogger(__name__)


# ── Public API: seed derivation ───────────────────────────────────────────


@dataclass(frozen=True)
class Fingerprint:
    """The canonical identity of one generation request.

    Two requests with the same fingerprint MUST produce identical audio
    (when determinism is enabled). Order and case matter — the values
    here are stringified deterministically.
    """

    text: str
    profile_id: str
    style_intent: str
    speaking_rate: float
    engine: str
    output_format: str
    language: str
    # Inference params bucketed (NOT exact floats) so micro-differences
    # don't bust the cache for identical-feeling requests.
    temp_bucket: int     # round(temp * 100)
    top_p_bucket: int    # round(top_p * 100)
    rep_pen_bucket: int  # round(rep_pen * 100)

    def canonical(self) -> str:
        """Stable serialisation suitable for hashing."""
        return "|".join([
            f"text={self.text}",
            f"profile={self.profile_id}",
            f"style={self.style_intent}",
            f"rate={round(self.speaking_rate, 3)}",
            f"engine={self.engine}",
            f"fmt={self.output_format}",
            f"lang={self.language}",
            f"temp={self.temp_bucket}",
            f"topp={self.top_p_bucket}",
            f"reppen={self.rep_pen_bucket}",
        ])

    def sha256(self) -> str:
        """Hex digest — used as the cache key file name."""
        return hashlib.sha256(self.canonical().encode("utf-8")).hexdigest()

    def seed(self) -> int:
        """Deterministic 32-bit seed for engine sampling.

        Derived from the same hash as the cache key, so a cache hit and
        a fresh generation with the same seed produce the same audio.
        Range [0, 2**31 - 1] — engines like vLLM expect a non-negative
        32-bit int.
        """
        digest = self.sha256()
        # Use the first 8 hex chars → 32 bits, masked to non-negative
        return int(digest[:8], 16) & 0x7FFF_FFFF


def is_determinism_enabled() -> bool:
    try:
        from config import get_settings  # noqa: PLC0415
        return getattr(get_settings(), "SPEECH_DETERMINISM_ENABLED", True)
    except Exception:  # noqa: BLE001
        return True


def is_cache_enabled() -> bool:
    try:
        from config import get_settings  # noqa: PLC0415
        return getattr(get_settings(), "OUTPUT_CACHE_ENABLED", True)
    except Exception:  # noqa: BLE001
        return True


def build_fingerprint(
    *,
    text: str,
    profile_id: str,
    style_intent: Optional[str],
    speaking_rate: float,
    engine: str,
    output_format: str,
    language: str,
    temperature: Optional[float] = None,
    top_p: Optional[float] = None,
    repetition_penalty: Optional[float] = None,
) -> Fingerprint:
    """Build a Fingerprint from a /generate request's resolved fields."""
    return Fingerprint(
        text=text.strip(),
        profile_id=profile_id,
        style_intent=(style_intent or "neutral").lower(),
        speaking_rate=float(speaking_rate),
        engine=engine,
        output_format=output_format.lower(),
        language=language.lower(),
        temp_bucket=round((temperature if temperature is not None else 0.7) * 100),
        top_p_bucket=round((top_p if top_p is not None else 0.85) * 100),
        rep_pen_bucket=round((repetition_penalty if repetition_penalty is not None else 1.2) * 100),
    )


# ── Public API: content cache ─────────────────────────────────────────────


def _cache_dir() -> Path:
    """Return the cache directory, creating it if needed.

    Lives next to the output dir so it shares the same disk-quota
    concerns. Configurable via OUTPUT_CACHE_DIR env var.
    """
    try:
        from config import get_settings  # noqa: PLC0415
        cfg_dir = getattr(get_settings(), "OUTPUT_CACHE_DIR", None)
        if cfg_dir:
            p = Path(cfg_dir)
        else:
            p = Path(__file__).resolve().parent / "output_cache"
    except Exception:  # noqa: BLE001
        p = Path(__file__).resolve().parent / "output_cache"
    p.mkdir(parents=True, exist_ok=True)
    return p


def cache_lookup(fingerprint: Fingerprint, output_format: str) -> Optional[Path]:
    """Return the cached file path if a hit exists, else None.

    NEVER raises. Returns None on any error (missing dir, corrupt
    permission, etc.) — caller falls through to engine generation.
    """
    if not is_cache_enabled():
        return None
    try:
        ext = output_format.lower()
        if ext not in ("wav", "mp3"):
            ext = "wav"
        path = _cache_dir() / f"{fingerprint.sha256()}.{ext}"
        if path.exists() and path.stat().st_size > 0:
            return path
    except Exception as exc:  # noqa: BLE001
        logger.debug("cache_lookup: ignored error %s", exc)
    return None


def cache_store(fingerprint: Fingerprint, source_path: str) -> bool:
    """Copy ``source_path`` into the cache under the fingerprint key.

    Returns True on success. NEVER raises — cache misses are a
    performance cost, never a correctness issue.
    """
    if not is_cache_enabled():
        return False
    try:
        src = Path(source_path)
        if not src.exists() or src.stat().st_size == 0:
            return False
        ext = src.suffix.lstrip(".").lower() or "wav"
        dst = _cache_dir() / f"{fingerprint.sha256()}.{ext}"
        # Atomic write: copy to .tmp then rename
        tmp = dst.with_suffix(dst.suffix + ".tmp")
        shutil.copyfile(src, tmp)
        tmp.replace(dst)
        return True
    except Exception as exc:  # noqa: BLE001
        logger.debug("cache_store: ignored error %s", exc)
        return False


def cache_deliver(cached: Path, dest_path: str) -> bool:
    """Copy a cache hit to the request's output path.

    Used by /generate to satisfy the request from cache without
    invoking the engine. Returns True on successful delivery.
    """
    try:
        shutil.copyfile(str(cached), dest_path)
        # Touch the cache file's mtime so an LRU eviction sweep sees it
        # as fresh — guarantees frequently-used clips stay cached.
        cached.touch()
        return True
    except Exception as exc:  # noqa: BLE001
        logger.warning("cache_deliver: failed %s", exc)
        return False


def cache_evict_older_than(max_age_seconds: int) -> int:
    """Remove cache entries older than ``max_age_seconds``.

    Returns the number of files removed. Safe to call from a periodic
    background task. Never raises.
    """
    removed = 0
    try:
        cutoff = time.time() - max_age_seconds
        for f in _cache_dir().iterdir():
            try:
                if f.is_file() and f.stat().st_mtime < cutoff:
                    f.unlink()
                    removed += 1
            except Exception:  # noqa: BLE001
                continue
    except Exception as exc:  # noqa: BLE001
        logger.debug("cache_evict_older_than: ignored error %s", exc)
    return removed


__all__ = [
    "Fingerprint",
    "build_fingerprint",
    "is_determinism_enabled",
    "is_cache_enabled",
    "cache_lookup",
    "cache_store",
    "cache_deliver",
    "cache_evict_older_than",
]
