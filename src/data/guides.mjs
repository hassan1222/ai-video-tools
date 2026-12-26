// The written guide under each tool: a short direct answer, steps, who it suits, limits and questions.
// It feeds the page, the FAQ/HowTo data for search engines and /llms.txt. Keep every line true to what the tool does.
import { FAQ } from './faq.mjs';
import { IMAGE_GUIDES } from './guides-image.mjs';

const privacy = ['Is my file uploaded?', 'No. The file is opened and processed inside your browser on your own device. Nothing is sent to a server, so there is nothing to sign up for and no copy of your file exists anywhere else.'];
const free = ['Is it free?', 'Yes. There is no sign-up, no watermark and no limit on how many files you try.'];

export const GUIDES = {
  ...IMAGE_GUIDES,
  captions: {
    answer: 'Captions & Subtitles writes the words spoken in a video or audio file and gives them back as subtitles. You can download SRT or VTT subtitle files, copy plain text, or burn the captions into the video. It runs in your browser, so the file stays on your device.',
    steps: [
      ['Add your file', 'Drop a video or audio file on the page, or choose one. MP4, MOV, WebM, MKV, MP3, WAV and M4A all work.'],
      ['Pick the spoken language', 'Leave it on Auto-detect or choose the language. A correct choice gives better captions.'],
      ['Wait while the captions are written', 'The first time, a speech model (about 40 MB) is downloaded and kept in your browser. Progress and the time left are shown.'],
      ['Check and fix the lines', 'Click a line to edit the words. Choose a caption style if you want them on the video.'],
      ['Download', 'Get an SRT or VTT file, or create a new video with the captions burned in.'],
    ],
    good: ['Clear speech with little background noise', 'Interviews, lectures, meetings, tutorials and social videos', 'Making subtitles for YouTube, Instagram, TikTok or a website player'],
    limits: ['Very noisy or overlapping speech makes mistakes, so check the lines before you publish.', 'Long videos take longer. The speed depends on your device.'],
    faq: [...FAQ.captions, privacy],
    related: ['speech', 'noise'],
  },
  upscaler: {
    answer: 'Video Upscaler makes a low-resolution video larger and sharper, up to 4K, on your own device. Drop the video, and a new file with your original sound is ready to download. Nothing is uploaded.',
    steps: [
      ['Add your video', 'Drop a video on the page or choose one. MP4, MOV and WebM are common choices.'],
      ['Let it pick the size', 'The tool suggests a good output size, Full HD or 4K, and starts on its own.'],
      ['Wait for it to finish', 'You see the progress and the time left. Keep the tab open.'],
      ['Compare', 'Use the before and after view to see the difference.'],
      ['Download', 'Save the new video. Your original sound is kept.'],
    ],
    good: ['Old clips, screen recordings and phone videos at a low resolution', 'Preparing short clips for a bigger screen'],
    limits: ['It adds sharpness with a smart filter. It cannot bring back detail that was never recorded.', 'It uses your graphics chip, so a recent device is much faster. Very large videos may be slow or not fit in memory.'],
    faq: [...FAQ.upscaler, privacy],
    related: ['fps', 'captions'],
  },
  fps: {
    answer: 'AI FPS Booster raises the frame rate of a video, for example from 30 to 60, 90 or 120 frames per second, so movement looks smooth instead of choppy. An AI model works out how everything moves between two frames and draws the frames that are missing. It runs in your browser, so the video is not uploaded.',
    steps: [
      ['Add your video', 'Drop a video on the page or choose one. MP4, MOV and WebM are common choices.'],
      ['Pick the new frame rate', '60 fps suits most screens. Choose 90 or 120 fps if your screen can show it.'],
      ['Press Make it smooth', 'The first time, the AI model (11 MB) is downloaded and kept in your browser. You see the progress and the time left.'],
      ['Compare', 'Drag the line and press play. Slow ¼× makes the new frames easy to see.'],
      ['Download', 'Save the new video. Your original sound is kept.'],
    ],
    good: ['Phone clips, gameplay, sports and drone shots recorded at 24, 25 or 30 fps', 'Animation and screen recordings that look jumpy', 'Clips you want to slow down later in an editor'],
    limits: ['Very fast movement, spinning objects and things passing behind each other can look soft or bend for a moment.', 'It smooths movement. It does not remove blur that was recorded in the video.', 'It is heavy work. A computer with a graphics chip is much faster, so try a short clip first.', 'It needs a recent Chrome or Edge.'],
    faq: [
      free,
      privacy,
      ['Is this real AI or just frame blending?', 'It is AI. The RIFE model works out the movement between two frames, and new frames are drawn along that movement. Blending only fades one frame into the next and leaves ghosts.'],
      ['Should I choose 60, 90 or 120 fps?', 'Choose 60 fps for most uses. A 60 Hz screen cannot show more than 60 frames a second, so 90 and 120 fps only help on faster screens, or when you plan to slow the clip down.'],
      ['Is the sound kept?', 'Yes. The length of the video stays the same and the original sound is kept.'],
      ['What happens when the scene changes?', 'The tool notices the cut and does not mix the two scenes.'],
    ],
    related: ['upscaler', 'captions'],
  },
  remover: {
    answer: 'Background Remover cuts the background out of a photo and gives you a transparent PNG. It finds the main subject by itself, and you can paint back or remove parts if the edges need help. The photo stays on your device.',
    steps: [
      ['Add a photo', 'Drop a JPG, PNG or WebP photo, or choose one.'],
      ['Wait a few seconds', 'The first time, the AI models (about 80 MB) are downloaded and kept in your browser. The cut-out then appears.'],
      ['Compare', 'Drag the slider to see the photo before and after.'],
      ['Fix the edges if needed', 'Choose "Fix the edges". Paint over anything to add it back, or switch to Remove and paint over anything you want gone.'],
      ['Download', 'Save the PNG with a transparent background.'],
    ],
    good: ['People, products, pets and objects with a clear outline', 'Profile photos, shop listings and design work'],
    limits: ['Hair, glass and busy backgrounds can need the edge fix.', 'Photos up to about 100 megapixels can be opened. The result is a PNG at the original size.'],
    faq: [...FAQ.remover, privacy],
    related: ['upscaler', 'captions'],
  },
  speech: {
    answer: 'Audio to Text turns a recording, voice note, meeting or video into written text. You can search the transcript, jump to any moment, and download it as TXT, SRT or VTT. The AI runs in your browser, so the recording is not uploaded.',
    steps: [
      ['Add a recording', 'Drop an audio or video file, or choose one. MP3, WAV, M4A, MP4 and MOV all work.'],
      ['Choose the spoken language', 'Leave it on Auto-detect or pick the language for better results.'],
      ['Watch it write', 'The text appears as it is written, with how much is done and about how long is left. The first time, a model (about 40 MB) is downloaded and kept in your browser.'],
      ['Search and listen', 'Type in the search box to find a word. Click a time stamp to play from that point.'],
      ['Download or copy', 'Save TXT for text, SRT or VTT for subtitles, or copy the text.'],
    ],
    good: ['Meetings, interviews, lectures and podcasts', 'Voice notes and phone recordings with one clear speaker at a time', 'Getting text out of a video without watching it again'],
    limits: ['Noisy, echoing or overlapping speech gives more mistakes. Clean the audio first with the Noise Remover.', 'It does not label who is speaking.', 'Long recordings take longer, depending on your device.'],
    faq: [
      ['Is Audio to Text free?', 'Yes. There is no sign-up, no word limit and no watermark.'],
      privacy,
      ['Which languages work?', 'You can choose from 19 languages in the list, including English, Spanish, French, German, Hindi, Urdu, Arabic and Chinese, or leave it on Auto-detect.'],
      ['How accurate is it?', 'It is good on clear speech and weaker on noise, strong accents and overlapping voices. Read the text through before you rely on it.'],
      ['Can it handle a long recording?', 'Yes. Long files are split and worked on in parts, and the page shows how much is done. The time it takes depends on your device.'],
      ['Which files can I use?', 'Most common audio and video files: MP3, WAV, M4A, OGG, FLAC, MP4, MOV, WebM and more. Only the sound is used.'],
    ],
    related: ['noise', 'captions'],
  },
  noise: {
    answer: 'Noise Remover takes background noise such as hiss, fans, hum and room noise out of a voice recording. Drop the file, listen to the original and the cleaned version, and download the clean audio as a WAV file. It runs in your browser, so the recording is not uploaded.',
    steps: [
      ['Add a recording', 'Drop an audio or video file, or choose one. A video\'s sound is used.'],
      ['Wait for it to clean', 'The file is processed once on your device, in pieces, so large files work. You see the progress.'],
      ['Listen and compare', 'Switch between Original and Cleaned while it plays.'],
      ['Choose how strong', 'Gentle keeps the most natural sound. Strong removes the most noise but can make voices thin. The result updates instantly.'],
      ['Download', 'Save the cleaned audio as a WAV file.'],
    ],
    good: ['Voice recordings with steady background noise: fans, air conditioners, hiss, hum', 'Podcasts, calls, lectures, interviews and voice-overs'],
    limits: ['It is made for speech. Music and other sounds can be changed too.', 'It lowers noise. It does not remove other voices or a strong echo.', 'The result is a mono WAV file at 48 kHz, so it is larger than an MP3.'],
    faq: [
      ['Is the Noise Remover free?', 'Yes. There is no sign-up, no watermark and no limit on files.'],
      privacy,
      ['What kind of noise does it remove?', 'Steady background noise behind a voice, such as fans, hiss, hum, traffic and room noise. It works best when the voice is clearly louder than the noise.'],
      ['Will it remove echo or other people talking?', 'No. Echo and other voices are not removed. The Speech Extractor can cut out the parts with no speech.'],
      ['How does it handle large files?', 'The audio is read and cleaned in short pieces, so a long recording does not have to fit in memory at once. The time it takes depends on your device.'],
      ['What do I get back?', 'A WAV file with the cleaned audio, mono, 48 kHz, 16-bit. Your original file is not changed.'],
    ],
    related: ['enhance', 'extract'],
  },
  extract: {
    answer: 'Speech Extractor finds the parts of a recording where someone is talking and removes the rest, such as silence and noise-only stretches. You download a shorter, speech-only WAV file, plus a list of where the speech was. It runs in your browser, so the recording is not uploaded.',
    steps: [
      ['Add a recording', 'Drop an audio or video file, or choose one.'],
      ['Wait while it finds the speech', 'The file is read once on your device. The page then shows the waveform with the speech kept and the rest faded.'],
      ['Set the pause', 'Choose how much pause to keep around each piece of speech. Cuts follow the speech, so words are not clipped.'],
      ['Listen', 'Play the speech-only result before you download.'],
      ['Download', 'Save the speech-only WAV, or the times as a CSV file.'],
    ],
    good: ['Long recordings with a lot of silence: meetings, lectures, call recordings', 'Shortening a voice recording before you send or transcribe it'],
    limits: ['It detects speech, not who is speaking. Other voices are kept too.', 'Very noisy recordings can confuse it. Run the Noise Remover first.', 'The result is a mono WAV file at 48 kHz.'],
    faq: [
      ['Is the Speech Extractor free?', 'Yes. There is no sign-up, no watermark and no limit on files.'],
      privacy,
      ['What does it keep and remove?', 'It keeps the parts where a person is speaking, with a short pause around them, and removes silence and sound with no speech.'],
      ['Will it cut off the start of words?', 'It adds a small pause before and after each piece of speech, and you can make it longer. Words at the edges are kept.'],
      ['Can I get the times?', 'Yes. Download a CSV file with the start and end time of every piece of speech.'],
      ['Does it work with music?', 'It is made for speech. Sung or spoken-over music may be kept or cut in ways you do not expect.'],
    ],
    related: ['noise', 'speech'],
  },
  enhance: {
    answer: 'Speech Enhancer makes a voice recording clearer and easier to listen to. It lowers background noise, brings out the voice and evens out the volume. Drop the file, compare the before and after, and download the result as a WAV file. It runs in your browser, so nothing is uploaded.',
    steps: [
      ['Add a recording', 'Drop an audio or video file, or choose one.'],
      ['Wait for it to finish', 'The file is processed once on your device, in pieces, so large files work.'],
      ['Compare', 'Switch between Original and Enhanced while it plays.'],
      ['Choose what to fix', 'Turn on or off: lower background noise, a clearer and fuller voice, and an even volume. The result updates instantly.'],
      ['Download', 'Save the enhanced audio as a WAV file.'],
    ],
    good: ['Voice-overs, calls, lectures and podcast recordings made on a phone or laptop', 'Quiet or uneven recordings that are hard to follow'],
    limits: ['It does not remove echo or other voices.', 'It cannot rebuild a voice that was recorded very badly.', 'The result is a mono WAV file at 48 kHz.'],
    faq: [
      ['Is the Speech Enhancer free?', 'Yes. There is no sign-up, no watermark and no limit on files.'],
      privacy,
      ['What does it change?', 'It lowers steady background noise, adds a little clarity to the voice and brings quiet and loud parts closer together. Each can be switched off.'],
      ['Does it remove echo?', 'No. Echo removal needs a heavier model than a browser can run quickly. Record in a softer room when you can.'],
      ['What is the difference from the Noise Remover?', 'The Noise Remover only lowers noise. The Speech Enhancer also adds clarity and evens out the volume.'],
      ['Is my original file changed?', 'No. You download a new file and your original stays as it is.'],
    ],
    related: ['noise', 'speech'],
  },
};
for (const g of Object.values(GUIDES)) if (!g.faq.some((f) => f[0] === free[0]) && !g.faq.some((f) => /free/i.test(f[0]))) g.faq.unshift(free);

