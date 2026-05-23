"use client";

/**
 * LiveWaveform — Web Audio API analyser rendered to canvas.
 * Bars dance during playback; flat line at rest.
 *
 * Decorative (aria-hidden). Audio metadata + controls are handled elsewhere.
 *
 * Browser quirk: creating an AudioContext + MediaElementSource off a
 * <audio> element can only be done ONCE per element. We track this via
 * a WeakMap on the audio element so re-mounts don't throw.
 */

import { useEffect, useRef } from "react";

const sourceCache = new WeakMap<HTMLAudioElement, AudioNode>();

interface LiveWaveformProps {
  audioElement: HTMLAudioElement | null;
  height?: number;
  bars?: number;
}

export function LiveWaveform({
  audioElement,
  height = 48,
  bars = 32,
}: LiveWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);

  useEffect(() => {
    if (!audioElement) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cctx = canvas.getContext("2d");
    if (!cctx) return;

    let audioCtx: AudioContext;
    let analyser: AnalyserNode;

    try {
      audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      analyserRef.current = analyser;

      // MediaElementSource can only be created once per <audio>.
      // Cache it so re-mounts don't blow up.
      let source = sourceCache.get(audioElement);
      if (!source) {
        const newSource = audioCtx.createMediaElementSource(audioElement);
        sourceCache.set(audioElement, newSource);
        source = newSource;
      }
      source.connect(analyser);
      analyser.connect(audioCtx.destination);
    } catch {
      // Already connected (HMR / re-mount). Skip the waveform — playback
      // still works.
      return;
    }

    const data = new Uint8Array(analyser.frequencyBinCount);

    function drawIdle() {
      if (!cctx) return;
      cctx.clearRect(0, 0, canvas!.width, canvas!.height);
      const barW = canvas!.width / bars - 2;
      cctx.fillStyle = "rgba(245, 241, 232, 0.15)";
      for (let i = 0; i < bars; i++) {
        cctx.fillRect(
          i * (barW + 2),
          canvas!.height / 2 - 1,
          barW,
          2,
        );
      }
    }

    function draw() {
      if (!cctx || !canvas) return;
      analyser.getByteFrequencyData(data);
      cctx.clearRect(0, 0, canvas.width, canvas.height);
      const step = Math.floor(data.length / bars);
      const barW = canvas.width / bars - 2;
      for (let i = 0; i < bars; i++) {
        const v = data[i * step] / 255;
        const h = Math.max(2, v * canvas.height);
        cctx.fillStyle = `rgba(220, 38, 38, ${0.4 + v * 0.6})`;
        cctx.fillRect(
          i * (barW + 2),
          (canvas.height - h) / 2,
          barW,
          h,
        );
      }
      rafRef.current = requestAnimationFrame(draw);
    }

    function onPlay() {
      audioCtx.resume();
      draw();
    }

    function onPause() {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      drawIdle();
    }

    drawIdle();
    audioElement.addEventListener("play", onPlay);
    audioElement.addEventListener("pause", onPause);
    audioElement.addEventListener("ended", onPause);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      audioElement.removeEventListener("play", onPlay);
      audioElement.removeEventListener("pause", onPause);
      audioElement.removeEventListener("ended", onPause);
      audioCtx.close().catch(() => undefined);
    };
  }, [audioElement, bars]);

  return (
    <canvas
      ref={canvasRef}
      width={512}
      height={height}
      className="w-full"
      aria-hidden="true"
    />
  );
}
