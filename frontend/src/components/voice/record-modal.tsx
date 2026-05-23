"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square, Play, X, Check } from "lucide-react";

import { Button } from "@/components/ui/button";

interface Props {
  open: boolean;
  onClose: () => void;
  onCapture: (file: File) => void;
  profileName: string;
}

const MAX_DURATION_S = 60;
const MIN_DURATION_S = 10;

export function RecordModal({ open, onClose, onCapture, profileName }: Props) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const startedAtRef = useRef<number>(0);

  // Cleanup on close
  useEffect(() => {
    if (!open) {
      stopAll();
      setRecording(false);
      setSeconds(0);
      setBlob(null);
      setError(null);
    }
    return () => stopAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function stopAll() {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        /* ignore */
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  }

  async function startRecording() {
    setError(null);
    setBlob(null);
    setSeconds(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          channelCount: 1,
        },
      });
      streamRef.current = stream;

      // Visualiser
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      analyserRef.current = analyser;
      drawWaveform();

      // Recorder
      const mr = new MediaRecorder(stream, { mimeType: "audio/webm" });
      chunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        setBlob(blob);
      };
      mr.start(100);
      mediaRecorderRef.current = mr;
      startedAtRef.current = Date.now();
      setRecording(true);

      // Update seconds + auto-stop
      const tick = () => {
        const elapsed = (Date.now() - startedAtRef.current) / 1000;
        setSeconds(elapsed);
        if (elapsed >= MAX_DURATION_S) {
          stopRecording();
        }
      };
      const iv = setInterval(tick, 100);
      const stopIv = () => {
        clearInterval(iv);
      };
      mr.addEventListener("stop", stopIv, { once: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Microphone access denied");
    }
  }

  function stopRecording() {
    setRecording(false);
    if (mediaRecorderRef.current?.state === "recording") {
      mediaRecorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
  }

  function drawWaveform() {
    const canvas = canvasRef.current;
    const analyser = analyserRef.current;
    if (!canvas || !analyser) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const data = new Uint8Array(analyser.frequencyBinCount);

    const loop = () => {
      analyser.getByteFrequencyData(data);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const bars = 32;
      const step = Math.floor(data.length / bars);
      const barW = canvas.width / bars - 2;
      for (let i = 0; i < bars; i++) {
        const v = data[i * step] / 255;
        const h = Math.max(2, v * canvas.height);
        ctx.fillStyle = `rgba(220, 38, 38, ${0.4 + v * 0.6})`;
        ctx.fillRect(i * (barW + 2), (canvas.height - h) / 2, barW, h);
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    loop();
  }

  function handleAccept() {
    if (!blob) return;
    if (seconds < MIN_DURATION_S) {
      setError(`Recording too short — need at least ${MIN_DURATION_S}s`);
      return;
    }
    // Convert blob → File so backend treats it like an uploaded file
    const file = new File([blob], `${profileName.toLowerCase().replace(/\s+/g, "_")}_ref.webm`, {
      type: blob.type,
    });
    onCapture(file);
    onClose();
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: "rgba(0, 0, 0, 0.7)" }}
      onClick={onClose}
    >
      <div
        className="rounded-xl border max-w-md w-full p-6"
        style={{
          backgroundColor: "var(--nf-surface)",
          borderColor: "var(--nf-border)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between mb-4">
          <div>
            <h3
              className="text-lg font-semibold"
              style={{ color: "var(--nf-text-primary)" }}
            >
              Record reference voice
            </h3>
            <p
              className="text-xs mt-0.5"
              style={{ color: "var(--nf-text-secondary)" }}
            >
              For: {profileName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded hover:bg-white/5"
            style={{ color: "var(--nf-text-secondary)" }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Waveform */}
        <div
          className="rounded-lg border h-24 flex items-center justify-center mb-4"
          style={{
            backgroundColor: "var(--nf-surface-raised)",
            borderColor: "var(--nf-border)",
          }}
        >
          {recording ? (
            <canvas
              ref={canvasRef}
              width={320}
              height={64}
              className="w-full max-w-[320px]"
            />
          ) : blob ? (
            <audio src={URL.createObjectURL(blob)} controls className="w-full max-w-[320px]" />
          ) : (
            <p className="text-xs" style={{ color: "var(--nf-text-muted)" }}>
              Click record to start. Speak clearly. {MIN_DURATION_S}–{MAX_DURATION_S}s.
            </p>
          )}
        </div>

        {/* Timer */}
        {(recording || blob) && (
          <div
            className="text-center font-mono text-2xl mb-4"
            style={{
              color: recording ? "var(--nf-accent)" : "var(--nf-text-primary)",
            }}
          >
            {seconds.toFixed(1)}s
          </div>
        )}

        {error && (
          <p
            className="text-xs text-center mb-3"
            style={{ color: "rgb(252, 165, 165)" }}
          >
            {error}
          </p>
        )}

        {/* Buttons */}
        <div className="flex gap-2 justify-center">
          {!recording && !blob && (
            <Button
              onClick={startRecording}
              style={{ backgroundColor: "var(--nf-accent)", color: "white" }}
            >
              <Mic size={14} className="mr-1.5" />
              Record
            </Button>
          )}
          {recording && (
            <Button
              onClick={stopRecording}
              style={{ backgroundColor: "rgb(220, 38, 38)", color: "white" }}
            >
              <Square size={14} className="mr-1.5" />
              Stop
            </Button>
          )}
          {blob && !recording && (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setBlob(null);
                  setSeconds(0);
                  setError(null);
                }}
                style={{
                  borderColor: "var(--nf-border)",
                  color: "var(--nf-text-secondary)",
                  backgroundColor: "transparent",
                }}
              >
                Re-record
              </Button>
              <Button
                onClick={handleAccept}
                style={{ backgroundColor: "var(--nf-accent)", color: "white" }}
              >
                <Check size={14} className="mr-1.5" />
                Use this
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
