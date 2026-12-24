// A settlement, composed from paintings.
//
// Every settlement on the map is a handful of painted buildings: the settlers' own twenty-nine for
// the player's and the other charters', in every era, and the Crew's four for theirs. Build brief
// "diplomacy and conquest", section 5. This file is the composition: which buildings a place shows,
// where each stands, how big. The drawing itself is done by billboards.ts, which every picture on
// the map shares so that they can be sorted against one another.
//
// Which buildings. A dwelling always, by size and era: a cabin, a bunkhouse once the place grows, a
// house of stone and timber in the middle era and a brick town house in the late. The palisade once
// there are works. Then the buildings that say what the place is for, each line by its own painting
// at its own tier, the most developed first. Four at most, and fewer in a small place. The wharf,
// or the shipyard it becomes, stands apart from those on the shore, facing the water. Another
// charter's settlement is drawn by the same rules from the same paintings, and differs only by its
// banner and ring (settlements.ts).
//
// Where. Each kind of building has its place on a small lattice round the middle of the tile, so
// nothing moves when something else is built, and the lattice is mirrored or not from the
// settlement's own id, so two places are not one picture twice.
//
// How big. Every painting is cut so that its door is a person's height (scripts/pack-buildings.py),
// and on the map a building stands at one share of that, SPRITE.mapShare. The paintings are drawn
// already lit, from the upper left, and the scene's sun stands where theirs does (DECISIONS.md 66):
// the map's light is applied to them as a colour and a depth, not as a second lighting pass.
//
// Every number comes from src/render/look.ts.

import * as THREE from 'three'
import type { Settlement, PredecessorSettlement, BuildingLine } from '../sim/state'
import { SPRITE, UNIT_SPRITE } from './look'
import { BUILDINGS_ATLAS, UNIT_SCALE_PIECES } from './buildings-atlas'
import type { AtlasPiece, Billboard } from './billboards'

function hash(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h = h ^ (h >>> 16)
  return ((h >>> 0) % 10000) / 10000
}

// ---- which painting ----------------------------------------------------------------------------------

/** The painting of each building line, by tier. Build brief section 5's table: a tier without a
 *  painting of its own draws its line's, and its name carries the difference. The rope mill borrows
 *  the linen mill, as the table allows; no redoubt was painted, so the works are the palisade at
 *  every tier. The one table that names them: the map, the ring, the street and the sheets all read
 *  it, through `linePiece`. */
export const LINE_PIECES: Record<BuildingLine, [string, string, string]> = {
  carpenter: ['carpenter', 'sawmill', 'sawmill'],
  smelter: ['smelter', 'foundry', 'ironworks'],
  toolworks: ['toolworks', 'toolworks', 'toolworks'],
  armoury: ['armoury', 'armoury', 'armoury'],
  linenWorks: ['linen', 'linen', 'mill'],
  ropeWorks: ['rope', 'rope', 'mill'],
  dyeWorks: ['dye', 'dye', 'dye'],
  still: ['still', 'still', 'still'],
  finishing: ['finishing', 'finishing', 'finishing'],
  meeting: ['meeting', 'meeting', 'meeting'],
  press: ['press', 'press', 'press'],
  school: ['school', 'school', 'school'],
  storage: ['granary', 'warehouse', 'warehouse'],
  stable: ['stable', 'stable', 'stable'],
  wharf: ['wharf', 'wharf', 'shipyard'],
  works: ['palisade', 'palisade', 'palisade'],
  agentOffice: ['agent', 'agent', 'agent'],
  consignment: ['consignment', 'consignment', 'consignment'],
}

/** The painting that stands for a building line at a tier; the first tier's where none is given. */
export function linePiece(line: BuildingLine, tier = 1): string {
  return LINE_PIECES[line][Math.max(0, Math.min(2, Math.round(tier) - 1))]
}

/** The painting of anything being built, and of the lander beached where it founded a place. */
export const FRAME_PIECE = 'frame'
export const LANDER_PIECE = 'lander-beached'

/** The era a settlement of the player's has built its way to: the middle era once two of its
 *  buildings stand at the second tier, the late era once two stand at the third. */