const SAFE = ['Is a blurred face safe to share?', 'Strong blur or Solid hides a face well. Light blur on a large face can sometimes be partly reversed. Use a higher strength or Solid for anything sensitive, and check the result.'];
GUIDES.blur = {
  answer: 'Photo Face Blur finds every face in a photo and hides the ones you choose. All faces are blurred automatically first. Then you click any face to show it again, or add one the finder missed. You download the photo with the chosen faces blurred, pixelated or covered. Your photo never leaves your device.',
  steps: [
    ['Add a photo', 'Drop a JPG, PNG or WebP photo, or choose one.'],
    ['Wait while faces are found', 'A small face finder (under 1 MB) runs on your device.'],
    ['Choose who to hide', 'Every face starts hidden. Click a face in the picture, or its picture in the list, to hide or show it. Use Hide all or Hide none for a quick start.'],
    ['Add a face that was missed', 'Drag a box over the face to add it.'],
    ['Pick the style', 'Choose Blur, Pixels or Solid, and set how strong it is. The preview updates at once.'],
    ['Download', 'Save the photo at its original size.'],
  ],
  good: ['Photos with several people, where only some should be hidden', 'Sharing a crowd scene, a classroom or an event', 'Hiding children, bystanders or customers before you post'],
  limits: ['No finder is perfect. Look at the preview before you share the photo.', 'Faces that are very small, turned away, covered or in heavy shadow can be missed. You can add them by hand.'],
  faq: [
    ['Is Photo Face Blur free?', 'Yes. There is no sign-up, no watermark and no limit on photos.'],
    ['Is my photo uploaded?', 'No. Faces are found and blurred inside your browser, on your device. Nothing is sent to a server.'],
    ['Can I blur only some of the faces?', 'Yes. All faces start hidden. Click a face to show it again, or use Hide none and click only the ones to hide.'],
    ['Can I add a face that was missed?', 'Yes. Drag a box over the face to add it.'],
    ['Can I blur faces in a video?', 'Yes, with Video Face Blur, in the Video tools. It follows each person through the video.'],
    SAFE,
  ],
  related: ['vblur', 'plates'],
};
GUIDES.vblur = {
  answer: 'Video Face Blur finds every person in a video, follows them, and hides the faces you choose. Each person is listed once, so one click blurs or shows that person in the whole video. You download the new video with its sound. Your video never leaves your device.',
  steps: [
    ['Add a video', 'Drop an MP4, MOV or WebM file, or choose one.'],
    ['Wait while people are found', 'The tool looks through the whole video, follows each person, and matches faces that look like the same person. The first time, a small model (about 10 MB) is downloaded.'],
    ['Choose who to blur', 'Every face starts hidden. Click a person in the list, or their face in the picture, to hide or show them. You can pick as many people as you like.'],
    ['Pick the style', 'Choose Blur, Pixels or Solid, and set how strong it is. Play the video to check it.'],
    ['Download', 'The new video is made on your device and keeps its sound.'],
  ],
  good: ['Videos with several people, where only some should be hidden', 'Street videos, interviews, vlogs, classrooms and events', 'Hiding children, bystanders or customers before you post'],
  limits: ['No finder is perfect. Check every part of the video before you share it.', 'Faces that are very small, turned away, covered or in heavy shadow can be missed.', 'A face is followed from sighting to sighting, so someone moving very fast may need extra care.', 'It needs a recent Chrome or Edge.'],
  faq: [
    ['Is Video Face Blur free?', 'Yes. There is no sign-up, no watermark and no limit on videos.'],
    ['Is my video uploaded?', 'No. Faces are found and blurred inside your browser, on your device. Nothing is sent to a server.'],
    ['Can I blur one person and leave the others?', 'Yes. Use Hide none, then click only the people to hide. You can choose one person or several.'],
    ['Does it list each person once?', 'Yes, when it can tell. Faces that look like the same person are grouped, so one click hides or shows that person everywhere. Grouping is careful and can leave one person split into two entries, for example a side view and a front view. If you prefer, turn off "Group the same person" to see every appearance on its own.'],
    ['Is the sound kept?', 'Yes. The original sound stays in the new video.'],
    ['Can I blur faces in a photo?', 'Yes, with Photo Face Blur, in the Image tools.'],
    SAFE,
  ],
  related: ['fps', 'blur'],
};

