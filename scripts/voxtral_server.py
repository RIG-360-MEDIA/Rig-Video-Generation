"""
voxtral_server.py
─────────────────
Custom FastAPI wrapper that exposes Mistral Voxtral-4B-TTS-2603 over HTTP
using vllm_omni's `Omni` offline pipeline.

Why this exists
  vLLM-Omni 0.19 ships Voxtral-TTS as an offline-only library — its CLI
  `vllm-omni serve` does not register the Voxtral-TTS model. The bundled
  `online_serving/voxtral_tts/` directory contains only a gradio demo.

  News Srshti's `voxtral_engine.py` adapter expects an OpenAI-style HTTP API:
      POST /v1/audio/speech
      {"model","input","voice","language","speed","response_format"}
      → audio/wav body

  This server fills that gap. It:
    1. Loads Voxtral once at startup (~30-60 s, ~12 GB VRAM).
    2. Tokenises each request via mistral-common SpeechRequest.
    3. Runs Omni.generate(...) synchronously under a lock (one in-flight
       generation at a time → keeps VRAM bounded next to Fish S2 Pro).
    4. Returns 24 kHz mono PCM16 WAV bytes.

Endpoints
  GET  /health             → {"status":"ok","model":...,"voices":[...]}
  GET  /v1/models          → OpenAI-style model list (1 entry)
  POST /v1/audio/speech    → audio/wav

Run
  Activate /home/admi/voxtral_env, then:
    python voxtral_server.py --host 0.0.0.0 --port 8091 \
        --model mistralai/Voxtral-4B-TTS-2603

Voices available (from model snapshot voice_embedding/*.pt)
  ar_male  casual_female  casual_male  cheerful_female  de_female  de_male
  es_female  es_male  fr_female  fr_male  hi_female  hi_male  it_female
  it_male  neutral_female  neutral_male  nl_female  nl_male  pt_female  pt_male
"""

from __future__ import annotations

import argparse
import io
import logging
import os
import sys
import threading
import time
from typing import Any, List, Optional

import numpy as np
import soundfile as sf
import torch
import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

# vllm-omni imports — fail loud if env not set up
from vllm import SamplingParams
from vllm_omni.entrypoints.omni import Omni

# mistral_common — must include SpeechRequest support
try:
    from mistral_common.protocol.instruct.chunk import TextChunk
    from mistral_common.protocol.speech.request import SpeechRequest
    from mistral_common.tokens.tokenizers.mistral import MistralTokenizer
except ImportError as e:
    raise SystemExit(
        "mistral-common with SpeechRequest support is required. "
        "pip install -e the repo from source. "
        f"Original error: {e}"
    )

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
log = logging.getLogger("voxtral_server")

# ─────────────────────────────────────────────────────────────────────────────
# Globals — initialised at startup
# ─────────────────────────────────────────────────────────────────────────────
MODEL_NAME: str = "mistralai/Voxtral-4B-TTS-2603"
SAMPLE_RATE: int = 24_000           # Voxtral output sample rate
MAX_TOKENS: int = 2500
# Cap VRAM usage so Fish S2 Pro v2 (the PRIMARY engine — broadcast cloning
# for all languages) gets maximum headroom on the 24 GB RTX 4090.
#
# Fish is first priority because it handles cloned voices for English AND
# Hindi AND Hinglish at broadcast quality. Voxtral is secondary — it only
# matters for the Hindi/Hinglish Quick voiceover (no-cloning) path.
#
# Math:
#   - Voxtral (4B bfloat16) at 0.4 utilization = ~9.6 GB — fits with minimal KV cache
#   - Fish at idle = ~4 GB; grows to ~12-14 GB during long generation
#   - Baseline (dwm, drivers, WSL overhead) = ~4 GB
#   - Peak total = ~24 GB (right at the ceiling but tolerable)
#
# Previously 0.5 (12 GB) was safe but left Fish only 8 GB of growth room —
# tight for 3-minute scripts. Dropping to 0.4 frees 2.4 GB for Fish's KV cache.
# Empirically verified on the RTX 4090: Voxtral 4B has a HARD FLOOR of ~12 GB.
#   - 0.40 (9.6 GB) → StageEngineCoreProc dies during init (verified)
#   - 0.45 (10.8 GB) → StageEngineCoreProc dies during init (verified)
#   - 0.50 (12.0 GB) → boots and runs (verified)
# Cannot go lower without breaking Voxtral.
GPU_MEMORY_UTILIZATION: float = 0.5
GEN_LOCK = threading.Lock()         # serialise generations → bounded VRAM