export function eraOf(st: Settlement): 0 | 1 | 2 {
  let t2 = 0, t3 = 0
  for (const v of Object.values(st.buildings)) { if (v >= 2) t2++; if (v >= 3) t3++ }
  if (t3 >= 2) return 2
  if (t2 >= 2) return 1
  return 0
}

/** The era a settlement is drawn in: what it has built, for the player's; for another charter's,
 *  which is abstract inside, what its people come to. */
export function eraFor(st: Settlement, pop: number): 0 | 1 | 2 {
  if (st.owner === 0) return eraOf(st)
  return pop >= SPRITE.rivalEraAt[1] ? 2 : pop >= SPRITE.rivalEraAt[0] ? 1 : 0
}

/** Where people live, by era and by size. */
export function dwellingFor(pop: number, era: number): string {
  if (era >= 2) return 'townhouse'
  if (era >= 1) return 'house'
  return pop >= SPRITE.bunkhouseAt ? 'bunkhouse' : 'cabin'
}

/** How many buildings a place of this many people has standing: two to begin with, four by the
 *  time a handful live there, and never more. */
export function pieceCount(pop: number): number {
  let n = SPRITE.fromCount
  for (const at of SPRITE.growAt) if (pop >= at) n++
  return Math.min(SPRITE.maxCount, n)
}

/** Whether a settlement is still only the lander that founded it: the player's first, before it has
 *  built anything of its own. The tools it began with are aboard; nothing is standing yet, so the
 *  one way mission reads as one (DECISIONS.md 203). */
export function stillInLander(st: Settlement, landing: boolean): boolean {
  return landing && st.owner === 0 && st.conditions['built'] === undefined && !!BUILDINGS_ATLAS.pieces[LANDER_PIECE]
}

/** The lines in the order they matter. What a place has built for itself says more of it than what
 *  every place is given, so the carpenter's shop and the hall each begins with come last, and of the
 *  rest the more made a thing is the sooner it stands: a place with a still is a place that distils,
 *  whatever else it holds. So what was built last is, most often, what is seen (decision 341). */
const LINE_ORDER: BuildingLine[] = [
  'finishing', 'still', 'dyeWorks', 'ropeWorks', 'linenWorks', 'armoury', 'toolworks', 'smelter',
  'stable', 'storage', 'school', 'press', 'consignment', 'agentOffice', 'carpenter', 'meeting',
]

/** What is going up, where it is a painting the place does not have yet: the line and the tier it
 *  will stand at. A building under way is given its place as if it stood, so that its frame stands
 *  where it will, nothing moves on the turn it is finished, and the finished one can be seen to go
 *  up in the frame's own place (decision 341). Null for another charter's, which builds nothing. */
export function underWay(st: Settlement): { line: BuildingLine; tier: number; fresh: boolean } | null {
  const b = st.owner === 0 ? st.building : null
  if (!b || b.id.tier <= st.buildings[b.id.line]) return null
  return { line: b.id.line, tier: b.id.tier, fresh: st.buildings[b.id.line] <= 0 }
}

/** The tier a line is drawn at. The player's own are what they are. Another charter's settlement is
 *  abstract inside and builds nothing past the first tier, so its buildings are drawn at its era's
 *  tier: a rival town of the late era is brick and slate like the player's. */
function drawnTier(st: Settlement, line: BuildingLine, era: number): number {
  const held = st.buildings[line]
  if (held <= 0) return 0
  return st.owner === 0 ? held : Math.max(held, era + 1)
}

/** The buildings a settlement will show, in the order they are given their places, with the frame
 *  standing in for whatever is going up: the dwelling, the palisade once there are works, the lander
 *  that founded a place through its first era, and the buildings that say what the place is for, the
 *  most developed first and otherwise in the order above. A place whose purpose is food or horses
 *  shows its granary or stable before it has built one, as it always has. Something being raised a
 *  tier keeps its old painting until the new one stands, in the place the new one will have. Only
 *  the first few are drawn (pieceCount); the wharf is not among them (wharfPiece).
 *
 *  What is going up is always among the few, and so is what was finished last, in the same place: the
 *  first building of all was not drawn, with its frame, where the ground had given the settlement a
 *  workshop that came before it in the order. What the ground gave comes after what was built. */
