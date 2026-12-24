#!/usr/bin/env python3
# Keys a painting off the flat magenta (#FF00FF) it was generated on. Magenta is chosen because no
# colour in the game's palette comes near it, so anything strongly magenta is background, the gaps
# enclosed between an arm and a coat included; a crimson coat in shadow is nowhere near it. Along the
# edge each pixel's alpha comes from how magenta it is, and its colour is recovered by taking the
# magenta back out of the mix, so a figure set on a dark panel has no pink rim.
#
# Some drawings come back with a pale sticker border painted outside their dark outline, which
# reads as a white halo on the map. --peel N strips it: up to N times, any light or pinkish pixel on
# the silhouette is cleared. The dark outline stops it, so nothing inside the drawing is touched.
#
# Thin things, a grass blade or a guy rope, are mixed with the background all the way through and keep
# a pink cast. --despill takes the magenta out of every pixel that is still pinker than it is green;
# a red, a crimson or a blue has none to lose and is left as it is.
#
# Run with:  python3 scripts/key-magenta.py SOURCE OUT.png [--peel N] [--despill]
import sys
import numpy as np
from PIL import Image
from scipy import ndimage

MAGENTA = np.array([255.0, 0.0, 255.0])


def peel(rgb, alpha, times):
    """Clear light or pinkish pixels on the silhouette, one ring at a time, `times` rings at most."""
    for _ in range(times):
        solid = alpha >= 0.5
        rim = solid & ndimage.binary_dilation(~solid, iterations=1)
        lo = rgb.min(axis=-1)
        light = lo > 165
        pinkish = (rgb[..., 0] - rgb[..., 1] > 18) & (rgb[..., 2] - rgb[..., 1] > 18) & (lo > 100)
        kill = rim & (light | pinkish)
        if not kill.any():
            break
        alpha = np.where(kill, 0.0, alpha)
    return alpha


def despill(rgb):
    """Take away the red and blue a pixel shares above its green, less a little that shading may have."""
    extra = np.maximum(np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1] - 6, 0)
    out = rgb.copy()
    out[..., 0] -= extra
    out[..., 2] -= extra
    return out


def key(src, out, peel_times=0, spill=False):
    c = np.asarray(Image.open(src).convert('RGB')).astype(np.float32)
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    m = (np.minimum(r, b) - g) / 255.0          # 1 for pure magenta, 0 or less for the painting
    a0 = np.clip((0.62 - m) / 0.40, 0, 1)        # alpha by colour: 0 at m >= 0.62, 1 at m <= 0.22
    outside = m > 0.42
    band = ndimage.binary_dilation(outside, iterations=3)
    alpha = np.where(band, a0, 1.0)
    alpha = np.where(outside & (a0 < 0.08), 0.0, alpha)
    # take the magenta back out of the mixed edge pixels: c = a F + (1 - a) M
    a3 = alpha[..., None]
    f = (c - (1 - a3) * MAGENTA) / np.maximum(a3, 0.08)
    rgb = np.where(band[..., None], np.clip(f, 0, 255), c)
    if peel_times:
        alpha = peel(rgb, alpha, peel_times)
    if spill:
        rgb = despill(rgb)
    Image.fromarray(np.dstack([rgb, alpha * 255]).astype(np.uint8), 'RGBA').save(out)
    print(out, 'keyed from', src, f'peeled {peel_times}' if peel_times else '')


if __name__ == '__main__':
    args = sys.argv[1:]
    times = 0
    if '--peel' in args:
        i = args.index('--peel')
        times = int(args[i + 1])
        del args[i:i + 2]
    spill = '--despill' in args
    if spill:
        args.remove('--despill')
    key(args[0], args[1], times, spill)
