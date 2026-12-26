// Short answers shown on each tool page and sent to search engines as FAQ data. Keep them true to what the tool does.
export const FAQ = {
  captions: [
    ['Is it free, and do I need an account?', 'Yes, it is free. There is no sign-up, no watermark and no limit on how many videos you try.'],
    ['Is my video uploaded anywhere?', 'No. The video is read and processed inside your browser, on your own device. The speech model is downloaded once the first time you use the tool and then kept in your browser.'],
    ['What can I download?', 'You can download the captions as an SRT or VTT subtitle file or as plain text. You can also burn them into the video so they are always visible.'],
    ['Which language does it understand?', 'You choose the spoken language from a list before it starts. Clear speech with little background noise gives the best captions, and you can correct any line before you export.'],
    ['How long does it take?', 'It depends on your device and the length of the video. Longer videos take longer, and the first run also has to download the model.'],
  ],
  upscaler: [
    ['Is the video upscaler free?', 'Yes. There is no sign-up, no watermark and no limit on how many videos you upscale.'],
    ['Is my video uploaded?', 'No. The video is upscaled on your own device using your graphics chip, so the file never leaves your browser.'],
    ['What sizes can I get?', 'You can upscale to Full HD or to 4K. The tool picks a good size for your video and starts automatically.'],
    ['Is the audio kept?', 'Yes. The sound from your original video is kept in the new file.'],
    ['Why does my device matter?', 'Upscaling is heavy work. A recent computer or phone with graphics acceleration is much faster, and very large videos may take a long time or not fit in memory.'],
  ],
  remover: [
    ['Is the background remover free?', 'Yes. There is no sign-up, no watermark and no limit on photos.'],
    ['Is my photo uploaded?', 'No. The photo is processed in your browser. The AI models (about 80 MB) are downloaded once the first time and then kept in your browser.'],
    ['What do I get?', 'A PNG file with a transparent background, at the original size of your photo.'],
    ['What if it misses part of the photo?', 'Choose "Fix the edges". Paint over anything that should be kept to add it back, or paint over anything you want gone. Undo and Start over are there if you change your mind.'],
    ['Which photos work?', 'JPG, PNG and WebP photos. Photos up to about 100 megapixels can be opened.'],
  ],
};
