// The names of places, on the map: a small board under every settlement the player knows of. Their own
// is a dark board with how many people live there; another charter's is filled with that charter's
// colour, and a place of the Crew's with theirs, so whose a place is can be read at a glance. Two
// testers took a rival's settlement for their own: the buildings are the same paintings, and a ring on
// the ground and a small flag were all that told them apart (DECISIONS.md 309).
//
// Like the counts on stacks (stacks.ts) it is DOM over the map, because the map draws no text, and it
// follows the camera from the renderer's frame hook. Below the zoom where a settlement is one mark
// the boards go too. Nothing here takes a touch: a tap on a board is a tap on its place, which
// `App.tap` asks `at` about, so that a drag begun on one still pans.

import { C } from '../sim/constants'
import type { GameState } from '../sim/state'
import { settlementKnown } from '../sim/fog'
import { charterParty, hasMet } from '../sim/ledger'
import { BUILD } from '../render/look'
import type { Scene } from '../render/scene'
import { PLACE_BOARD_Z } from './theme'
import { h, clear } from './dom'

export interface PlaceNames {
  /** After a state change: which places are known, and what they are called. */
  rebuild(s: GameState): void
  /** Every frame: where they are on the screen. */
  place(): void
  /** The tile of the place whose board is at a point of the screen, or null; or within so far of the point. */
  at(px: number, py: number, within?: number): number | null
  /** Show so many fewer people on a place's board for now, or none fewer: somebody seen walking up
   *  from the shore is counted as they get there (src/ui/moments.ts, 345). */
  hold(tile: number, fewer: number): void
}

export function mountPlaceNames(root: HTMLElement, scene: Scene): PlaceNames {
  const layer = h('div', { id: 'map-names' })
  root.append(layer)
  /** Where the strip along the top ends. A board that slid under it lay behind the turn and the gold. */
  let under = 0
  let places: { x: number; z: number; tile: number; fresh: boolean; el: HTMLElement; on: boolean; sx: number; sy: number; people: number | null; unit?: number }[] = []
  const held = new Map<number, number>()

  const rebuild = (s: GameState) => {
    clear(layer)
    places = []
    under = document.getElementById('hud')?.getBoundingClientRect().bottom ?? 0
    const w = s.world.width
    const board = (name: string, tile: number, cls: string, colour: string, people: number | null, fresh: boolean, unit?: number) => {
      const el = h('div', { class: `map-name ${cls}` }, h('span', { class: 'mn-board' }, name, people !== null ? h('b', {}, String(people - (held.get(tile) ?? 0))) : null))
      el.style.setProperty('--owner', colour)
      layer.append(el)
      places.push({ x: (tile % w) + 0.5, z: Math.floor(tile / w) + PLACE_BOARD_Z, tile, fresh, el, on: false, sx: 0, sy: 0, people, unit })
    }
    for (const st of s.settlements) {
      if (C.flags.fogOfWar && !settlementKnown(st)) continue
      const mine = st.owner === 0
      board(st.name, st.tile, mine ? 'mine' : 'theirs', s.charters[st.owner]?.colour ?? '', mine ? st.colonists.length : null, mine && st.founded === s.turn)
    }
    // another charter's lander, still looking for its shore: the same hull as the player's own, beside
    // which a tester's first question was why there were two of hers (decision 355)
    for (const u of s.units) if (u.owner > 0 && u.kind === 'lander') board(hasMet(s, charterParty(u.owner)) ? s.charters[u.owner]?.name ?? 'Another charter' : 'Another charter', u.tile, 'theirs', s.charters[u.owner]?.colour ?? '', null, false, u.id)
    for (const p of s.predecessors) if (!p.gone && (!C.flags.fogOfWar || p.scouted)) board(p.name, p.tile, 'crew', BUILD.predecessorRing, null, false)
    place()
  }

  const place = () => {
    const shown = scene.drawnClose
    for (const p of places) {
      // a lander's goes with it, and is there only while the lander is drawn
      const at = p.unit !== undefined ? scene.unitPositions.get(p.unit) : undefined
      if (at) { p.x = at[0]; p.z = at[1] - 0.5 + PLACE_BOARD_Z }
      const [sx, sy] = scene.cam.worldToScreen(p.x, p.z)
      // the first settlement's name comes up with its buildings, not while the lander is still coming in
      p.on = shown && (p.unit === undefined || at !== undefined) && !(p.fresh && scene.beaching) && sx > -120 && sy > under && sx < scene.cam.width + 120 && sy < scene.cam.height + 40
      p.sx = sx; p.sy = sy
      p.el.style.display = p.on ? '' : 'none'
      if (p.on) p.el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`
    }
  }

  const at = (px: number, py: number, within = 0): number | null => {
    for (const p of places) {
      if (!p.on) continue
      const b = p.el.firstElementChild as HTMLElement
      const half = b.offsetWidth / 2
      if (px >= p.sx - half - within && px <= p.sx + half + within && py >= p.sy - within && py <= p.sy + b.offsetHeight + within) return p.tile
    }
    return null
  }

  const hold = (tile: number, fewer: number) => {
    if (fewer > 0) held.set(tile, fewer)
    else held.delete(tile)
    const p = places.find(x => x.tile === tile)
    const b = p?.el.querySelector('b')
    if (p && b && p.people !== null) b.textContent = String(p.people - Math.max(0, fewer))
  }

  return { rebuild, place, at, hold }
}
