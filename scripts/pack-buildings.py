#!/usr/bin/env python3
# Packs the paintings of buildings for the game: the settlers' twenty-nine (art/settlement), the
# Crew's four (art/diplomacy/predecessor-*.png), the beached lander (art/buildings) and the seven
# old places (art/finds). Build brief
# "diplomacy and conquest", section 5, "The settlers' buildings". Nothing is repainted: this only
# scales, softens an edge, crops and encodes.
#
# One scale. Every painting came back filling its square, so a cabin is as wide as a mill. Each is
# scaled here so that its door is one height, the door table below: the height in source pixels of a
# doorway a person walks through, read off each painting once against a 100 pixel grid. Where a
# building has no such door (an open shed, a jetty) the height is read from what a person uses there:
# a workbench, a barrel, a rail. Where its only doors are wider than a person needs (a hall's double
# doors, a gate, a loading door) the height is taken down to a person's.
#
# Two outputs, because the map and the screens want different things of the same painting:
#
#   public/textures/buildings.webp   one sheet for the map, a door MAP_DOOR_PX tall, with each
#                                    painting's patch of ground faded out at its edge so a building
#                                    stands on the land and not on an island. Loaded after the first
#                                    frame, like the units' sheet
#   public/buildings/<name>.webp     one picture each for the street and the sheets, a door
#                                    STREET_DOOR_PX tall, the ground kept. Loaded when a screen first
#                                    shows it, like the portraits
#
# and the table of both, src/render/buildings-atlas.ts, and a contact sheet for a person to look at,
# art/settlement/contact-map.jpg: every map piece at the sheet's own pixels over summer grass.
#
# Run from the repository root:  python3 scripts/pack-buildings.py
# Needs Pillow, numpy and scipy.

import colorsys
import json
import os

import numpy as np
from PIL import Image
from scipy import ndimage

MAP_DOOR_PX = 28      # a door on the map's sheet: 158 sheet pixels to a tile at SPRITE.mapShare
STREET_DOOR_PX = 44   # a door in a street picture: sharp at three device pixels to one
MAP_QUALITY = 74
STREET_QUALITY = 80
FADE = 46             # how far in from its edge a patch of ground fades, in source pixels
PAD = 4
SHEET_WIDTH = 2048

