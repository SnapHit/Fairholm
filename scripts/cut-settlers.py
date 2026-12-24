#!/usr/bin/env python3
# Cuts the settlers' faces out of the three pictures they were painted in, four to a picture, into
# art/settlers. Each is keyed off its magenta and set in a square of the same size with the eyes on
# the same line and the head in the middle, so a row of them reads as one set at any size.
#
# Run with:  python3 scripts/cut-settlers.py
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
SIZE = 480          # the square each face is set in
TOP = 14            # clear space over the tallest hair
PICTURES = {
    'one': ['plait', 'moustache', 'headscarf', 'beanie'],
    'two': ['shawl', 'checks', 'sheepskin', 'spectacles'],
    'three': ['neckerchief', 'quilted', 'jumper', 'strawhat'],
}

out = ROOT / 'art' / 'settlers'
out.mkdir(parents=True, exist_ok=True)
for picture, names in PICTURES.items():
    with tempfile.TemporaryDirectory() as tmp:
        keyed = Path(tmp) / 'k.png'
        subprocess.run([sys.executable, str(ROOT / 'scripts' / 'key-magenta.py'),
                        str(ROOT / 'art' / 'source' / 'settlers' / f'{picture}.jpg'), str(keyed),
                        '--peel', '2', '--despill'], check=True, stdout=subprocess.DEVNULL)
        im = Image.open(keyed)
        im.load()
    solid = np.asarray(im)[..., 3] > 60
    marks, n = ndimage.label(ndimage.binary_dilation(solid, iterations=4))
    boxes = []
    for i, s in enumerate(ndimage.find_objects(marks), start=1):
        if (marks[s] == i).sum() > 20000:
            boxes.append((s[0].start, s[1].start, s[0].stop, s[1].stop, i))
    assert len(boxes) == 4, f'{picture}: {len(boxes)} figures found'
    half = im.height / 2
    boxes.sort(key=lambda b: ((b[0] + b[2]) / 2 > half, (b[1] + b[3]) / 2))
    for name, (y0, x0, y1, x1, i) in zip(names, boxes):
        one = np.asarray(im).copy()
        one[marks != i] = 0
        face = Image.fromarray(one, 'RGBA').crop((x0, y0, x1, y1))
        # the head is centred, not the shoulders: the top third of the figure is all head
        a = np.asarray(face)[..., 3]
        xs = np.where(a[: a.shape[0] // 3] > 60)[1]
        middle = (xs.min() + xs.max()) / 2
        square = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
        square.paste(face, (round(SIZE / 2 - middle), SIZE - face.height if face.height > SIZE - TOP else TOP))
        square.save(out / f'{name}.png')
        print(name, face.size)
