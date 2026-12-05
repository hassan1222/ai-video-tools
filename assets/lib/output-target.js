import { StreamTarget } from '../vendor/mediabunny.min.mjs';

/**
 * Where the finished video is written. Large results (hundreds of MB to GB) must not sit in memory twice (once as the muxer's
 * buffer, once more when it is copied into a Blob), so the output goes to the browser's private file storage (OPFS) when it can,
 * and the final Blob is then backed by that file on disk. Falls back to memory where OPFS writing is not available.
 */
export async function openOutputTarget() {
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('tmp-output', { create: true });
    for await (const [n, h] of dir.entries()) {          // leftovers from a tab that was closed before cleaning up
      try { if (h.kind === 'file' && Date.now() - (await h.getFile()).lastModified > 30 * 60e3) await dir.removeEntry(n); } catch { /* in use */ }
    }
    const name = `out-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`;
    const handle = await dir.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    return { target: new StreamTarget(writable, { chunked: true, chunkSize: 8 * 2 ** 20 }), file: () => handle.getFile(), dispose: async () => { try { await writable.abort(); } catch { /* locked by the muxer or already closed */ } await dir.removeEntry(name).catch(() => {}); } };   // an open writer locks the file, so close it first
  } catch { return null; }
}