const CHROME = 'It needs a recent Chrome or Edge.';
GUIDES.vbg = {
  answer: 'Video Background Remover cuts people out of a video without a green screen. An AI model finds the person in every frame, and you put a colour, your own picture or nothing at all behind them. It runs in your browser, so the video is not uploaded.',
  steps: [['Add a video', 'Drop an MP4, MOV or WebM file with a person in it.'], ['Pick the background', 'Choose a colour, your own picture, or Transparent. The preview shows it at once.'], ['Check a few moments', 'Move the slider to see how clean the edges are.'], ['Make the video', 'Every frame is worked on, so it takes a while. You see the time left.'], ['Download', 'Colour and picture backgrounds give an MP4. Transparent gives a WebM.']],
  good: ['Talking heads, webcam clips, tutorials and product talks', 'One or a few people who stand clear of the background', 'Clips you want to place over other video in an editor'],
  limits: ['It is made for people. Animals and objects are usually removed with the background.', 'Things a person holds, thin hair and fast hands can flicker or go missing.', 'It is heavy work. Start with a short clip, especially without a graphics chip.', CHROME],
  faq: [free, privacy, ['Do I need a green screen?', 'No. The AI finds the person in an ordinary video.'], ['Which file has the transparent background?', 'A WebM file (VP9 with transparency). Chrome, Firefox, OBS and many editors can use it. If your editor cannot, choose the green colour and key it out.'], ['Is the sound kept?', 'Yes.']],
  related: ['vblurbg', 'remover'],
};
GUIDES.vblurbg = {
  answer: 'Video Background Blur keeps people sharp and blurs everything behind them, in every frame. It hides a messy room and puts the attention on the speaker. The AI runs in your browser and the video is not uploaded.',
  steps: [['Add a video', 'Drop an MP4, MOV or WebM file with a person in it.'], ['Set the blur', 'Move the slider from light to strong. The preview changes with it.'], ['Blur the background', 'The AI looks at every frame, so it takes a while.'], ['Download', 'The new video keeps its size and its sound.']],
  good: ['Interviews, video calls, vlogs and course videos', 'Hiding a messy or private room', 'Making a phone video look like a big camera'],
  limits: ['People in the background can stay sharp too.', 'Things a person holds may be blurred.', 'Do not rely on it to hide secrets, such as a password on a wall. Check the result.', CHROME],
  faq: [free, privacy, ['Can I blur faces instead?', 'Yes, with Video Face Blur.'], ['Is the sound kept?', 'Yes, the original sound stays in the video.']],
  related: ['vbg', 'vblur'],
};
GUIDES.reframe = {
  answer: 'Auto Reframe turns a wide video into a vertical or square one and keeps the person in the picture. An AI finds faces, follows the main person and moves the frame smoothly. It runs in your browser, with no upload.',
  steps: [['Add a video', 'Drop an MP4, MOV or WebM file.'], ['Wait while people are found', 'The whole video is looked through once.'], ['Pick the shape', '9:16 for Shorts, Reels and TikTok, 4:5 or 1:1 for posts, 16:9 for wide.'], ['Choose who to follow', 'If there are several people, leave it on Automatic or pick one.'], ['Move the box if you like', 'Drag the green box, or use the slider. It keeps following the person, or stays still if you choose that.'], ['Download', 'The new video keeps its sound.']],
  good: ['Interviews, podcasts, talks and vlogs', 'Making short vertical clips from long wide videos', 'Videos with cuts: the frame jumps at a cut instead of sliding'],
  limits: ['The sides of the picture are cut off, so wide text or two people far apart may not fit.', 'If no person is found, the middle of the picture is kept, and you can drag the box to another part.', 'Nothing is enlarged: a 1920×1080 video becomes 608×1080. Use the Video Upscaler if you need more.', CHROME],
  faq: [free, privacy, ['What size is the result?', 'The largest piece of that shape that fits in your video. A 1920×1080 video gives 608×1080 at 9:16.'], ['Can I choose which person is followed?', 'Yes. When more than one person is found, a list lets you pick.']],
  related: ['captions', 'upscaler'],
};
GUIDES.vnoise = {
  answer: 'Video Noise Remover cleans the background noise from the sound of a video: hiss, fans, air conditioning, wind and traffic. The voice stays and the picture is copied without any change. It all happens in your browser.',
  steps: [['Add a video', 'Drop an MP4, MOV or WebM file with sound.'], ['Wait while the sound is cleaned', 'This is quick, usually much faster than playing the video.'], ['Set the amount', 'Full cleaning is the default. Lower it if the voice sounds thin.'], ['Compare', 'Make the video, then switch between Original and Result.'], ['Download', 'The picture has the same quality as before.']],
  good: ['Talks, lessons, interviews and phone videos', 'Steady noise such as hiss, fans and traffic', 'Large files, because the picture is not made again'],
  limits: ['It is made for speech. Music and nature sounds are treated as noise.', 'The new sound is mono (one channel).', 'It cannot bring back words that the noise fully covers.', CHROME],
  faq: [free, privacy, ['Does the picture lose quality?', 'No. The picture is copied as it is. Only the sound is new.'], ['Can I clean an audio file?', 'Yes, with the Noise Remover in the Audio tools.']],
  related: ['silence', 'noise'],
};
GUIDES.silence = {
  answer: 'Silence Remover finds the parts of a video where nobody is talking and cuts them out, in picture and sound together. It listens for speech with AI, so a noisy room still counts as silence. Nothing is uploaded.',
  steps: [['Add a video', 'Drop an MP4, MOV or WebM file with someone talking.'], ['See what will go', 'The bar shows the parts that stay in green and the cuts in grey.'], ['Play it', 'The preview already skips the pauses.'], ['Adjust', 'Choose how long a pause must be before it is cut, and how much to keep around the words.'], ['Download', 'You get a shorter video.']],
  good: ['Talking videos, lessons, podcasts and screen recordings', 'Taking out long thinking pauses before editing', 'Making short videos feel faster'],
  limits: ['Parts with only music or action count as silence and are cut.', 'Cuts can be seen as small jumps in the picture. That is normal for this style.', CHROME],
  faq: [free, privacy, ['Will it cut into my words?', 'A little quiet is kept around the words. If a word sounds clipped, raise "Keep around the words".'], ['Can I get only the speech as audio?', 'Yes, with the Speech Extractor in the Audio tools.']],
  related: ['vnoise', 'extract'],
};
GUIDES.vplates = {
  answer: 'Video License Plate Blur finds number plates in a video, follows them as they move, and hides the ones you choose with blur, pixels or a solid block. The video stays on your device.',
  steps: [['Add a video', 'Drop an MP4, MOV or WebM file.'], ['Wait while plates are found', 'The first time, the AI model (36 MB) is downloaded and kept.'], ['Choose what to hide', 'Every plate starts hidden. Click one to show it again.'], ['Add what was missed', 'Drag on the picture to hide that area for the whole video.'], ['Download', 'The new video keeps its sound.']],
  good: ['Dashcam and street videos', 'Selling a car, parking and garage videos', 'Vlogs with cars in the picture'],
  limits: ['No finder is perfect. Watch the whole result before you share it.', 'Small, dirty, blurred or steeply angled plates can be missed.', 'An area you draw does not move. It covers the same place in the whole video.', CHROME],
  faq: [free, privacy, ['Can I blur plates in a photo?', 'Yes, with License Plate Blur in the Image tools.'], ['Can a blurred plate be read again?', 'Light blur can sometimes be guessed. Use a high strength or Solid for anything sensitive.']],
  related: ['vblur', 'plates'],
};
GUIDES.subtr = {
  answer: 'Subtitle Translator turns captions into another language and keeps their timing. Drop an SRT or VTT file, or a video with speech: the speech is written down first, then translated. The AI runs in your browser, so nothing is uploaded.',
  steps: [['Add a file', 'Drop an SRT or VTT file, or a video or recording with speech.'], ['Choose the languages', 'The original language is recognised, or you can pick it.'], ['Translate', 'The first time, a language model of about 110 MB is downloaded and kept. Going between two languages other than English needs two.'], ['Read it through', 'Click a line to change it.'], ['Download', 'Save SRT, VTT or TXT, or put the captions on the video.']],
  good: ['Reaching viewers in other countries', 'Understanding a video in a language you do not speak', 'Caption files you already have'],
  limits: ['Machine translation makes mistakes, mostly with names, jokes and slang. Ask someone who knows the language to check important text. Hindi is weaker than Spanish or French.', 'Between two languages other than English, the text goes through English, which adds mistakes.', 'It can translate from Urdu, Turkish, Polish, Japanese and Korean, but not into them, because the free models are not good enough yet.'],
  faq: [free, privacy, ['Which languages can I translate into?', 'English, Hindi, Spanish, French, German, Portuguese, Italian, Arabic, Chinese, Russian, Ukrainian, Indonesian, Dutch, Vietnamese, Czech, Swedish, Danish and Romanian.'], ['Is the timing kept?', 'Yes. Every caption keeps its start and end time.'], ['Which AI does it use?', 'The open OPUS-MT models by the Language Technology group at the University of Helsinki, under the Apache 2.0 and CC BY 4.0 licences. Speech is written down with Whisper.']],
  related: ['captions', 'speech'],
};

export const HOME_FAQ = [
  ['What is All Free AI Tools?', 'It is a set of free AI tools for video, images and audio that run entirely in your web browser. You can write captions, upscale video to 4K, remove a photo background, blur faces in photos and videos, remove noise from a voice, cut a recording down to the speech, enhance a voice and turn audio into text.'],
  ['Are the tools really free?', 'Yes. There is no sign-up, no watermark and no limit on how many files you use.'],
  ['Are my files uploaded?', 'No. Every tool processes your file on your own device inside the browser. Your videos, photos and recordings are not sent to a server.'],
  ['Do I need to install anything?', 'No. Open the page and drop a file. Some tools download a small AI model the first time, then keep it in your browser.'],
  ['Which browsers work?', 'The latest Chrome, Edge, Firefox and Safari. Speed depends on your device.'],
];
