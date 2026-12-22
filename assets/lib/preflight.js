// Ask the browser up front whether a tool can run, so the visitor learns BEFORE dropping a file (not after a long failure).
import { detectCapabilities, assessSupport, blockerMessage } from './device-capabilities.js';

/** @param {'captions'|'upscaler'|'remover'|'subtitles'|'fps'|'video'|'videoai'} tool */
export async function preflight(tool) {
  let caps;
  try { caps = await detectCapabilities(); } catch { return { ok: true, message: null, warnings: [] }; }   // never block on a detection failure
  const v = assessSupport(caps)[tool];
  return { ok: v.ok, message: blockerMessage(v), warnings: v.warnings, caps };
}

/** Wire the result into a start screen: show the blocker as an error and disable the drop zone, or show warnings as a note. */
export function applyPreflight(result, { zone, input, error, note }) {
  if (!result.ok) {
    error.textContent = result.message; error.hidden = false;
    zone?.setAttribute('aria-disabled', 'true'); if (input) input.disabled = true; zone?.classList.add('disabled');
    return;
  }
  if (result.warnings.length && note) { note.textContent = result.warnings[0]; note.hidden = false; }
}