function planned(st: Settlement, pop: number, landing: boolean): string[] {
  const out: string[] = []
  const want = (name: string) => { if (!out.includes(name) && BUILDINGS_ATLAS.pieces[name]) out.push(name) }
  const up = underWay(st)
  // the place as it will be when what is going up stands
  const as: Settlement = up ? { ...st, buildings: { ...st.buildings, [up.line]: up.tier } } : st
  const era = eraFor(st, pop)
  want(dwellingFor(pop, era))
  if (st.buildings.works > 0) want(linePiece('works', st.buildings.works))
  else if (up?.line === 'works') want(FRAME_PIECE)
  if (landing && era === 0 && BUILDINGS_ATLAS.pieces[LANDER_PIECE]) want(LANDER_PIECE)
  const lines: { piece: string; tier: number; at: number; line: BuildingLine }[] = []
  LINE_ORDER.forEach((line, at) => {
    let tier = drawnTier(as, line, era)
    if (tier === 0 && ((line === 'storage' && st.orders.purpose === 'food') || (line === 'stable' && st.orders.purpose === 'horses'))) tier = 1
    if (tier <= 0) return
    const rising = up !== null && up.line === line
    lines.push({ piece: rising ? (up.fresh ? FRAME_PIECE : linePiece(line, drawnTier(st, line, era))) : linePiece(line, tier), tier: Math.min(3, tier), at: line === st.given ? LINE_ORDER.indexOf('carpenter') - 0.5 : at, line })
  })
  // the most developed first: a town with an ironworks is an iron town, whatever else it holds
  lines.sort((a, b) => (b.tier - a.tier) || (a.at - b.at))
  for (const l of lines) want(l.piece)
  // what is going up, or was finished last, takes the last of the places drawn where it would have none
  const news = lines.find(l => l.line === (up ? up.line : st.lastBuilt))?.piece, n = pieceCount(pop)
  if (news && out.indexOf(news) >= n) { out.splice(out.indexOf(news), 1); out.splice(n - 1, 0, news) }
  return out
}

/** Which buildings a settlement shows: the lander, and the frame of its first building where that
 *  is going up, while the first settlement is still only that; else all that `planned` gives. */
export function piecesFor(st: Settlement, pop: number, landing = false): string[] {
  const all = planned(st, pop, landing)
  if (!stillInLander(st, landing)) return all
  // the frame keeps the place it will have among the rest, so the rest are counted and not drawn
  return all.slice(0, pieceCount(pop)).filter(name => name === LANDER_PIECE || name === FRAME_PIECE)
}

/** The painting on a settlement's shore: the wharf, or the shipyard at its third tier. Null where
 *  there is none. */
export function wharfPiece(st: Settlement, pop: number): string | null {
  const tier = drawnTier(st, 'wharf', eraFor(st, pop))
  // a first wharf going up is its frame on the shore, where the wharf will stand (decision 341)
  const up = underWay(st)
  const name = tier > 0 ? linePiece('wharf', tier) : up?.line === 'wharf' ? FRAME_PIECE : null
  return name && BUILDINGS_ATLAS.pieces[name] ? name : null
}

// ---- how big, and where ---------------------------------------------------------------------------------

/** How large a painting stands on the map, in tiles: its size in doors, a door a person's height,
 *  at the map's share of that. The lander was cut to a person at the units' scale and stands at it. */
export function pieceSize(name: string, piece: AtlasPiece): [number, number] {
  const person = piece.personPx ?? 1
  const share = UNIT_SCALE_PIECES.includes(name) ? 1 : SPRITE.mapShare
  const k = (UNIT_SPRITE.tileHeight * share) / person
  return [piece.w * k, piece.h * k]
}

const COLOUR = new THREE.Color()

/** One painting standing at a point. */
function stand(name: string, sheet: number, x: number, z: number, y: number, seed: number, flip = false): Billboard {
  const piece = BUILDINGS_ATLAS.pieces[name]
  const [width, height] = pieceSize(name, piece)
  // a tint of one is the painting as it was painted, so the wander is around that rather than from it
  const warm = (hash(seed, 4) - 0.5) * SPRITE.hueJitter
  const value = 1 + (hash(seed, 5) - 0.5) * SPRITE.valueJitter
  COLOUR.setRGB(value * (1 + warm), value, value * (1 - warm))
  return {
    sheet, piece, x, z, y, width, height, lift: SPRITE.lift, tint: COLOUR.clone(),
    exposure: SPRITE.exposure, sunSide: 0, probeHeight: SPRITE.probeHeight,
    flip, desaturate: 0, tilt: 0, cut: 0, bob: 0, shade: SPRITE.shadowShare,
  }
}

