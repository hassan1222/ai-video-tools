# Builds the photo fixtures for the image tools from the face photos and a few labelled plate photos. Run: python3 tests/fixtures/make-images.py
import json, shutil, random, glob, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
R = os.path.dirname(os.path.abspath(__file__)); O = f'{R}/images'; os.makedirs(O, exist_ok=True)
rng = np.random.default_rng(7); random.seed(7)
football = Image.open(f'{R}/faces/football.jpg').convert('RGB')        # 800x533
portrait = Image.open(f'{R}/faces/portrait.jpg').convert('RGB')        # 360x450
afro = Image.open(f'{R}/faces/woman-with-afro.jpg').convert('RGB')     # 640x963

# --- upscaler: a "ground truth" and a half-size copy of it, a tiny photo, a blocky low-quality one
football.save(f'{O}/up-truth.png')
football.resize((400, 266), Image.LANCZOS).save(f'{O}/up-half.png')
football.resize((120, 80), Image.LANCZOS).save(f'{O}/tiny-120.jpg', quality=90)
q = portrait.resize((90, 112), Image.LANCZOS); q.save(f'{O}/lowq.jpg', quality=15)
# --- denoiser: noisy + dark, with its clean twin
clean = (np.asarray(football.resize((400, 266), Image.LANCZOS)).astype(np.float32) * 0.55)
noisy = np.clip(clean + rng.normal(0, 18, clean.shape), 0, 255).astype(np.uint8)
Image.fromarray(clean.astype(np.uint8)).save(f'{O}/dn-clean.png'); Image.fromarray(noisy).save(f'{O}/dn-noisy.png')
# --- restorer: an old-looking scan (sepia, faded, scratches, dust) with its clean twin
g = np.asarray(portrait.convert('L')).astype(np.float32)
sep = np.stack([g * 1.0, g * 0.88, g * 0.7], -1)
clean_old = Image.fromarray(np.clip(sep, 0, 255).astype(np.uint8)); clean_old.save(f'{O}/old-clean.png')
faded = 70 + sep * 0.55                                                     # low contrast, lifted blacks
dam = Image.fromarray(np.clip(faded, 0, 255).astype(np.uint8)); d = ImageDraw.Draw(dam)
for _ in range(9):
    x = random.randint(10, 340); d.line([(x, random.randint(0, 40)), (x + random.randint(-12, 12), random.randint(300, 440))], fill=(235, 230, 215), width=random.choice([1, 2]))
for _ in range(40):
    x, y, r = random.randint(5, 355), random.randint(5, 445), random.choice([1, 1, 2, 2, 3]); d.ellipse([x - r, y - r, x + r, y + r], fill=random.choice([(240, 235, 220), (30, 25, 20)]))
dam.save(f'{O}/old-damaged.png'); dam.save(f'{O}/old-damaged.jpg', quality=88)
# --- colorizer: black and white
portrait.convert('L').convert('RGB').save(f'{O}/gray-portrait.jpg', quality=92)
football.convert('L').save(f'{O}/gray-sports.png')
# --- text: a clean page, a phone photo of it (blurred, small, jpeg), a screenshot-like line list
def page(size, lines, font_path, fs):
    im = Image.new('RGB', size, (255, 255, 255)); dr = ImageDraw.Draw(im); f = ImageFont.truetype(font_path, fs); y = fs
    for l in lines: dr.text((fs, y), l, font=f, fill=(20, 20, 20)); y += int(fs * 1.7)
    return im
TEXT = ['Corner Bakery Supply Co.', 'Invoice 2041', 'Date: 12 March 2026', 'Flour, 25 kg, 4 bags: 96.00', 'Butter, 5 kg, 2 boxes: 54.50', 'Sugar, 10 kg, 3 bags: 41.25', 'Total due: 191.75', 'Pay within 14 days. Thank you!']
json.dump(TEXT, open(f'{O}/text.json', 'w'))
P = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
big = page((1000, 600), TEXT, P, 36); big.save(f'{O}/doc-clean.png')
sm = page((1000, 600), TEXT, P, 36).resize((500, 300), Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.8)); sm.save(f'{O}/doc-lowq.jpg', quality=35)
page((360, 200), TEXT[:4], P, 16).save(f'{O}/doc-small.png')
page((1000, 600), ['नमस्ते दुनिया'], '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 60).save(f'{O}/blank-ish.png') if False else None
Image.new('RGB', (600, 400), (240, 240, 240)).save(f'{O}/blank.png')
# --- awkward files
a = Image.new('RGB', (300, 200)); a.paste(portrait.resize((300, 200)), (0, 0))
ex = Image.Exif(); ex[274] = 6; a.save(f'{O}/rotated-exif6.jpg', quality=90, exif=ex)    # stored 300x200, shown 200x300
rgba = Image.new('RGBA', (200, 150), (0, 0, 0, 0)); ImageDraw.Draw(rgba).ellipse([40, 20, 160, 130], fill=(220, 60, 60, 255)); rgba.save(f'{O}/transparent.png')
Image.new('RGB', (1, 1), (200, 30, 30)).save(f'{O}/one-pixel.png'); Image.new('RGB', (3, 2), (10, 120, 200)).save(f'{O}/three-by-two.png')
Image.fromarray((rng.random((40, 2000, 3)) * 255).astype(np.uint8)).save(f'{O}/wide-strip.png')
Image.new('RGB', (6000, 4500), (90, 140, 90)).save(f'{O}/huge-27mp.png')              # flat colour: tiny file, over the 25 MP limit
open(f'{O}/corrupt.jpg', 'wb').write(b'\xff\xd8\xff\xe0' + bytes(rng.integers(0, 256, 3000, dtype=np.uint8)))
open(f'{O}/not-an-image.jpg', 'w').write('this is just text')
# --- big photos for speed and memory checks (not committed; ignored by git)
afro.resize((1600, 2407), Image.LANCZOS).save(f'{O}/big-1600x2407.jpg', quality=90)
football.resize((4000, 2666), Image.LANCZOS).save(f'{O}/big-4000x2666.jpg', quality=88)
print('ok', len(os.listdir(O)), 'files')
