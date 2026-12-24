#!/usr/bin/env python3
# Packs the twelve settlers' faces for the web: each painting in art/settlers/<name>.png, 480 pixels
# square and see-through round the figure with the head in the middle, as public/settlers/<name>.webp
# at 240 pixels. A face is never shown wider than about 80 CSS pixels in a list and 120 on a sheet,
# so 240 is sharp at two and three device pixels to one. docs/builds/first-forty-turns.md section 6.
# The paintings are not changed: this only scales and encodes. Nothing here is in the first payload:
# a face is fetched when a sheet first shows it (src/ui/faces.ts).
#
# Run from the repository root:  python3 scripts/pack-settlers.py
import glob, os
from PIL import Image

SIDE = 240
QUALITY = 82

os.makedirs('public/settlers', exist_ok=True)
total = 0
for path in sorted(glob.glob('art/settlers/*.png')):
    name = os.path.basename(path)[:-len('.png')]
    im = Image.open(path).convert('RGBA').resize((SIDE, SIDE), Image.LANCZOS)
    out = f'public/settlers/{name}.webp'
    im.save(out, 'WEBP', quality=QUALITY, method=6)
    size = os.path.getsize(out)
    total += size
    print(f'{name}: {size} bytes')
print('total', total, 'bytes')