/** Which way the water lies from a settlement, for its wharf: the offsets to try, the south and its
 *  corners first, because the paintings' own water lies toward the viewer, then east and west, and
 *  the north last. */
const SHORE_SIDES: [number, number][] = [[0, 1], [1, 1], [-1, 1], [1, 0], [-1, 0], [1, -1], [-1, -1], [0, -1]]

/** Where a building stands when the place it was given is water. A footprint this size reaches past
 *  the tile, and a coastal settlement's can reach past the coast with it. Walking each such building
 *  back toward the middle piled a harbour town into one heap, so it is given the nearest ground round
 *  the middle instead that keeps it clear of the buildings already standing. */
function groundFor(x: number, z: number, cx: number, cz: number, onLand: (x: number, z: number) => boolean, standing: Billboard[]): [number, number] {
  if (onLand(x, z)) return [x, z]
  let best: [number, number] | null = null, bestScore = -Infinity
  for (const r of SPRITE.shoreRings) {
    for (let k = 0; k < SPRITE.shoreSteps; k++) {
      const a = (k / SPRITE.shoreSteps) * Math.PI * 2
      const px = cx + Math.cos(a) * r, pz = cz + Math.sin(a) * r
      if (!onLand(px, pz)) continue
      let clear = SPRITE.shoreClear
      for (const b of standing) clear = Math.min(clear, Math.hypot(b.x - px, b.z - pz))
      // clear of the others first, then near where it was meant to stand
      const score = clear * 2 - Math.hypot(px - x, pz - z)
      if (score > bestScore) { bestScore = score; best = [px, pz] }
    }
  }
  return best ?? [cx, cz]
}

/** The buildings of one settlement, laid out from its id so the place never reshuffles.
 *  `sheet` is the index the buildings' sheet was handed to buildBillboards at. */
