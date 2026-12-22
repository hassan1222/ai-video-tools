import { getFirstEncodableAudioCodec } from '../vendor/mediabunny.min.mjs';

/**
 * Sound is copied as it is, so it loses nothing. Vorbis and uncompressed sound are the exception: they fit into an MP4 on paper, but phones,
 * QuickTime and many browsers then play it without sound. Those are written again as AAC (or Opus). Spread the answer into Conversion.init().
 */
export async function keepSound(input, container) {
  const codec = (await input.getPrimaryAudioTrack())?.codec; if (container !== 'mp4' || !/^(vorbis|pcm|ulaw|alaw)/.test(codec ?? '')) return {};
  const to = await getFirstEncodableAudioCodec(['aac', 'opus', 'mp3']); return to ? { audio: { codec: to } } : {};
}
