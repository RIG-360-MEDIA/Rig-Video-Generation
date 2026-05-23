/**
 * audio-store.ts
 * In-memory store for blob URLs of generated audio, keyed by history item id.
 * Blob URLs survive only as long as the tab is open — we keep them out of
 * localStorage on purpose (localStorage can't hold blobs).
 */

const blobs = new Map<string, string>();

export function storeAudioBlob(id: string, blobUrl: string): void {
  // Revoke any previous URL under the same id to avoid leaks
  const prev = blobs.get(id);
  if (prev && prev !== blobUrl) {
    try {
      URL.revokeObjectURL(prev);
    } catch {
      /* ignore */
    }
  }
  blobs.set(id, blobUrl);
}

export function getAudioBlob(id: string): string | undefined {
  return blobs.get(id);
}

export function removeAudioBlob(id: string): void {
  const url = blobs.get(id);
  if (url) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* ignore */
    }
    blobs.delete(id);
  }
}

export function clearAudioBlobs(): void {
  for (const url of blobs.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* ignore */
    }
  }
  blobs.clear();
}
