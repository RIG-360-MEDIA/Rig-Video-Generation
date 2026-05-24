"use client";

/**
 * Lightweight audio-duration probe.
 * Uses a hidden <audio> + URL.createObjectURL — no Web Audio API decode pass
 * needed, which means it works on every modern browser without extra cost.
 *
 * Returns null if the duration cannot be determined within `timeoutMs`.
 */

export function probeAudioDuration(
  blob: Blob,
  timeoutMs = 3000,
): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve(null);
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = new Audio();
    let settled = false;

    const cleanup = () => {
      try {
        a.removeEventListener("loadedmetadata", onMeta);
        a.removeEventListener("error", onErr);
      } catch {
        /* ignore */
      }
      URL.revokeObjectURL(url);
    };

    function onMeta() {
      if (settled) return;
      settled = true;
      const d = a.duration;
      cleanup();
      resolve(Number.isFinite(d) && d > 0 ? d : null);
    }

    function onErr() {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(null);
    }

    a.addEventListener("loadedmetadata", onMeta);
    a.addEventListener("error", onErr);
    a.preload = "metadata";
    a.src = url;

    setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(null);
    }, timeoutMs);
  });
}