LLM: Optional[Omni] = None
INSTRUCT_TOKENIZER: Any = None
AVAILABLE_VOICES: List[str] = []
STARTED_AT: Optional[float] = None
READY: bool = False


# ─────────────────────────────────────────────────────────────────────────────
# Request / Response models (OpenAI-compatible /v1/audio/speech)
# ─────────────────────────────────────────────────────────────────────────────
class SpeechBody(BaseModel):
    model: Optional[str] = None
    input: str = Field(..., min_length=1, max_length=10_000)
    voice: str = Field(default="hi_male")
    language: Optional[str] = None               # accepted but not strictly used
    speed: Optional[float] = Field(default=1.0)  # accepted but not used (Voxtral has no speed knob)
    response_format: str = Field(default="wav")  # only "wav" supported


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────
def _scan_voices_dir() -> List[str]:
    """Return preset voice names from the model snapshot's voice_embedding/."""
    cache = os.path.expanduser("~/.cache/huggingface/hub")
    model_dir = os.path.join(
        cache,
        f"models--{MODEL_NAME.replace('/', '--')}",
        "snapshots",
    )
    voices: List[str] = []
    try:
        for snap in os.listdir(model_dir):
            vd = os.path.join(model_dir, snap, "voice_embedding")
            if os.path.isdir(vd):
                voices = sorted(
                    os.path.splitext(f)[0]
                    for f in os.listdir(vd)
                    if f.endswith(".pt")
                )
                if voices:
                    break
    except FileNotFoundError:
        pass
    return voices


def _build_inputs(text: str, voice: str) -> dict:
    """Build the Omni input dict for one preset-voice TTS request."""
    text_chunk = TextChunk(text=text)
    tokenized = INSTRUCT_TOKENIZER.encode_speech_request(
        SpeechRequest(input=text_chunk.text, voice=voice)
    )
    return {
        "additional_information": {"voice": [voice]},
        "prompt_token_ids": tokenized.tokens,
    }


def _generate_wav_bytes(text: str, voice: str) -> bytes:
    """Run one Voxtral generation and return WAV bytes (16-bit PCM mono 24 kHz)."""
    inputs = _build_inputs(text, voice)
    sampling_params = SamplingParams(max_tokens=MAX_TOKENS)
    # The example uses a 2-element list; replicate that.
    sampling_params_list = [sampling_params, sampling_params]

    with GEN_LOCK:
        t0 = time.time()
        outputs = LLM.generate([inputs], sampling_params_list)
        elapsed = time.time() - t0

    if not outputs or "audio" not in outputs[0].multimodal_output:
        raise RuntimeError("Voxtral returned no audio output")

    audio_tensor = torch.cat(outputs[0].multimodal_output["audio"])
    audio = audio_tensor.float().detach().cpu().numpy()
    # Clamp to [-1, 1] then convert to int16
    audio = np.clip(audio, -1.0, 1.0)
    audio_i16 = (audio * 32767.0).astype(np.int16)

    buf = io.BytesIO()
    sf.write(buf, audio_i16, SAMPLE_RATE, format="WAV", subtype="PCM_16")
    wav_bytes = buf.getvalue()
    log.info(
        "Generated %.2fs audio (%d bytes) in %.2fs for voice=%s text_len=%d",
        len(audio) / SAMPLE_RATE, len(wav_bytes), elapsed, voice, len(text),
    )
    return wav_bytes


