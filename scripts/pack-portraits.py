#!/usr/bin/env python3
# Packs the eight portraits for the web: each keyed painting in art/diplomacy/portrait-<name>.png,
# trimmed to the figure, as public/portraits/<name>.webp 512 pixels tall (shown half-length at the
# head of a meeting, about 160 CSS pixels tall, so 512 is sharp at three device pixels to one), and
# a square crop of the head as public/portraits/<name>-badge.webp, 168 pixels, for the round badge
# in lists and on cards (56 CSS pixels at three to one). Build brief "diplomacy and conquest",
# section 5. The paintings are not changed: this only crops, scales and encodes.
#
# The head is found, not listed: the square is HEAD of the figure's height, from HEAD_TOP above the
# figure's top, centred on the middle of what is painted in the rows where the face is.
#
# Run from the repository root:  python3 scripts/pack-portraits.py
import glob, os
from PIL import Image

TALL = 512
BADGE = 168
HEAD = 0.40        # the badge's square, as a share of the figure's height
FACE = (0.10, 0.26)  # the rows the face is in, as shares of the height: the centre is taken there
QUALITY = 84

os.makedirs('public/portraits', exist_ok=True)
total = 0
for path in sorted(glob.glob('art/diplomacy/portrait-*.png')):
    name = os.path.basename(path)[len('portrait-'):-len('.png')]
    im = Image.open(path).convert('RGBA')
    im = im.crop(im.getbbox())
    w, h = im.size
    full = im.resize((round(w * TALL / h), TALL), Image.LANCZOS)
    out = f'public/portraits/{name}.webp'
    full.save(out, 'WEBP', quality=QUALITY, method=6)
    # the head: centred on the painted pixels of the face's rows
    a = im.getchannel('A')
    y0, y1 = int(h * FACE[0]), int(h * FACE[1])
    band = a.crop((0, y0, w, y1))
    cols = [sum(band.getpixel((x, y)) > 128 for y in range(0, band.size[1], 4)) for x in range(w)]
    cx = sum(x * c for x, c in enumerate(cols)) / max(1, sum(cols))
    side = int(h * HEAD)
    left = int(max(0, min(w - side, cx - side / 2)))
    head = im.crop((left, 0, left + side, side)).resize((BADGE, BADGE), Image.LANCZOS)
    badge = f'public/portraits/{name}-badge.webp'
    head.save(badge, 'WEBP', quality=QUALITY, method=6)
    sizes = os.path.getsize(out), os.path.getsize(badge)
    total += sum(sizes)
    print(f'{name}: {full.size[0]}x{full.size[1]} {sizes[0]} bytes, badge {sizes[1]} bytes')
print('total', total, 'bytes')