export function layOut(
  st: Settlement,
  pop: number,
  cx: number,
  cz: number,
  heightAt: (x: number, z: number) => number,
  onLand: (x: number, z: number) => boolean,
  sheet: number,
  landing = false,
): Billboard[] {
  const n = pieceCount(pop)
  // every place is given as if the whole of it stood, and only what stands is drawn: a first
  // settlement that is still its lander draws the lander and the frame, each where it will stay
  const names = planned(st, pop, landing).slice(0, n)
  const drawn = stillInLander(st, landing) ? new Set([LANDER_PIECE, FRAME_PIECE]) : null
  const id = st.id
  // a place is mirrored or not from its id, so two settlements are not the same picture
  const mirror = hash(id, 7) > 0.5 ? -1 : 1
  const slots = SPRITE.slots
  // each kind has its place: the dwelling, the palisade, and the rest in whatever is left, the back first
  const taken = new Set<number>()
  const place = new Map<string, number>()
  const dwelling = names.find(nm => nm === 'cabin' || nm === 'bunkhouse' || nm === 'house' || nm === 'townhouse')
  if (dwelling) { place.set(dwelling, SPRITE.dwellingSlot); taken.add(SPRITE.dwellingSlot) }
  // (and its frame where it is going up, which is where it will stand)
  const wall = names.includes('palisade') ? 'palisade' : underWay(st)?.line === 'works' && names.includes(FRAME_PIECE) ? FRAME_PIECE : null
  if (wall) { place.set(wall, SPRITE.palisadeSlot); taken.add(SPRITE.palisadeSlot) }
  for (const nm of names) {
    if (place.has(nm)) continue
    let k = 0
    while (taken.has(k) && k < slots.length - 1) k++
    place.set(nm, k); taken.add(k)
  }
  const out: Billboard[] = []
  // the wharf first, on the shore side, facing the water, so the rest can stand clear of it. The
  // paintings' water lies to the lower right, so one whose water is to the left is drawn the other
  // way round
  const wharf = wharfPiece(st, pop)
  let quay: Billboard | null = null
  if (wharf && !stillInLander(st, landing)) {
    const side = SHORE_SIDES.find(([dx, dz]) => !onLand(Math.floor(cx) + dx + 0.5, Math.floor(cz) + dz + 0.5))
    if (side) {
      const [dx, dz] = side
      const reach = SPRITE.wharfReach / Math.hypot(dx, dz) * (dx !== 0 && dz !== 0 ? 1.15 : 1)
      const x = cx + dx * reach, z = cz + dz * reach
      quay = stand(wharf, sheet, x, z, Math.max(0, heightAt(x, z)), id * 13 + 9, dx < 0)
      out.push(quay)
    }
  }
  // ground a building can stand on: land by the tile, above the water as the coast is actually drawn
  // (the shore wanders inside its tile), and clear of the wharf
  const clearOfQuay = (x: number, z: number) => onLand(x, z) && heightAt(x, z) > SPRITE.dryAbove && (!quay || Math.hypot(quay.x - x, quay.z - z) >= SPRITE.wharfClear)
  // those whose own place is good ground stand first, and the rest are found ground clear of them
  const wanted = names.map(nm => {
    const k = place.get(nm) ?? 0
    const slot = slots[Math.min(slots.length - 1, k)]
    const jx = (hash(id * 31 + k, 2) - 0.5) * SPRITE.jitter
    const jz = (hash(id * 31 + k, 3) - 0.5) * SPRITE.jitter
    return { nm, k, x: cx + slot[0] * mirror + jx, z: cz + slot[1] + jz }
  })
  for (const w of wanted) if (clearOfQuay(w.x, w.z)) out.push(stand(w.nm, sheet, w.x, w.z, heightAt(w.x, w.z), id * 13 + w.k))
  for (const w of wanted) {
    if (clearOfQuay(w.x, w.z)) continue
    const [x, z] = groundFor(w.x, w.z, cx, cz, clearOfQuay, out)
    out.push(stand(w.nm, sheet, x, z, heightAt(x, z), id * 13 + w.k))
  }
  if (drawn) return out.filter(b => b === quay || [...drawn].some(name => BUILDINGS_ATLAS.pieces[name] === b.piece))
  return out
}

/** The buildings of one settlement of the Crew: the hall at the middle, a house and more with its
 *  people, the Bloom frames where it grows Bloom or has grown rich, and the wall once it has
 *  fortified. `pop` is its people (src/sim/crew.ts). */
export function layOutCrew(
  p: PredecessorSettlement,
  pop: number,
  cx: number,
  cz: number,
  heightAt: (x: number, z: number) => number,
  onLand: (x: number, z: number) => boolean,
  sheet: number,
): Billboard[] {
  const c = SPRITE.crew
  const mirror = hash(p.id, 11) > 0.5 ? -1 : 1
  const wanted: [string, [number, number]][] = [['crew-hall', c.hall]]
  let houses = 1
  for (const at of c.houseAt) if (pop >= at) houses++
  const walled = (p.works ?? 0) > 0
  // the third house stands where the wall goes
  for (let k = 0; k < Math.min(houses, c.houses.length - (walled ? 1 : 0)); k++) wanted.push(['crew-house', c.houses[k]])
  if (p.teaches === 'bloom' || p.wealth >= c.framesAtWealth) wanted.push(['crew-frames', c.frames])
  if (walled) wanted.push(['crew-wall', c.wall])
  const out: Billboard[] = []
  wanted.forEach(([name, at], k) => {
    if (!BUILDINGS_ATLAS.pieces[name]) return
    let x = cx + at[0] * mirror + (hash(p.id * 31 + k, 2) - 0.5) * SPRITE.jitter
    let z = cz + at[1] + (hash(p.id * 31 + k, 3) - 0.5) * SPRITE.jitter
    ;[x, z] = groundFor(x, z, cx, cz, (px, pz) => onLand(px, pz) && heightAt(px, pz) > SPRITE.dryAbove, out)
    out.push(stand(name, sheet, x, z, heightAt(x, z), p.id * 17 + k))
  })
  return out
}