# name, source, door height in source pixels, and what each painting needs that the rest do not:
#   street  False for a painting no screen shows (the dwellings, the Crew's)
#   foot    where it meets the ground, as a share of its height, when the usual guess is wrong
#   water   True where the painting carries its own strip of water, which fades with the ground
#   unit    for a painting already cut to a standing person of that many pixels, not to a door
S, D, F = 'art/settlement/', 'art/diplomacy/predecessor-', 'art/finds/'
LARGE_PX = 820       # an old place's own picture: sharp across a phone's sheet at two device pixels to one
LARGE_QUALITY = 80
PIECES = [
    # the dwellings. The bunkhouse's door is read from the doors along its side, which are a
    # person's; the one in its near end is drawn larger
    dict(name='cabin', src=S + 'cabin.png', door=140, street=False),
    dict(name='bunkhouse', src=S + 'bunkhouse.png', door=120, street=False),
    dict(name='house', src=S + 'house.png', door=105, street=False),
    dict(name='townhouse', src=S + 'townhouse.png', door=110, street=False),
    dict(name='frame', src=S + 'frame.png', door=135),
    # the lines, a row each. An open shed's door is its bench and barrels against the cabin's
    dict(name='carpenter', src=S + 'carpenter.png', door=135),
    dict(name='sawmill', src=S + 'sawmill.png', door=105),
    dict(name='smelter', src=S + 'smelter.png', door=130),
    dict(name='foundry', src=S + 'foundry.png', door=100),
    dict(name='ironworks', src=S + 'ironworks.png', door=95),
    dict(name='toolworks', src=S + 'toolworks.png', door=130),
    dict(name='armoury', src=S + 'armoury.png', door=120),
    dict(name='linen', src=S + 'linen.png', door=125),
    dict(name='mill', src=S + 'mill.png', door=110),
    dict(name='rope', src=S + 'rope.png', door=135),
    dict(name='dye', src=S + 'dye.png', door=135),
    dict(name='still', src=S + 'still.png', door=135),
    dict(name='finishing', src=S + 'finishing.png', door=125),
    # the meeting house's double doors stand 150; a person's share of them is taken
    dict(name='meeting', src=S + 'meeting.png', door=125),
    dict(name='press', src=S + 'press.png', door=120),
    dict(name='school', src=S + 'school.png', door=120),
    dict(name='granary', src=S + 'granary.png', door=135),
    dict(name='warehouse', src=S + 'warehouse.png', door=105),
    dict(name='stable', src=S + 'stable.png', door=125),
    dict(name='wharf', src=S + 'wharf.png', door=130, water=True),
    dict(name='shipyard', src=S + 'shipyard.png', door=90, water=True),
    dict(name='palisade', src=S + 'palisade.png', door=120),
    dict(name='agent', src=S + 'agent.png', door=110),
    dict(name='consignment', src=S + 'consignment.png', door=135),
    # the Crew's four, at the same scale
    dict(name='crew-hall', src=D + 'hall.png', door=135, street=False),
    dict(name='crew-house', src=D + 'house.png', door=120, street=False),
    dict(name='crew-frames', src=D + 'bloom-frames.png', door=135, street=False),
    dict(name='crew-wall', src=D + 'wall.png', door=135, street=False),
    # the lander, beached where it founded the first settlement. It was cut at the units' scale, a
    # person eighty pixels, and is kept at the size it has always stood on the map: the thing that
    # brought everyone is larger than anything they have built. `unit` marks it as cut to a person
    # rather than to a door, and it is not scaled again
    dict(name='lander-beached', src='art/buildings/lander-beached.png', unit=80),
    # the old places a scout can find (art/finds, docs/builds/first-forty-turns.md section 7). None
    # has a door to measure, and they are not buildings of anyone's: each is cut so that its patch of
    # ground is about a cabin's width on the map, a tile and a little, which is what makes it read as
    # a place from the zoom people play at. `large` is the picture its own sheet shows
    dict(name='find-landing', src=F + 'landing.png', door=135, street=False, large=True),
    dict(name='find-wreck', src=F + 'wreck.png', door=135, street=False, large=True, water=True),
    dict(name='find-coreworks', src=F + 'coreworks.png', door=135, street=False, large=True),
    dict(name='find-bloomfield', src=F + 'bloomfield.png', door=135, street=False, large=True),
    dict(name='find-camp', src=F + 'camp.png', door=135, street=False, large=True),
    dict(name='find-adit', src=F + 'adit.png', door=135, street=False, large=True),
    dict(name='find-cairn', src=F + 'cairn.png', door=135, street=False, large=True),
]


def hsv(rgb):
    """Hue in degrees, saturation and value, nought to one, of an array of colours."""
    r, g, b = rgb[..., 0] / 255.0, rgb[..., 1] / 255.0, rgb[..., 2] / 255.0
    mx, mn = np.maximum(np.maximum(r, g), b), np.minimum(np.minimum(r, g), b)
    d = mx - mn
    hue = np.zeros_like(mx)
    nz = d > 1e-6
    rm, gm, bm = nz & (mx == r), nz & (mx == g) & (mx != r), nz & (mx == b) & (mx != r) & (mx != g)
    hue[rm] = ((g - b)[rm] / d[rm]) % 6
    hue[gm] = (b - r)[gm] / d[gm] + 2
    hue[bm] = (r - g)[bm] / d[bm] + 4
    sat = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0)
    return hue * 60, sat, mx


