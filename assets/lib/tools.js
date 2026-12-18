// The one list of tools. The header menu, search, footer and home page all read from here.
// To add a tool: add a row (ready:false until its page exists; unfinished tools are shown dimmed and are not links).
export const SITE_NAME = 'All Free AI Tools';

const I = {
  captions: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 10.2a2 2 0 1 0 0 3.6M16.5 10.2a2 2 0 1 0 0 3.6"/>',
  upscaler: '<path d="M4 20V11M10 20V5M16 20v-7M22 20H2"/>',
  remover: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20.5c1-4 3.8-6 7.5-6s6.5 2 7.5 6"/>',
  compress: '<path d="M4 14h6v6M20 10h-6V4M14 10l6-6M10 14l-6 6"/>',
  passport: '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="10" r="2.8"/><path d="M8 17c1-1.8 2-2.6 4-2.6s3 .8 4 2.6"/>',
  face: '<circle cx="12" cy="12" r="8.5"/><path d="M9 10v1M15 10v1M9 15c1 1 2 1.5 3 1.5s2-.5 3-1.5"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  wave: '<path d="M3 12h1.5M7.5 8v8M12 4v16M16.5 8v8M21 11v2"/>',
  scissors: '<path d="M3 12h4M10 12h4M17 12h4"/><path d="M6 6v12M18 6v12"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M18.5 16.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
};
export const icon = (k, size = 22) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[k]}</svg>`;

export const CATEGORIES = [['video', 'Video'], ['image', 'Image'], ['audio', 'Audio']];
export const TOOLS = [
  { id: 'captions', icon: 'captions', cat: 'video', href: 'captions/', name: 'Captions & Subtitles', long: 'Captions & Subtitles Generator', desc: 'Write captions automatically. Download them or put them on the video.', ready: true },
  { id: 'upscaler', icon: 'upscaler', cat: 'video', href: 'upscaler/', name: 'Video Upscaler', long: 'Video Upscaler to 4K', desc: 'Sharpen and enlarge low-resolution video, up to 4K.', ready: true },
  { id: 'remover', icon: 'remover', cat: 'image', href: 'remover/', name: 'Background Remover', long: 'Background Remover', desc: 'Removes the background by itself. Paint back what you want to keep.', ready: true },
  { id: 'blur', icon: 'face', cat: 'image', href: 'face-blur/', name: 'Face Blur', long: 'Face Blur for Photos and Videos', desc: 'Finds every face for you. Choose who to blur, in photos and videos.', ready: true },
  { id: 'compress', icon: 'compress', cat: 'image', name: 'Image Compressor', long: 'Image Compressor', desc: 'Make photos smaller without visible loss.', ready: false },
  { id: 'passport', icon: 'passport', cat: 'image', name: 'Passport Photo', long: 'Passport Photo Maker', desc: 'The right size and background for ID photos.', ready: false },
  { id: 'speech', icon: 'mic', cat: 'audio', href: 'audio-to-text/', name: 'Audio to Text', long: 'Audio to Text Transcriber', desc: 'Turn recordings and voice notes into text you can search and download.', ready: true },
  { id: 'noise', icon: 'wave', cat: 'audio', href: 'noise-remover/', name: 'Noise Remover', long: 'Voice Noise Remover', desc: 'Take hiss, fans and hum out of a voice recording.', ready: true },
  { id: 'extract', icon: 'scissors', cat: 'audio', href: 'speech-extractor/', name: 'Speech Extractor', long: 'Speech-only Extractor', desc: 'Keep only the talking. Silence and noise-only parts are cut.', ready: true },
  { id: 'enhance', icon: 'sparkle', cat: 'audio', href: 'speech-enhancer/', name: 'Speech Enhancer', long: 'Speech Enhancer', desc: 'Clearer, cleaner, more even voice in one step.', ready: true },
];
export const CAT_LABEL = Object.fromEntries(CATEGORIES);
