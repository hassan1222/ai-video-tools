// The one list of tools. The header menu, search, footer and home page all read from here.
// To add a tool: add a row (ready:false until its page exists; unfinished tools are shown dimmed and are not links).
export const SITE_NAME = 'All Free AI Tools';

const I = {
  captions: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 10.2a2 2 0 1 0 0 3.6M16.5 10.2a2 2 0 1 0 0 3.6"/>',
  upscaler: '<path d="M4 20V11M10 20V5M16 20v-7M22 20H2"/>',
  smooth: '<rect x="2.5" y="7" width="8" height="10" rx="2"/><path d="M13.5 7v10M17 8.5v7M20.5 10v4"/>',
  remover: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20.5c1-4 3.8-6 7.5-6s6.5 2 7.5 6"/>',
  compress: '<path d="M4 14h6v6M20 10h-6V4M14 10l6-6M10 14l-6 6"/>',
  passport: '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="10" r="2.8"/><path d="M8 17c1-1.8 2-2.6 4-2.6s3 .8 4 2.6"/>',
  face: '<circle cx="12" cy="12" r="8.5"/><path d="M9 10v1M15 10v1M9 15c1 1 2 1.5 3 1.5s2-.5 3-1.5"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  wave: '<path d="M3 12h1.5M7.5 8v8M12 4v16M16.5 8v8M21 11v2"/>',
  scissors: '<path d="M3 12h4M10 12h4M17 12h4"/><path d="M6 6v12M18 6v12"/>',
  enlarge: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
  denoise: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7 8h.01M12 7h.01M17 9h.01M8 13h.01M14 12h.01M18 15h.01M10 17h.01M15 17h.01"/>',
  restore: '<path d="M4 20l9-9M13 11l2-2 4 4-2 2z"/><path d="M15 3v3M18.5 4.5l-2 2M20 8h-3"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2-.6-1.2.2-2.5 1.6-2.5H17a4 4 0 0 0 4-4c0-5-4-9.5-9-9.5z"/><circle cx="8" cy="11" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="16" cy="11" r="1"/>',
  text: '<path d="M4 7V5h16v2M12 5v14M9 19h6"/>',
  portrait: '<circle cx="12" cy="9" r="3.5"/><path d="M5.5 20c.8-3.8 3.4-5.5 6.5-5.5s5.7 1.7 6.5 5.5"/><circle cx="4" cy="4" r="1" stroke-dasharray="1 2"/><circle cx="20" cy="4" r="1"/>',
  plate: '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 11h2M11 11h2M15 11h2M7 14h10"/>',
  cutout: '<circle cx="12" cy="9" r="3"/><path d="M6.5 20c.6-3.6 2.8-5.2 5.5-5.2s4.9 1.6 5.5 5.2"/><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M3 17v2a2 2 0 0 0 1 1.7M21 17v2a2 2 0 0 1-1 1.7"/>',
  reframe: '<rect x="2.5" y="6" width="19" height="12" rx="2" stroke-dasharray="2 2.5"/><rect x="8.5" y="3" width="7" height="18" rx="1.5"/>',
  translate: '<path d="M3 5h9M7.5 3v2M10.5 5c-.6 3.6-3 6.6-6.5 8.2M5 8.5c1 2.2 3 4 5.5 4.8"/><path d="M12.5 21l4-10 4 10M14 17.5h5"/>',
  silence: '<path d="M3 12h1M7 8v8M11 5v14M15 12h.01M18 12h.01M21 12h.01"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M18.5 16.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
};
export const icon = (k, size = 22) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[k]}</svg>`;

export const CATEGORIES = [['video', 'Video'], ['image', 'Image'], ['audio', 'Audio']];
export const TOOLS = [
  { id: 'captions', icon: 'captions', cat: 'video', href: 'captions/', name: 'Captions & Subtitles', long: 'Captions & Subtitles Generator', desc: 'Write captions automatically. Download them or put them on the video.', ready: true },
  { id: 'upscaler', icon: 'upscaler', cat: 'video', href: 'upscaler/', name: 'Video Upscaler', long: 'Video Upscaler to 4K', desc: 'Sharpen and enlarge low-resolution video, up to 4K.', ready: true },
  { id: 'fps', icon: 'smooth', cat: 'video', href: 'fps-booster/', name: 'FPS Booster', long: 'AI FPS Booster (30 to 60, 90 or 120 fps)', desc: 'AI draws new in-between frames, so choppy video plays smoothly.', ready: true },
  { id: 'vblur', icon: 'face', cat: 'video', href: 'video-face-blur/', name: 'Video Face Blur', long: 'Video Face Blur', desc: 'Finds and follows every person in a video. Choose who to blur and who to show.', ready: true },
  { id: 'vbg', icon: 'cutout', cat: 'video', href: 'video-background-remover/', name: 'Video Background Remover', long: 'Video Background Remover', desc: 'Cut people out of a video without a green screen. Add a colour, a picture or nothing.', ready: true },
  { id: 'vblurbg', icon: 'portrait', cat: 'video', href: 'video-background-blur/', name: 'Video Background Blur', long: 'Video Background Blur', desc: 'Keep people sharp and blur everything behind them.', ready: true },
  { id: 'reframe', icon: 'reframe', cat: 'video', href: 'auto-reframe/', name: 'Auto Reframe', long: 'Auto Reframe (wide to vertical)', desc: 'Turn wide video into 9:16. The frame follows the person.', ready: true },
  { id: 'subtr', icon: 'translate', cat: 'video', href: 'subtitle-translator/', name: 'Subtitle Translator', long: 'Subtitle Translator', desc: 'Translate captions or a talking video into another language.', ready: true },
  { id: 'vnoise', icon: 'wave', cat: 'video', href: 'video-noise-remover/', name: 'Video Noise Remover', long: 'Video Noise Remover', desc: 'Clean noise behind a voice and keep the picture as it is.', ready: true },
  { id: 'silence', icon: 'silence', cat: 'video', href: 'silence-remover/', name: 'Silence Remover', long: 'Silence Remover', desc: 'Find the pauses in a talking video and cut them out.', ready: true },
  { id: 'vplates', icon: 'plate', cat: 'video', href: 'video-license-plate-blur/', name: 'Video License Plate Blur', long: 'Video License Plate Blur', desc: 'Find, follow and hide number plates in a video.', ready: true },
  { id: 'remover', icon: 'remover', cat: 'image', href: 'remover/', name: 'Background Remover', long: 'Background Remover', desc: 'Removes the background by itself. Paint back what you want to keep.', ready: true },
  { id: 'blur', icon: 'face', cat: 'image', href: 'face-blur/', name: 'Photo Face Blur', long: 'Photo Face Blur', desc: 'Finds every face in a photo. Choose who to blur.', ready: true },
  { id: 'imgup', icon: 'enlarge', cat: 'image', href: 'image-upscaler/', name: 'Image Upscaler', long: 'Image Upscaler', desc: 'Make small photos 2× or 4× bigger and sharper.', ready: true },
  { id: 'denoise', icon: 'denoise', cat: 'image', href: 'photo-denoiser/', name: 'Photo Denoiser', long: 'Photo Denoiser', desc: 'Remove grain and noise from dark or low-light photos.', ready: true },
  { id: 'restore', icon: 'restore', cat: 'image', href: 'old-photo-restorer/', name: 'Old Photo Restorer', long: 'Old Photo Restorer', desc: 'Fix scratches, dust and fading in scanned photos.', ready: true },
  { id: 'colorize', icon: 'palette', cat: 'image', href: 'photo-colorizer/', name: 'Photo Colorizer', long: 'Photo Colorizer', desc: 'Add natural colour to black and white photos.', ready: true },
  { id: 'portrait', icon: 'portrait', cat: 'image', href: 'portrait-blur/', name: 'Portrait Blur', long: 'Portrait Blur', desc: 'Blur the background behind a person, keep them sharp.', ready: true },
  { id: 'plates', icon: 'plate', cat: 'image', href: 'license-plate-blur/', name: 'License Plate Blur', long: 'License Plate Blur', desc: 'Find and hide license plates in photos.', ready: true },
  { id: 'ocr', icon: 'text', cat: 'image', href: 'image-to-text/', name: 'Image to Text', long: 'Image to Text (OCR)', desc: 'Copy the text out of a photo, screenshot or scan.', ready: true },
  { id: 'compress', icon: 'compress', cat: 'image', name: 'Image Compressor', long: 'Image Compressor', desc: 'Make photos smaller without visible loss.', ready: false },
  { id: 'passport', icon: 'passport', cat: 'image', name: 'Passport Photo', long: 'Passport Photo Maker', desc: 'The right size and background for ID photos.', ready: false },
  { id: 'speech', icon: 'mic', cat: 'audio', href: 'audio-to-text/', name: 'Audio to Text', long: 'Audio to Text Transcriber', desc: 'Turn recordings and voice notes into text you can search and download.', ready: true },
  { id: 'noise', icon: 'wave', cat: 'audio', href: 'noise-remover/', name: 'Noise Remover', long: 'Voice Noise Remover', desc: 'Take hiss, fans and hum out of a voice recording.', ready: true },
  { id: 'extract', icon: 'scissors', cat: 'audio', href: 'speech-extractor/', name: 'Speech Extractor', long: 'Speech-only Extractor', desc: 'Keep only the talking. Silence and noise-only parts are cut.', ready: true },
  { id: 'enhance', icon: 'sparkle', cat: 'audio', href: 'speech-enhancer/', name: 'Speech Enhancer', long: 'Speech Enhancer', desc: 'Clearer, cleaner, more even voice in one step.', ready: true },
];
export const CAT_LABEL = Object.fromEntries(CATEGORIES);
