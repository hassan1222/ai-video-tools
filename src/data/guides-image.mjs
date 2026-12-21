// Guides for the photo tools (same shape as guides.mjs). Keep every line true to what the tool does.
const privacy = ['Is my photo uploaded?', 'No. The photo is opened and processed inside your browser, on your own device. Only the AI model itself is downloaded, once, and kept in your browser. Your photo is never sent to a server.'];
const free = ['Is it free?', 'Yes. There is no sign-up, no watermark and no limit on how many photos you try.'];
const model = (what, size) => [`What is downloaded the first time?`, `${what} (about ${size}) is downloaded once and kept in your browser, so the next visit starts at once. The download is checked to be the exact file expected. Your photo is not part of it.`];
const slow = ['Why is a big photo slow?', 'The AI runs on your own device, not on a server. A photo is cut into small tiles and several run at once, so a recent computer with more cores is faster. The page shows the progress and the time left, and you can cancel at any time.'];

export const IMAGE_GUIDES = {
  imgup: {
    answer: 'Image Upscaler makes a small or blurry photo 2× or 4× larger and sharper with an AI model that runs in your browser. Drop a photo, drag the line to compare, and download a PNG. The photo is never uploaded.',
    steps: [
      ['Add a photo', 'Drop a JPG, PNG or WebP photo, or choose one. You can also paste a picture.'],
      ['Wait a moment', 'The photo is enlarged 2× by default. Small photos take seconds. Progress and time left are shown.'],
      ['Compare', 'Drag the line over the photo, or use the slider. Choose "Zoom to 100%" to look closely.'],
      ['Pick the size if you want', 'Switch between 2× and 4×. 4× is bigger but takes longer.'],
      ['Download', 'Save the enlarged photo as a PNG.'],
    ],
    good: ['Small, soft or low-resolution photos, such as old phone pictures and web images', 'Preparing a picture for print or a bigger screen', 'Faces, text and fine textures that look smeared when stretched'],
    limits: ['It adds believable detail. It cannot bring back detail that was never in the photo.', 'The result is a PNG, so a large enlargement can be a big file.', 'Photos over 25 megapixels are not accepted, and 4× is not offered when the result would be too large for the browser.'],
    faq: [['Is Image Upscaler free?', free[1]], privacy, model('The enlarging model', '5 MB, and it ships with this site, so nothing is downloaded'), slow, ['How much bigger can a photo get?', 'You can choose 2× or 4× on each side. A 1000 × 750 photo becomes 2000 × 1500 at 2× or 4000 × 3000 at 4×.'], ['Is it better than just resizing?', 'Yes for most photos. Normal resizing only stretches the pixels, which looks soft. This model redraws edges and texture, so the result looks sharper.']],
    related: ['denoise', 'restore'],
  },
  denoise: {
    answer: 'Photo Denoiser removes grain and noise from dark or low-light photos with an AI model that runs in your browser. Drop a photo, choose how strong, and download a cleaner PNG. The photo is never uploaded.',
    steps: [
      ['Add a photo', 'Drop a JPG, PNG or WebP photo taken in low light, or choose one.'],
      ['Wait while it cleans', 'The photo is cut into tiles and cleaned. Progress and time left are shown.'],
      ['Compare', 'Drag the line over the photo and zoom in to see the grain.'],
      ['Choose how strong', 'Gentle keeps all the detail. Strong is smoothest. The preview changes at once.'],
      ['Download', 'Save the cleaned photo as a PNG.'],
    ],
    good: ['Night photos and indoor shots with visible grain', 'Old phone photos and high ISO pictures', 'Screenshots and images with compression noise'],
    limits: ['Very strong clean-up softens fine detail such as hair and fabric. Gentle or Balanced is usually best.', 'It is thorough and runs on your device, so large photos take several minutes. Photos over 16 megapixels are not accepted.'],
    faq: [['Is Photo Denoiser free?', free[1]], privacy, model('The noise remover model', '77 MB'), slow, ['What is the difference between Gentle and Strong?', 'The tool always cleans the photo fully. Gentle then mixes back more of your original, so it looks more natural. Strong keeps none of the original grain.'], ['Will it make a dark photo brighter?', 'No. It only removes noise. Use a photo editor to brighten the picture first or afterwards.']],
    related: ['imgup', 'restore'],
  },
  restore: {
    answer: 'Old Photo Restorer repairs scanned and old photos in your browser. It removes scratches and dust, brings back faded contrast and sharpens the picture. Drop a scan, compare, and download. The photo is never uploaded.',
    steps: [
      ['Add a scan or photo', 'Drop a JPG, PNG or WebP picture of the old photo. A flat, well lit scan works best.'],
      ['Wait while it repairs', 'Scratches and dust are painted over, then the picture is sharpened. Progress is shown.'],
      ['Compare', 'Drag the line over the photo to see before and after.'],
      ['Turn parts on or off', 'Switch off "Remove scratches and dust", "Bring back faded contrast" or "Make it sharper" if you do not want that fix.'],
      ['Download', 'Save the restored photo as a PNG.'],
    ],
    good: ['Scanned family photos with scratches, dust and fading', 'Black and white or sepia prints', 'Photos that look flat or washed out'],
    limits: ['Scratch removal looks for thin bright or dark marks, so it can soften very fine lines such as hair. Switch it off if that happens.', 'Large cracks, folds and missing pieces are not rebuilt.', 'It does not add colour. Use Photo Colorizer for that.'],
    faq: [['Is Old Photo Restorer free?', free[1]], privacy, model('The sharpening model', '5 MB, and it ships with this site, so nothing is downloaded'), slow, ['Does it fix faces?', 'It makes the whole picture sharper, including faces, but it does not redraw or change a face.'], ['Can it add colour?', 'Not here. Restore the photo first, then open Photo Colorizer to add colour.']],
    related: ['colorize', 'imgup'],
  },
  colorize: {
    answer: 'Photo Colorizer adds natural colour to black and white photos with an AI model that runs in your browser. Drop a photo, compare, adjust how vivid it is, and download a PNG. The photo is never uploaded.',
    steps: [
      ['Add a black and white photo', 'Drop a JPG, PNG or WebP photo, or choose one.'],
      ['Wait for the colour', 'The first time, the colour model is downloaded. Then the photo is coloured in a few seconds.'],
      ['Compare', 'Drag the line over the photo to see the difference.'],
      ['Adjust how vivid', 'Move "How vivid" toward Soft or Vivid until the colours look right.'],
      ['Download', 'Save the coloured photo as a PNG. Your photo keeps its own detail and brightness.'],
    ],
    good: ['Old family photos, portraits and landscapes', 'Black and white pictures you want to see in colour', 'Quick ideas for how a scene may have looked'],
    limits: ['The colours are an educated guess. A coat may come out blue when it was green, so treat it as an illustration.', 'It works best on clear photos with faces, sky, plants and everyday objects.', 'A photo that already has colour is changed too, because only its brightness is used.'],
    faq: [['Is Photo Colorizer free?', free[1]], privacy, model('The colour model', '136 MB'), ['Are the colours accurate?', 'They are plausible, not exact. The model has learned what things usually look like. Skin, sky, grass and wood are usually right. Clothes and cars are guesses.'], ['Does it change the sharpness of my photo?', 'No. Your photo keeps its own brightness and detail. Only the colour is added.'], ['Why is the first run slow?', 'The colour model is about 136 MB. It is downloaded once and kept in your browser.']],
    related: ['restore', 'imgup'],
  },
  ocr: {
    answer: 'Image to Text reads the text in a photo, screenshot or scan and gives it to you to copy or download as a TXT file. It supports many languages and runs in your browser, so the picture is never uploaded.',
    steps: [
      ['Choose the language', 'Pick the language of the text on the start page. English is the default.'],
      ['Add a picture', 'Drop a photo, screenshot or scan, or paste a screenshot.'],
      ['Wait a moment', 'The first time, a small reader and the language file are downloaded. Then the text is read.'],
      ['Check the text', 'Green boxes on the picture show what was found. Click in the text box to fix any mistake.'],
      ['Copy or download', 'Press "Copy all text" or download a TXT file.'],
    ],
    good: ['Screenshots, scanned pages, signs, receipts and book pages', 'Printed text in English, Hindi, Spanish, French, German, Portuguese, Italian, Arabic or Russian', 'Pulling quotes and numbers out of a picture'],
    limits: ['Clear, printed text works best. Handwriting, curved text and very small or blurry text are read badly.', 'Choose the right language, or letters can come out wrong. Change it on the result screen to read again.', 'Tables and columns are read as lines of text. Their layout is not kept.'],
    faq: [['Is Image to Text free?', free[1]], privacy, ['What is downloaded the first time?', 'A small text reader (a few MB) and the file for your language, about 2 to 15 MB. They are kept in your browser.'], ['Can it read handwriting?', 'Not well. It is built for printed text.'], ['Which languages work?', 'English, Hindi, Spanish, French, German, Portuguese, Italian, Arabic and Russian.'], ['Why are some letters wrong?', 'Blur, low resolution, a busy background or the wrong language are the usual causes. Try a sharper picture, or enlarge a small one with Image Upscaler first.']],
    related: ['imgup', 'speech'],
  },
  portrait: {
    answer: 'Portrait Blur blurs the background behind a person while keeping the person sharp. It finds the person by itself and runs in your browser. Drop a photo, set how much blur, and download a PNG. The photo is never uploaded.',
    steps: [
      ['Add a photo of a person', 'Drop a JPG, PNG or WebP portrait, or choose one.'],
      ['Wait a moment', 'The first time, a small person-finding model is downloaded. Then the person is found in a few seconds.'],
      ['Compare', 'Drag the line over the photo to see the blurred background.'],
      ['Set the blur', 'Move "Blur amount" from Light to Strong. Switch "Keep hair and edges clean" off for a softer edge.'],
      ['Download', 'Save the photo as a PNG.'],
    ],
    good: ['Portraits and selfies with a busy background', 'Profile pictures and headshots', 'Hiding a messy room behind a person'],
    limits: ['It is built for people. A photo with no person is left unchanged and you are told.', 'Fine flyaway hair and see-through objects can have a slightly soft edge.', 'It blurs the whole background evenly. It does not copy the depth of a real camera lens.'],
    faq: [['Is Portrait Blur free?', free[1]], privacy, model('The person finder', '26 MB'), ['Can I blur only part of the background?', 'No. The whole background behind the person is blurred. For other edits, use a photo editor on the downloaded picture.'], ['Does it work for pets or products?', 'It is made for people. It may work for other close-up subjects, but the result is not reliable.'], ['Why is there a faint halo around the person?', 'A halo can appear where the person is hard to separate from the background. Try "Keep hair and edges clean" on or off, and a lighter blur.']],
    related: ['remover', 'blur'],
  },
  plates: {
    answer: 'License Plate Blur finds license plates in a photo and hides them. All plates are hidden first, then you can keep any plate clear, add one that was missed, and choose blur, pixels or a solid block. It runs in your browser, so the photo is never uploaded.',
    steps: [
      ['Add a photo', 'Drop a JPG, PNG or WebP photo, or choose one.'],
      ['Wait while plates are found', 'The first time, a small plate-finding model is downloaded. Then every plate is found and hidden.'],
      ['Choose which to hide', 'Click a box on the photo, or its row in the list, to hide or show that plate. Drag on the photo to add one that was missed.'],
      ['Pick the style', 'Choose Blur, Pixels or Solid, and set how strong it is.'],
      ['Download', 'Save the photo with the plates hidden.'],
    ],
    good: ['Selling a car online', 'Sharing street or parking photos', 'Dashcam stills and real estate pictures that show cars'],
    limits: ['No finder is perfect. Look over the whole photo before you share it.', 'Very small, dirty, angled or partly hidden plates can be missed. Drag a box over them to add them.', 'It was trained mostly on plates from the United States, and also found plates in photos from other countries in our tests, but it can miss unusual designs.', 'It works on photos, not video.'],
    faq: [['Is License Plate Blur free?', free[1]], privacy, model('The plate finder', '36 MB'), ['Is a blurred plate safe to share?', 'Strong blur, Pixels or Solid make a plate unreadable. Light blur on a large plate may be partly readable, so use a high strength or Solid for a large plate.'], ['What if a plate is missed?', 'Drag a box over it on the photo. It is added to the list and hidden.'], ['Does it work for plates from my country?', 'It found plates in test photos from other countries too, but check the result. Add any missed plate by hand.']],
    related: ['blur', 'remover'],
  },
};