def soften(im, water, reach=FADE, sand=False):
    """Fade a painting's patch of ground out at its edge, and leave the building's own edge hard.

    A pixel fades only where three things hold: it is within FADE of the outside; the outside it is
    nearest lies below or beside it, never above (a roof's edge has the sky over it; the ground's
    edge has it under or beside); and it is the colour of ground, grass or pale dirt, or of the
    painted water where the painting has some. Thatch is the one thing a roof is made of that comes
    near dirt, and it is the more saturated of the two."""
    a = np.asarray(im).astype(np.float32)
    rgb, alpha = a[..., :3], a[..., 3] / 255.0
    solid = alpha > 0.5
    hue, sat, val = hsv(rgb)
    grass = (hue > 52) & (hue < 130) & (sat > 0.16) & (val > 0.25)
    dirt = (hue > 20) & (hue <= 52) & (sat > 0.14) & (sat < 0.50) & (val > 0.50)
    ground = grass | dirt
    if sand:
        # the lander stands on bright sand, more saturated than any dirt and paler than any thatch
        ground |= (hue > 20) & (hue <= 52) & (sat > 0.14) & (sat < 0.70) & (val > 0.62)
    if water:
        ground |= (hue > 160) & (hue < 230) & (sat > 0.12)
    ground &= solid
    # pebbles, tufts and shadows lying on the patch are ground too: small gaps in it are closed
    ground = ndimage.binary_closing(ground, iterations=5) & solid
    dist, (iy, ix) = ndimage.distance_transform_edt(solid, return_indices=True)
    ys = np.arange(a.shape[0])[:, None]
    below = (iy - ys) > -0.35 * dist       # the nearest outside is not mostly overhead
    zone = ground & below & (dist < reach)
    # only ground that reaches the edge through ground: a green shutter inside a wall is left alone
    lbl, n = ndimage.label(zone)
    if n:
        rim = solid & ndimage.binary_dilation(~solid, iterations=2)
        keep = np.unique(lbl[rim & zone])
        zone = np.isin(lbl, keep[keep > 0])
    # the pale line the key leaves along a patch's very edge is no colour of ground, and goes with it
    zone |= ndimage.binary_dilation(zone, iterations=max(2, round(reach / 7))) & solid & below & (dist < reach / 5)
    t = np.clip(dist / reach, 0, 1)
    fade = t * t * (3 - 2 * t)
    # a feathered mask, so the fade does not stop at a line where the ground meets a wall's foot
    weight = ndimage.gaussian_filter((zone | ~solid).astype(np.float32), 2.0)
    out = a.copy()
    out[..., 3] = 255 * alpha * (1 - weight * (1 - fade))
    # and the half clear pixels outside that edge, which carry the same pale line
    out[..., 3] = np.where(~solid & ndimage.binary_dilation(zone, iterations=4), 0, out[..., 3])
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), 'RGBA'), int(zone.sum())


def resample(im, scale):
    """Scale a straight alpha picture, premultiplied so nothing transparent bleeds in, and give every
    transparent pixel the colour of the nearest drawn one, which is what a mip pulls from."""
    w, h = max(1, round(im.width * scale)), max(1, round(im.height * scale))
    a = np.asarray(im).astype(np.float32)
    a[..., :3] *= a[..., 3:4] / 255.0
    small = np.asarray(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), 'RGBA').resize((w, h), Image.LANCZOS)).astype(np.float32)
    al = small[..., 3:4]
    rgb = np.where(al > 1, small[..., :3] * 255.0 / np.maximum(al, 1), 0)
    drawn = small[..., 3] > 8
    if drawn.any():
        _, (iy, ix) = ndimage.distance_transform_edt(~drawn, return_indices=True)
        rgb = np.where(drawn[..., None], rgb, rgb[iy, ix])
    out = np.dstack([np.clip(rgb, 0, 255), small[..., 3]]).astype(np.uint8)
    return Image.fromarray(out, 'RGBA')


def trim(im, floor=6):
    a = np.asarray(im)[..., 3] > floor
    ys, xs = np.where(a)
    return im.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))


