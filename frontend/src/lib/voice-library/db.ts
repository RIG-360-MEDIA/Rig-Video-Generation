"use client";

/**
 * IndexedDB wrapper for reference audio blob storage.
 *
 * Why IndexedDB instead of localStorage?
 *   - localStorage caps at ~5 MB; reference WAVs can be 1–3 MB each.
 *   - Blobs in localStorage need base64 encoding (33% overhead).
 *   - IndexedDB stores Blobs natively, async, no quota anxiety.
 *
 * Schema:
 *   Database: news-srshti-voices
 *   Object store: "references", keyed by voice id (string)
 *   Value: { id: string, blob: Blob, mimeType: string, name: string }
 */

const DB_NAME = "news-srshti-voices";
const DB_VERSION = 1;
const STORE = "references";

interface StoredRef {
  id: string;
  blob: Blob;
  mimeType: string;
  name: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof window === "undefined") {
      reject(new Error("IndexedDB not available on server"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function putRef(stored: StoredRef): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(stored);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getRef(id: string): Promise<StoredRef | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(id);
    req.onsuccess = () => resolve((req.result as StoredRef) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteRef(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Get a Blob URL for the stored reference. Returns null if the ref doesn't
 * exist (or IndexedDB is unavailable).
 *
 * Caller is responsible for revoking the URL when no longer needed if many
 * URLs are created. For our use (preview playback), the URLs are short-lived.
 */
export async function getRefBlobUrl(id: string): Promise<string | null> {
  try {
    const stored = await getRef(id);
    if (!stored) return null;
    return URL.createObjectURL(stored.blob);
  } catch {
    return null;
  }
}

/**
 * Convenience: get the raw Blob (for re-uploading to the backend).
 */
export async function getRefBlob(id: string): Promise<Blob | null> {
  try {
    const stored = await getRef(id);
    return stored?.blob ?? null;
  } catch {
    return null;
  }
}
