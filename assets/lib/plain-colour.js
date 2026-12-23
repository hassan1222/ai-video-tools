// Newer phones record in wide colour (BT.2020, HDR). Some browsers (seen in Chromium 153) hand such a frame to WebGL without converting it,
// and the result looks washed out. Drawing it on a normal canvas first always converts it. Ordinary video goes straight through.
const ORDINARY = new Set(['bt709', 'smpte170m', 'bt470bg']), HDR = new Set(['pq', 'hlg']);
export const isWide = (cs) => !!cs && ((!!cs.primaries && !ORDINARY.has(cs.primaries)) || HDR.has(cs.transfer));

/** Returns a function (frame, width, height) -> something WebGL shows in the right colours. It reuses one canvas, so upload the result at once. */
export function plainColour() {
  let ctx = null;
  return (frame, width, height) => {
    if (!isWide(frame.colorSpace)) return frame;
    ctx ??= new OffscreenCanvas(width, height).getContext('2d', { alpha: false });
    ctx.drawImage(frame, 0, 0, width, height);
    return ctx.canvas;
  };
}