def foot(im, share):
    """Where a painting meets the ground: across, the middle of what is drawn in its lower third;
    down, a share of its height, the near corner of the building rather than the near edge of the
    patch it stands on."""
    a = np.asarray(im)[..., 3] > 128
    h = a.shape[0]
    cols = a[int(h * 0.62):].sum(axis=0).astype(np.float64)
    ax = float((cols * np.arange(a.shape[1])).sum() / max(1.0, cols.sum()))
    return round(ax, 1), round(h * share, 1)


def main():
    os.makedirs('public/buildings', exist_ok=True)
    map_pieces, street, larges = [], {}, {}
    for job in PIECES:
        src = Image.open(job['src']).convert('RGBA')
        unit = job.get('unit')
        door = job.get('door')
        # the map's piece
        # a painting already cut small fades over as much of itself as the rest do
        soft, faded = soften(src, job.get('water', False), FADE * (src.width / 950 if unit else 1), bool(unit))
        if unit:
            piece, person = trim(soft), unit
        else:
            piece, person = trim(resample(soft, MAP_DOOR_PX / door)), MAP_DOOR_PX
        ax, ay = foot(piece, job.get('foot', 0.80))
        map_pieces.append(dict(name=job['name'], im=piece, door=person, unit=bool(unit), ax=ax, ay=ay))
        # the street's picture, the ground kept
        line = f"{job['name']:>15}  map {piece.width}x{piece.height}, {faded} px of ground faded"
        if job.get('street', True):
            if unit:
                pic, person = trim(src), unit
            else:
                pic, person = trim(resample(src, STREET_DOOR_PX / door)), STREET_DOOR_PX
            out = f"public/buildings/{job['name']}.webp"
            pic.save(out, 'WEBP', quality=STREET_QUALITY, method=6)
            sx, sy = foot(pic, job.get('foot', 0.80))
            street[job['name']] = dict(w=pic.width, h=pic.height, door=person, unit=bool(unit), ax=sx, ay=sy, bytes=os.path.getsize(out))
            line += f"; street {pic.width}x{pic.height}, {os.path.getsize(out)} bytes"
        if job.get('large'):
            # an old place's picture for its sheet: the whole painting, the ground kept, its keyed edge
            # taken in a pixel so no line of the key shows against a dark sheet
            a = np.asarray(src).copy()
            a[..., 3] = np.where(ndimage.binary_erosion(a[..., 3] > 128, iterations=2), a[..., 3], 0)
            big = trim(resample(Image.fromarray(a, 'RGBA'), LARGE_PX / src.width))
            os.makedirs('public/finds', exist_ok=True)
            out = f"public/finds/{job['name'][5:]}.webp"
            big.save(out, 'WEBP', quality=LARGE_QUALITY, alpha_quality=90, method=6)
            larges[job['name'][5:]] = dict(w=big.width, h=big.height)
            line += f"; large {big.width}x{big.height}, {os.path.getsize(out)} bytes"
        print(line)

    # the sheet: shelves, tallest first
    order = sorted(map_pieces, key=lambda p: -p['im'].height)
    x = y = PAD
    shelf = 0
    for p in order:
        if x + p['im'].width + PAD > SHEET_WIDTH:
            x, y, shelf = PAD, y + shelf + PAD, 0
        p['x'], p['y'] = x, y
        x += p['im'].width + PAD
        shelf = max(shelf, p['im'].height)
    height = y + shelf + PAD
    height = (height + 3) // 4 * 4
    sheet = np.zeros((height, SHEET_WIDTH, 4), np.uint8)
    for p in order:
        sheet[p['y']:p['y'] + p['im'].height, p['x']:p['x'] + p['im'].width] = np.asarray(p['im'])
    # the gutters take the colour of the nearest piece, at no alpha, so no mip pulls in black
    drawn = sheet[..., 3] > 0
    _, (iy, ix) = ndimage.distance_transform_edt(~drawn, return_indices=True)
    sheet[..., :3] = np.where(drawn[..., None], sheet[..., :3], sheet[iy, ix, :3])
    out = 'public/textures/buildings.webp'
    Image.fromarray(sheet, 'RGBA').save(out, 'WEBP', quality=MAP_QUALITY, alpha_quality=90, method=6)
    print(f'{out}: {SHEET_WIDTH}x{height}, {len(order)} pieces, {os.path.getsize(out)} bytes')
    print(f"public/buildings: {len(street)} pictures, {sum(v['bytes'] for v in street.values())} bytes in all, the largest {max(v['bytes'] for v in street.values())}")

    # the table
    lines = [
        '// Generated by scripts/pack-buildings.py from the paintings in art/settlement, art/diplomacy and',
        '// art/buildings. Do not edit by hand.',
        '//',
        "// BUILDINGS_ATLAS is the map's sheet: where each building sits in it, where it meets the ground,",
        '// and how many of its pixels a door is tall (personPx), which is the one scale every building is',
        '// cut to. A piece marked `unit` was cut to a standing person instead and stands at the units\' scale.',
        '// BUILDING_PICTURES are the larger pictures the street and the sheets show, one file each in',
        '// public/buildings, fetched when a screen first shows one.',
        '',
        "import type { AtlasManifest } from './billboards'",
        '',
        'export const BUILDINGS_ATLAS: AtlasManifest = {',
        "  texture: 'buildings.webp',",
        f'  size: [{SHEET_WIDTH}, {height}],',
        '  pieces: {',
    ]
    for p in sorted(map_pieces, key=lambda p: p['name']):
        key = p['name'] if p['name'].isidentifier() else f"'{p['name']}'"
        lines.append(f"    {key}: {{ x: {p['x']}, y: {p['y']}, w: {p['im'].width}, h: {p['im'].height}, anchorX: {p['ax']}, anchorY: {p['ay']}, personPx: {p['door']} }},")
    lines += ['  },', '}', '', '/** The pieces cut to a standing person at the units\' scale, not to a door. */',
              'export const UNIT_SCALE_PIECES: readonly string[] = [' + ', '.join(f"'{p['name']}'" for p in map_pieces if p['unit']) + ']', '',
              '/** A picture for the street and the sheets: its size, a door\'s height in it, and where it meets the ground. */',
              'export interface BuildingPicture { w: number; h: number; door: number; anchorX: number; anchorY: number; unit?: boolean }',
              '', 'export const BUILDING_PICTURES: Record<string, BuildingPicture> = {']
    for name in sorted(street):
        v = street[name]
        key = name if name.isidentifier() else f"'{name}'"
        lines.append(f"  {key}: {{ w: {v['w']}, h: {v['h']}, door: {v['door']}, anchorX: {v['ax']}, anchorY: {v['ay']}{', unit: true' if v['unit'] else ''} }},")
    lines += ['}', '', '/** The old places\' own pictures, one file each in public/finds, fetched when a sheet first shows one. */',
              'export const FIND_PICTURES: Record<string, { w: number; h: number }> = {']
    for name in sorted(larges):
        lines.append(f"  {name}: {{ w: {larges[name]['w']}, h: {larges[name]['h']} }},")
    lines += ['}', '']
    open('src/render/buildings-atlas.ts', 'w').write('\n'.join(lines))

    # the contact sheet: the map's pieces over summer grass, at the sheet's own pixels
    grass = np.zeros((height, SHEET_WIDTH, 3), np.float32) + np.array([136, 176, 76], np.float32)
    al = sheet[..., 3:4].astype(np.float32) / 255.0
    over = sheet[..., :3].astype(np.float32) * al + grass * (1 - al)
    Image.fromarray(over.astype(np.uint8), 'RGB').save('art/settlement/contact-map.jpg', quality=88)
    json.dump({'sheet': os.path.getsize(out), 'street': {k: v['bytes'] for k, v in street.items()}}, open('art/settlement/weights.json', 'w'), indent=1)


if __name__ == '__main__':
    main()