# ─────────────────────────────────────────────────────────────────────────────
# FastAPI app
# ─────────────────────────────────────────────────────────────────────────────
app = FastAPI(title="Voxtral TTS HTTP wrapper", version="1.0.0")


@app.on_event("startup")
def _startup() -> None:
    global LLM, INSTRUCT_TOKENIZER, AVAILABLE_VOICES, STARTED_AT, READY
    log.info("─" * 60)
    log.info("Voxtral HTTP wrapper — loading model: %s", MODEL_NAME)
    log.info("─" * 60)
    t0 = time.time()
    tok = MistralTokenizer.from_hf_hub(MODEL_NAME)
    INSTRUCT_TOKENIZER = tok.instruct_tokenizer
    log.info("Tokenizer loaded in %.1fs", time.time() - t0)

    t0 = time.time()
    # CRITICAL: gpu_memory_utilization caps Voxtral's VRAM grab to ~12 GB
    # of the RTX 4090's 24 GB. This leaves room for Fish S2 Pro to load
    # concurrently. Without this, Omni() takes ~80%+ of the GPU and OOMs Fish.
    LLM = Omni(
        model=MODEL_NAME,
        gpu_memory_utilization=GPU_MEMORY_UTILIZATION,
    )
    log.info(
        "Voxtral model loaded in %.1fs (gpu_memory_utilization=%.2f)",
        time.time() - t0,
        GPU_MEMORY_UTILIZATION,
    )

    AVAILABLE_VOICES = _scan_voices_dir()
    log.info("Available voices (%d): %s", len(AVAILABLE_VOICES), AVAILABLE_VOICES)

    STARTED_AT = time.time()
    READY = True
    log.info("READY — listening for requests")


@app.get("/health")
def health() -> JSONResponse:
    return JSONResponse({
        "status": "ok" if READY else "loading",
        "model": MODEL_NAME,
        "voices": AVAILABLE_VOICES,
        "uptime_seconds": (time.time() - STARTED_AT) if STARTED_AT else 0,
        "sample_rate": SAMPLE_RATE,
    })


@app.get("/v1/models")
def models() -> JSONResponse:
    return JSONResponse({
        "object": "list",
        "data": [{
            "id": MODEL_NAME,
            "object": "model",
            "owned_by": "mistralai",
        }],
    })


@app.get("/v1/audio/voices")
def voices_list() -> JSONResponse:
    return JSONResponse({"voices": AVAILABLE_VOICES})


@app.post("/v1/audio/speech")
def speech(body: SpeechBody) -> Response:
    if not READY:
        raise HTTPException(status_code=503, detail="Voxtral model still loading")
    if body.response_format.lower() != "wav":
        raise HTTPException(
            status_code=400,
            detail=f"Only response_format=wav supported (got {body.response_format!r})",
        )
    if AVAILABLE_VOICES and body.voice not in AVAILABLE_VOICES:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown voice {body.voice!r}; available: {AVAILABLE_VOICES}",
        )
    try:
        wav = _generate_wav_bytes(body.input, body.voice)
    except Exception as e:
        log.exception("generation failed")
        raise HTTPException(status_code=500, detail=f"Voxtral generation failed: {e}")
    return Response(
        content=wav,
        media_type="audio/wav",
        headers={
            "X-Voxtral-Voice": body.voice,
            "X-Voxtral-Model": MODEL_NAME,
            "X-Voxtral-Sample-Rate": str(SAMPLE_RATE),
        },
    )


# ─────────────────────────────────────────────────────────────────────────────
# Entry point
# ─────────────────────────────────────────────────────────────────────────────
def main() -> None:
    global MODEL_NAME
    p = argparse.ArgumentParser()
    p.add_argument("--host", default="0.0.0.0")
    p.add_argument("--port", type=int, default=8091)
    p.add_argument("--model", default=MODEL_NAME)
    args = p.parse_args()
    MODEL_NAME = args.model

    # uvicorn programmatic — needed to keep the Omni model in this process
    uvicorn.run(app, host=args.host, port=args.port, log_level="info", access_log=False)


if __name__ == "__main__":
    main()
