// The old places on the map: one painting each, standing on its tile.
//
// docs/builds/first-forty-turns.md section 7, src/sim/finds.ts. A find is seen before it is reached,
// so its picture stands from the moment its tile comes out of the fog, at the size of a cabin and
// plainly not one: a patch of old ground with something broken on it, and no banner or ring, because
// it is nobody's. The paintings are on the buildings' own sheet (scripts/pack-buildings.py), which
// is loaded after the first frame, and they are billboards like every other picture on the map, so
// a unit walking up to one is sorted against it. One that has been dealt with stays where it is,
// greyed a little: the map keeps its history.
//
// Every number comes from src/render/look.ts.

import * as THREE from 'three'
import type { GameState } from '../sim/state'
import { knownFinds } from '../sim/finds'
import { SPRITE, FIND } from './look'
import { BUILDINGS_ATLAS } from './buildings-atlas'
import { pieceSize } from './sprites'
import type { Billboard } from './billboards'

/** The painting of each kind of find on the buildings' sheet. */
export const findPiece = (kind: string) => `find-${kind}`

/** The pictures of every find the player has seen. `sheet` is the index the buildings' sheet was
 *  handed to buildBillboards at. */
export function buildFinds(s: GameState, heightAt: (x: number, z: number) => number, sheet: number): Billboard[] {
  const out: Billboard[] = []
  const w = s.world.width
  for (const f of knownFinds(s)) {
    const name = findPiece(f.kind)
    const piece = BUILDINGS_ATLAS.pieces[name]
    if (!piece) continue
    const [bw, bh] = pieceSize(name, piece)
    const width = bw * FIND.scale, height = bh * FIND.scale
    // the patch of ground is centred on its tile: the foot is where the painting meets the ground,
    // most of the way down it
    const x = (f.tile % w) + 0.5
    const z = Math.floor(f.tile / w) + 0.5 + (piece.anchorY / piece.h - 0.5) * height
    out.push({
      sheet, piece, x, z, y: Math.max(0, heightAt(x, z)), width, height, lift: SPRITE.lift, tint: new THREE.Color(1, 1, 1),
      exposure: SPRITE.exposure, sunSide: 0, probeHeight: SPRITE.probeHeight, flip: false,
      desaturate: f.done ? FIND.doneGrey : 0, tilt: 0, cut: 0, bob: 0, shade: SPRITE.shadowShare,
    })
  }
  return out
}

/** What changes when the finds the map draws do, for the scene to know its props want laying again:
 *  a find clears the trees off its own tile. */
export function findsKey(s: GameState): string {
  return knownFinds(s).map(f => f.tile).join(',')
}
