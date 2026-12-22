import { MediaError } from './audio-extract.js';
import { ModelError } from './model-store.js';

/** What to tell the user when a video tool fails: one plain sentence that says what to do next. */
export function explain(err, engine = 'the AI engine') {
  const m = String(err?.message || err);
  if (err instanceof MediaError || err instanceof ModelError) return err.message;
  if (err?.code === 'no-audio' || m === 'no audio') return 'This video has no sound, and this tool works on the sound.';
  if (/dynamically imported|Failed to fetch|NetworkError|importScripts/i.test(m)) return `Couldn't load ${engine}. It needs an internet connection the first time. Check your connection and try again.`;
  if (/decod|bitstream|corrupt|invalid data|malformed/i.test(m)) return 'This video seems to be damaged: it stops being readable partway through. Try another copy of it, or re-export it from the app that made it.';
  if (/memory|allocation/i.test(m)) return 'This device ran out of memory. Close other tabs, or try a shorter or smaller video.';
  return `Something went wrong: ${m}`;
}
