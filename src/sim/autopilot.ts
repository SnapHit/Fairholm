// The voyage, played by the machine. Two things need to sail a lander to a coast and found: the
// rival charters, whose landers come down in fog at fair distances and found by the player's own
// rules, and the tests, which have to get a game ashore before they can test anything. Both use
// this. It is a rule of thumb, not a plan: score every legal coastal site the lander could reach
// by what its ring would yield, prefer the near ones, sail toward the best, and found when it is
// beside it.
//
// Nothing here writes to the state. It returns actions for the player, and for the rivals it
// returns the choice and lets rivals.ts make it.

import { C } from './constants'
import type { GameState, Unit, TileGood, Settlement, QueueItem, QueueChoice, Colonist, UnitOrder } from './state'
import type { Action } from './actions'
import type { System } from './turn'
import { foundingProblem } from './settlement'
import { tileOffers, tileYield, foodBalance, clerksRequired, workerOutput } from './labour'
import { TRADES, nameOf } from './people'
import { neighbours8, isLand, isCoastal, sailingDistance, landingViable, dist } from './worldgen'
import { findPath, enterCost } from './units'
import { sightOf } from './fog'
import { lineCrossedAt } from './ledger'

/** How good a settlement would be here: the best yield of each ring tile, food counting for more,
 *  plus a little for water beside it and a river through it. The settlement's own tile yields its
 *  food free, so the centre counts twice. */
export function siteScore(s: GameState, tile: number): number {
  const w = s.world.width, h = s.world.height
  let score = 0, water = 0, river = 0
  for (const i of [tile, ...neighbours8(w, h, tile)]) {
    const t = s.world.tiles[i]
    if (t.terrain === 'water') { water++; score += 2; continue }
    if (t.river) river++
    let best = 0
    for (const g of tileOffers(t) as TileGood[]) {
      const v = tileYield(s, i, g, null) * (g === 'food' ? 1.5 : g === 'timber' ? 1.2 : 1)
      if (v > best) best = v
    }
    score += best * (i === tile ? 2 : 1)
  }
  // a little water is a port and a river is fresh water; a ring that is mostly sea is thin ground
  score += Math.min(water, 3) * 1.5 - Math.max(0, water - 4) * 3 + (river ? 3 : 0)
  return score
}

/** What ground would give a settlement founded on it, from what the player has seen of the eight
 *  tiles round it (DECISIONS.md 205): the food three people on its best plots would grow, with the
 *  centre's own; how many tiles carry forest to cut timber from, without which nothing can be built
 *  but with bought timber; fresh water; and how many of the eight are unseen. The words are for the
 *  card under the map, short enough for a phone. */
export function siteReport(s: GameState, tile: number, all = false): { food: number; forest: number; river: boolean; unseen: number; words: string; poor: boolean } {
  const w = s.world.width, h = s.world.height
  const foods: number[] = []
  let forest = 0, unseen = 0, river = !!s.world.tiles[tile].river
  for (const i of neighbours8(w, h, tile)) {
    const t = s.world.tiles[i]
    if (!t.explored && !all) { unseen++; continue }
    if (t.river) river = true
    if (t.terrain === 'water') { foods.push(tileYield(s, i, 'food', null)); continue }
    if (tileOffers(t).includes('timber') && tileYield(s, i, 'timber', null) > 0) forest++
    foods.push(tileYield(s, i, 'food', null))
  }
  const food = tileYield(s, tile, 'food', null) + foods.sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0)
  const poor = forest === 0 && unseen < 4
  const words = `food ${food}, ${forest ? `forest on ${forest} tile${forest === 1 ? '' : 's'}` : 'no forest to build with'}${river ? ', fresh water' : ''}${unseen ? `, ${unseen} tiles unseen` : ''}`
  return { food, forest, river, unseen, words, poor }
}

/** How good a first home a shore would make (DECISIONS.md 289): the ring's worth, more for forest to
 *  build with and for fresh water, and a good deal less for none: a settlement with no forest builds
 *  nothing it does not buy the timber for. From what the player has seen, or with `all` from the
 *  ground as it is, which only the ring on the water reads. */
export function homeScore(s: GameState, tile: number, all = false): number {
  const r = siteReport(s, tile, all)
  const H = C.guide.home
  return siteScore(s, tile) + Math.min(r.forest, H.forestCounted) * H.perForest + (r.river ? H.freshWater : 0) - (r.forest === 0 ? H.noForest : 0)
}

/** Whether a shore would make a good first home: forest to build with and food for those aboard. */
export function goodHome(s: GameState, tile: number, all = false): boolean {
  const r = siteReport(s, tile, all)
  return r.forest >= C.guide.home.forest && r.food >= C.guide.home.food
}

/** Where a unit on foot told to explore would head next: the nearest unseen land, and the way there, or
 *  null where there is none to see or no way to it. The order in src/sim/orders.ts and the card's Explore read the
 *  same thing, so the card never offers what would do nothing (DECISIONS.md 194, 286). */
export function exploreWay(s: GameState, u: Unit): { to: number; path: number[] | null } | null {
  const w = s.world.width
  let best = -1, bd = 1e9
  for (let i = 0; i < s.world.tiles.length; i++) {
    const t = s.world.tiles[i]
    if (t.explored || !isLand(t) || t.terrain === 'mountain') continue
    const d = dist(w, u.tile, i)
    if (d < bd) { bd = d; best = i }
  }
  if (best < 0) return null
  const path = findPath(s, u, u.tile, best, 120)
  // the nearest may lie over water nobody on foot can cross: then the nearest there is a way to. Until
  // 24 December 2026 whoever was sent to look stopped where they stood, and the card sent them again
  return path ? { to: best, path } : nearestWalkable(s, u) ?? { to: best, path: null }
}

/** The nearest unseen land there is a way to over ground that has been seen, a tile at a time out from
 *  where somebody stands. */
function nearestWalkable(s: GameState, u: Unit): { to: number; path: number[] } | null {
  const w = s.world.width, h = s.world.height
  const from = new Int32Array(s.world.tiles.length).fill(-2)
  from[u.tile] = -1
  const next = [u.tile]
  for (let k = 0; k < next.length; k++) for (const n of neighbours8(w, h, next[k])) {
    if (from[n] !== -2) continue
    const t = s.world.tiles[n]
    if (t.explored ? !isFinite(enterCost(s, u, n)) || s.settlements.some(x => x.tile === n && x.owner !== u.owner) : !isLand(t) || t.terrain === 'mountain') continue
    from[n] = next[k]
    if (t.explored) { next.push(n); continue }
    const way = findPath(s, u, u.tile, n, 120)
    if (way) return { to: n, path: way }
  }
  return null
}

/** Somebody on foot at a tile, for asking where they could go before anybody has been sent. */
function walkerAt(tile: number): Unit {
  return { id: -1, owner: 0, kind: 'colonist', tile, quality: 'raw', moves: 1, cargo: {}, colonist: null, order: null, path: [], damage: 0, progress: 0, since: {}, flagged: true, aboard: [] }
}

/** Whether somebody sent out from a tile on foot would find anywhere near by that nobody has seen. */
export function canLookFrom(s: GameState, tile: number): boolean {
  return unseenLandNear(s, tile, C.autopilot.settleRange.max) && !!exploreWay(s, walkerAt(tile))?.path?.length
}

/** The best ground for new settlements within reach of a settlement, best first: legal to found, not
 *  on a people's land or crowding a rival's settlement, scored by the ring, with a bonus for a coast,
 *  less for every tile of walking and for ground nobody has seen. The settlers of the machine players
 *  take the first; the interface marks the best three for the player's own (DECISIONS.md 195). With
 *  `spread`, no two closer than that; with `walk`, only ground a colonist could walk to from here;
 *  with `seen`, only ground the player has seen. */
export function bestSites(s: GameState, from: Pick<Settlement, 'tile'>, n = 3, opts: { spread?: number; walk?: boolean; seen?: boolean } = {}): number[] {
  const w = s.world.width, h = s.world.height
  const tiles = s.world.tiles
  const r = C.autopilot.settleRange
  const found: { i: number; score: number; marked: boolean }[] = []
  const own = opts.seen ? s.settlements.filter(st => st.owner === 0) : []
  const second = own.length === 1 ? own[0].tile : null
  for (let dz = -r.max; dz <= r.max; dz++) for (let dx = -r.max; dx <= r.max; dx++) {
    const x = (from.tile % w) + dx, z = Math.floor(from.tile / w) + dz
    if (x < 0 || z < 0 || x >= w || z >= h) continue
    const i = z * w + x
    const d = Math.max(Math.abs(dx), Math.abs(dz))
    if (d < r.min || d > r.max) continue
    const t = tiles[i]
    if (!isLand(t) || t.terrain === 'mountain') continue
    // the player is shown only ground they have seen: marking a place in the fog would tell them
    // what lies under it
    if (opts.seen && !t.explored) continue
    // nor on top of an old place that stands there: the ring for the second settlement was drawn over a
    // wreck, with the field just marked for its crop three tiles the other way (decision 350)
    if (opts.seen && (s.finds?.places ?? []).some(f => f.tile === i)) continue
    if (foundingProblem(s, i) !== null) continue
    if (s.settlements.some(st => st.owner > 0 && dist(w, st.tile, i) < C.autopilot.rivalClearance)) continue
    if (s.predecessors.some(p => p.territory.includes(i))) continue
    // nor inside a line agreed with a charter, where founding would break it (DECISIONS.md 215)
    if (lineCrossedAt(s, i)) continue
    // ground nobody has seen is a guess; a settler walking to it sees it on the way
    // for the player's second settlement, ground of another kind than the first's counts for more:
    // the goal asks for different ground, and the place marked used to be next door (decision 319)
    const other = second !== null && differs(s, second, i) ? C.autopilot.differentBonus : 0
    // and for the player, ground they marked at an old place, near enough to be worked from here
    const marked = !!opts.seen && markedReach(s, i)
    const score = siteScore(s, i) + (isCoastal(w, h, tiles, i) ? C.autopilot.coastalSiteBonus : 0) - d - (t.explored ? 0 : C.autopilot.unseenSitePenalty) + other + (marked ? C.guide.markedBonus : 0)
    found.push({ i, score, marked })
  }
  // best first; equal scores keep the order of the scan, which is the order the settlers always took
  found.sort((a, b) => b.score - a.score)
  // what the player is shown is ground the game stands behind (DECISIONS.md 293): with forest in
  // sight to build with, wherever any such ground can be walked to. Founding where there is none is
  // asked about first, and a place the map had marked was then one the game told the player off for.
  // Only where no ground in reach has forest is bare ground marked, and its card says so
  if (opts.seen) {
    // (ground beside a place they marked will do without: another settlement makes the frame for it,
    // decision 338, and it was marked to be built beside)
    const wooded = found.filter(f => f.marked || siteReport(s, f.i).forest > 0)
    if (wooded.length) { found.length = 0; found.push(...wooded) }
  }
  const walker = opts.walk ? walkerAt(from.tile) : null
  const out: number[] = []
  for (const f of found) {
    if (out.length >= n) break
    if (opts.spread && out.some(o => dist(w, o, f.i) < opts.spread!)) continue
    if (walker && !findPath(s, walker, from.tile, f.i)) continue
    out.push(f.i)
  }
  return out
}

/** Whether a settlement at a tile would have in reach ground the player marked at an old place. Read
 *  from the state as it is stored, since src/sim/finds.ts reads this file. */
export function markedReach(s: GameState, tile: number): boolean {
  return (s.finds?.places ?? []).some(f => f.done?.choice === 'mark' && f.tile !== tile && dist(s.world.width, f.tile, tile) <= 1)
}

/** What the ground round a tile gives besides food and timber, from what the player has seen: the
 *  crops, the ore, the pasture. */
function kinds(s: GameState, tile: number): Set<TileGood> {
  const out = new Set<TileGood>()
  for (const i of [tile, ...neighbours8(s.world.width, s.world.height, tile)]) {
    const t = s.world.tiles[i]
    if (!t.explored || t.terrain === 'water') continue
    for (const g of tileOffers(t) as TileGood[]) if (g !== 'food' && g !== 'timber' && tileYield(s, i, g, null) >= C.autopilot.differentYield) out.add(g)
  }
  return out
}

/** Whether ground at `site` is of another kind than a settlement's at `homeTile`: it gives
 *  something worth working that the other does not. */
export function differs(s: GameState, homeTile: number, site: number): boolean {
  const here = kinds(s, homeTile)
  for (const g of kinds(s, site)) if (!here.has(g)) return true
  return false
}

/** Everybody a settlement could send out to found, whoever is least missed first: someone idle past the
 *  clerks the ledger needs, then by what their work is worth, a body on food only where the settlement
 *  stays fed without them, and never a master, nor whoever is at school while there is anybody else.
 *  Only from a settlement of `C.founding.fromPeople` or more. */
export function settlersFrom(s: GameState, st: Settlement): number[] {
  if (st.colonists.length < C.founding.fromPeople) return []
  const spare = st.colonists.map((c, i) => c.job.kind === 'idle' ? i : -1).filter(i => i >= 0).slice(clerksRequired(st.colonists.length))
  const fed = foodBalance(s, st)
  const working: { i: number; v: number }[] = []
  st.colonists.forEach((c, i) => {
    if (c.standing === 'master' || c.job.kind === 'idle') return
    const makes = c.job.kind === 'tile' ? tileYield(s, c.job.tile, c.job.good, c) : 0
    if (c.job.kind === 'tile' && c.job.good === 'food' && fed - makes < 0) return
    working.push({ i, v: c.job.kind === 'tile' ? makes * (c.job.good === 'food' ? 3 : 1) : 6 })
  })
  const all = [...spare, ...working.sort((a, b) => a.v - b.v).map(x => x.i)]
  const others = all.filter(i => st.education?.colonist !== st.colonists[i].id)
  return others.length ? others : all
}

/** Who a settlement can best spare to found: the first of those it could send. -1 when nobody. */
export function settlerFrom(s: GameState, st: Settlement): number {
  return settlersFrom(s, st)[0] ?? -1
}

/** What somebody does at a settlement now, as the end of a sentence: what is lost there if they go. */
export function worksAs(s: GameState, c: Colonist): string {
  if (c.job.kind === 'tile') return `makes ${tileYield(s, c.job.tile, c.job.good, c)} ${c.job.good} a turn here`
  if (c.job.kind === 'building') {
    const line = c.job.line, out = C.buildings.lines[line].output
    return out ? `makes ${workerOutput(c, line)} ${out} a turn here` : line === 'school' ? 'teaches here' : line === 'meeting' ? 'sits in the meeting house here' : 'has work here'
  }
  return 'has nothing to do here'
}

/** Whoever is sent out is chosen by the player, by face, as whoever is woken is (decision 350): up to
 *  three, the least missed first, each with what they were and what stops if they go. Both testers of
 *  the last round were sent somebody they would have kept: "It picked Tilda to leave. I liked Tilda."
 *  `first` is who goes first in the list, where the asking card has its own reason for one. */
export function sendChoices(s: GameState, st: Settlement, opts: { first?: number; order?: UnitOrder } = {}): QueueChoice[] {
  const could = settlersFrom(s, st)
  const all = opts.first !== undefined && opts.first >= 0 ? [opts.first, ...could.filter(i => i !== opts.first)] : could
  return all.slice(0, C.founding.offered).map(i => {
    const c = st.colonists[i]
    const does = worksAs(s, c)
    return {
      label: `Send ${nameOf(c)}`,
      hint: `${c.trade && C.flags.people ? `Was ${TRADES[c.trade].was}, and ${does}` : `${does[0].toUpperCase()}${does.slice(1)}`}.`,
      face: c.face,
      action: { t: 'equip', settlement: st.id, colonist: i, as: 'colonist', ...(opts.order ? { order: opts.order } : {}) },
    }
  })
}

/** Where a settlement could found a new one: the opportunity card, on the biggest settlement that can
 *  spare someone and has good ground within a walk, while none of the player's colonists is out on
 *  the land already. It offers Send someone out, which equips them as a colonist on foot; the
 *  interface then chooses them and rings the best ground (DECISIONS.md 195). */
export function foundingChances(s: GameState): QueueItem[] {
  const own = s.settlements.filter(x => x.owner === 0)
  if (!own.length) return []
  // the first time it is the goal's own card that offers it, when its turn comes (src/sim/guide.ts):
  // an opportunity lapses once it has been passed over twice, and one shown in the first busy turns
  // would be gone before it was wanted
  if (own.length === 1 && C.flags.guide) return []
  if (s.units.some(u => u.owner === 0 && u.kind === 'colonist')) return []
  // nor straight after a founding: the new place is the news for a few turns
  if (own.some(x => s.turn - x.founded < C.queue.reviewOrdersAfter)) return []
  const w = s.world.width
  for (const st of own.slice().sort((a, b) => b.colonists.length - a.colonists.length)) {
    if (settlerFrom(s, st) < 0) continue
    // bare ground only where there is nowhere left near by to look for some with forest (decision 335)
    const site = woodedSite(s, st) ?? (bareWillDo(s, st) ? bestSites(s, st, 1, { walk: true, seen: true })[0] : undefined)
    const explain = 'A colonist sent out walks to new ground and founds a settlement there. Ground of another kind grows what this one cannot.'
    if (site !== undefined) {
      const d = dist(w, st.tile, site)
      return [{
        key: `canFound:${st.id}`, group: 'canFound', type: 5, title: `${st.name} can found a new settlement`,
        body: `Someone can be spared, and ${groundWords(s, site)} lies ${d} tiles ${compass(w, st.tile, site)}. Whoever you send stands on the map with it marked: hold it, and let go.`,
        explain, settlement: st.id, magnitude: 1, since: s.turn, opens: 'settlement',
        choices: sendChoices(s, st), step: { label: 'Choose who goes', choose: true },
      }]
    }
    // nothing fit seen yet: one goes out to look, and stops when they see some
    if (!canLookFrom(s, st.tile)) continue
    return [{
      key: `canFound:${st.id}`, group: 'canFound', type: 5, title: `${st.name} could found a new settlement`,
      body: `Someone can be spared, but no other ground with forest to build with has been seen within a walk of ${st.name}. Whoever you send looks by themselves, and stops when they see some.`,
      explain, settlement: st.id, magnitude: 1, since: s.turn, opens: 'settlement',
      choices: sendChoices(s, st, { order: { kind: 'explore', until: 'site' } }), step: { label: 'Choose who goes to look', choose: true },
    }]
  }
  return []
}

/** What a place to found is called on a card: ground with forest is good ground; ground beside a place the
 *  player marked is that; anything else is the best there is. */
export function groundWords(s: GameState, site: number): string {
  const near = (s.finds?.places ?? []).find(f => f.done?.choice === 'mark' && f.tile !== site && dist(s.world.width, f.tile, site) <= 1)
  if (near) return `the ground beside the ${near.kind === 'adit' ? 'old adit' : 'old field'} you marked`
  return siteReport(s, site).forest > 0 ? 'good ground' : 'the best ground in reach, which has no forest of its own,'
}

/** The best ground within a walk that the game would send somebody to: with forest in sight to build
 *  with. Undefined where none has been seen, when there may still be some to look for (decision 335). */
export function woodedSite(s: GameState, from: Pick<Settlement, 'tile'>): number | undefined {
  const site = bestSites(s, from, 1, { walk: true, seen: true })[0]
  return site !== undefined && (siteReport(s, site).forest > 0 || markedReach(s, site)) ? site : undefined
}

/** Whether bare ground will have to do: none with forest has been seen within a walk, and there is
 *  nowhere left near by to look for some, or whoever is looking has looked long enough. */
export function bareWillDo(s: GameState, from: Pick<Settlement, 'tile'> | Unit): boolean {
  if (woodedSite(s, from) !== undefined) return false
  if (!canLookFrom(s, from.tile)) return true
  const looking = 'since' in from ? from.since['looking'] : undefined
  return looking !== undefined && s.turn - looking >= C.guide.lookFor
}

/** Whether there is land nobody has seen within `r` tiles: somewhere a colonist could go and look. */
export function unseenLandNear(s: GameState, tile: number, r: number): boolean {
  const w = s.world.width, h = s.world.height
  const x0 = tile % w, z0 = Math.floor(tile / w)
  for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    const x = x0 + dx, z = z0 + dz
    if (x < 0 || z < 0 || x >= w || z >= h) continue
    const t = s.world.tiles[z * w + x]
    if (!t.explored && isLand(t) && t.terrain !== 'mountain') return true
  }
  return false
}

/** The way a ship told to explore nearby would sail next, or null where there is no unseen water near home
 *  it can get to: the one test for the order that sails it and for every card that offers it. The card
 *  counted water it could see and not reach, so "Explore nearby" was offered, taken, and offered again
 *  the turn after, having done nothing (decision 353). */
export function sweepWay(s: GameState, u: Unit): number[] | null {
  for (const to of nearbyFrontier(s, u).slice(0, C.orders.exploreNearTries)) {
    const path = to === u.tile ? null : findPath(s, u, u.tile, to, 120)
    if (path && path.length) return path
  }
  return null
}

/** Where a ship exploring nearby goes next (DECISIONS.md 200): known water within
 *  `C.orders.exploreNearRange` of a settlement of the player's (or of the ship, before there is
 *  one) from which it would see ground or water nobody has seen, the nearest first and, among the
 *  nearest, the one that would show most. The places to try, best first; empty when the water near
 *  home is all seen. */
export function nearbyFrontier(s: GameState, u: Pick<Unit, 'tile' | 'kind'>): number[] {
  const w = s.world.width, h = s.world.height
  const homes = s.settlements.filter(x => x.owner === 0).map(x => x.tile)
  const anchors = homes.length ? homes : [u.tile]
  const R = C.orders.exploreNearRange, r = sightOf(u.kind)
  const seen = new Set<number>()
  const found: { tile: number; score: number }[] = []
  for (const a of anchors) {
    const ax = a % w, az = Math.floor(a / w)
    for (let z = Math.max(0, az - R); z <= Math.min(h - 1, az + R); z++) for (let x = Math.max(0, ax - R); x <= Math.min(w - 1, ax + R); x++) {
      const i = z * w + x
      if (seen.has(i)) continue
      seen.add(i)
      const t = s.world.tiles[i]
      if (!t.explored || t.terrain !== 'water') continue
      let gain = 0
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        const xx = x + dx, zz = z + dz
        if (xx < 0 || zz < 0 || xx >= w || zz >= h) continue
        if (!s.world.tiles[zz * w + xx].explored) gain++
      }
      if (gain > 0) found.push({ tile: i, score: dist(w, u.tile, i) * 4 - gain })
    }
  }
  return found.sort((a, b) => a.score - b.score || a.tile - b.tile).map(f => f.tile)
}

/** The founding opportunity as a system: nothing to resolve, one card at most (DECISIONS.md 195). */
export const foundingSystem: System = {
  id: 'founding',
  enabled: c => c.flags.settlement,
  resolve: () => {},
  queueItems: s => foundingChances(s),
}

/** Which way one tile lies from another, in a word of the compass. */
export function compass(w: number, from: number, to: number): string {
  const dx = (to % w) - (from % w), dz = Math.floor(to / w) - Math.floor(from / w)
  const ns = dz < -Math.abs(dx) / 2 ? 'north' : dz > Math.abs(dx) / 2 ? 'south' : ''
  const ew = dx > Math.abs(dz) / 2 ? 'east' : dx < -Math.abs(dz) / 2 ? 'west' : ''
  return ns && ew ? `${ns}${ew}` : ns || ew || 'here'
}

/** The best coastal site a lander at `from` could make for: legal to found, land beside water the
 *  lander can reach, within `reach` tiles of sailing (three turns of it unless told otherwise),
 *  scored by the ring, with a good deal for a coast that can feed a settlement (food, timber and
 *  fresh water within reach, which is what the generator measured the splashdown against) and less
 *  for every turn of sailing. Nothing closer to a tile in `avoid` than its clearance. Null when
 *  there is no coast within reach. */
export function bestLanding(s: GameState, from: number, reach = C.lander.moves * C.lander.autopilot.reachTurns, avoid: { tile: number; clear: number }[] = []): { tile: number; water: number; score: number } | null {
  const w = s.world.width, h = s.world.height
  const tiles = s.world.tiles
  // sailing distance from the lander itself, over water
  const d = new Int32Array(w * h).fill(-1)
  const queue = [from]
  d[from] = 0
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q]
    if (d[c] >= reach) continue
    for (const n of neighbours8(w, h, c)) if ((tiles[n].terrain === 'water' || tiles[n].river === 2) && d[n] < 0) { d[n] = d[c] + 1; queue.push(n) }
  }
  let best: { tile: number; water: number; score: number } | null = null
  for (let i = 0; i < tiles.length; i++) {
    if (!isLand(tiles[i]) || !isCoastal(w, h, tiles, i)) continue
    if (foundingProblem(s, i) !== null) continue
    if (avoid.some(a => dist(w, a.tile, i) < a.clear)) continue
    // the water tile beside it that the lander can reach soonest
    let water = -1, wd = 1e9
    for (const n of neighbours8(w, h, i)) if (tiles[n].terrain === 'water' && d[n] >= 0 && d[n] < wd) { wd = d[n]; water = n }
    if (water < 0) continue
    const viable = landingViable(w, h, tiles, i) ? C.lander.autopilot.viableBonus : 0
    const score = siteScore(s, i) + viable - (wd / C.lander.moves) * C.lander.autopilot.sailPenaltyPerTurn
    if (!best || score > best.score) best = { tile: i, water, score }
  }
  return best
}

/** The nearest shore that would make a good first home, for the ring on the water (DECISIONS.md
 *  289): food, forest, and fresh water where there is a choice, within three moves of the lander. The
 *  fewest moves first, and among those the best ground. Read from the ground as it is: the ring gives
 *  away which way good ground lies, as it always gave away which way land lay. `not` leaves out the
 *  shores already beside the lander. Null where no good shore is in reach. */
export function homeShore(s: GameState, lander: Unit, not: number[] = []): { tile: number; water: number; turns: number } | null {
  const w = s.world.width, h = s.world.height, tiles = s.world.tiles
  const reach = C.lander.moves * C.lander.autopilot.reachTurns
  const d = new Int32Array(w * h).fill(-1)
  const queue = [lander.tile]
  d[lander.tile] = 0
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q]
    if (d[c] >= reach) continue
    for (const n of neighbours8(w, h, c)) if (tiles[n].terrain === 'water' && d[n] < 0) { d[n] = d[c] + 1; queue.push(n) }
  }
  let best: { tile: number; water: number; turns: number } | null = null, bestScore = -Infinity
  for (let i = 0; i < tiles.length; i++) {
    if (!isLand(tiles[i]) || tiles[i].terrain === 'mountain' || not.includes(i)) continue
    let water = -1, wd = 1e9
    for (const n of neighbours8(w, h, i)) if (tiles[n].terrain === 'water' && d[n] >= 0 && d[n] < wd) { wd = d[n]; water = n }
    if (water < 0 || foundingProblem(s, i) !== null || !goodHome(s, i, true)) continue
    const turns = Math.ceil(wd / C.lander.moves)
    const score = homeScore(s, i, true)
    if (!best || turns < best.turns || (turns === best.turns && score > bestScore)) { best = { tile: i, water, turns }; bestScore = score }
  }
  return best
}

/** Whether the lander can reach a shore that would make a good first home from where it is. */
export function homeInReach(s: GameState): boolean {
  const lander = playerLander(s)
  return !lander || homeShore(s, lander) !== null
}

/** Where the lander stands in the voyage, for the ring, the card and the next step (DECISIONS.md
 *  289): the shores beside it that it could found on, the best first home first; whether the best of
 *  them has no forest to build with; and where to hold next, a turn's sailing toward the nearest
 *  good home, while the lander has moves and no course and nothing good lies beside it. Null once
 *  there is no lander. */
export interface Landing { lander: Unit; shores: number[]; best: number | null; poor: boolean; hint: number | null; toward: number | null }

export function landing(s: GameState): Landing | null {
  const lander = playerLander(s)
  if (!lander) return null
  const w = s.world.width, h = s.world.height, tiles = s.world.tiles
  const shores = neighbours8(w, h, lander.tile)
    .filter(n => isLand(tiles[n]) && tiles[n].explored && foundingProblem(s, n) === null)
    .map(n => ({ n, v: homeScore(s, n) })).sort((a, b) => b.v - a.v).map(x => x.n)
  const best = shores[0] ?? null
  const poor = best !== null && siteReport(s, best).forest === 0
  let hint: number | null = null, toward: number | null = null
  if (best === null || poor) {
    const home = homeShore(s, lander, shores)
    toward = home?.tile ?? null
    // with no good home in reach and no shore here, the nearest land, as the ring always showed
    const d = home ? sailingDistance(w, h, tiles, i => i === home.tile) : best === null ? sailingDistance(w, h, tiles, i => isLand(tiles[i])) : null
    if (d && lander.moves > 0 && !lander.path.length && d[lander.tile] > 0) {
      let at = lander.tile
      for (let step = 0; step < lander.moves; step++) {
        let next = -1
        for (const n of neighbours8(w, h, at)) {
          if (tiles[n].terrain !== 'water' || d[n] < 0) continue
          if (d[n] < d[at] && (next < 0 || d[n] < d[next])) next = n
        }
        // the water beside the shore is as far as a hint goes: land is never a step
        if (next < 0) break
        at = next
      }
      hint = at === lander.tile ? null : at
    }
  }
  return { lander, shores, best, poor, hint, toward }
}

/** Where to show a first time player to hold (DECISIONS.md 203 and 289): a turn's sailing toward the
 *  nearest shore that would make a good first home, over water, stopping short of the shore. Null
 *  when a good shore lies beside the lander, or it has no moves, or nothing is in reach. */
export function sailHint(s: GameState): number | null {
  return landing(s)?.hint ?? null
}

export function playerLander(s: GameState): Unit | undefined {
  return s.units.find(u => u.owner === 0 && u.kind === 'lander')
}

/** What the machine would do this turn with the player's lander: found if it is beside the best
 *  site, otherwise sail toward it. Null when there is nothing to do, including after founding. */
export function openingAction(s: GameState): Action | null {
  const lander = playerLander(s)
  if (!lander) return null
  const w = s.world.width, h = s.world.height
  const site = bestLanding(s, lander.tile)
  if (!site) return null
  if (neighbours8(w, h, lander.tile).includes(site.tile)) return { t: 'found', unit: lander.id, tile: site.tile }
  if (lander.moves <= 0) return null
  if (lander.tile === site.water) {
    // beside the water but the site is across a corner the lander cannot see from here
    const other = neighbours8(w, h, lander.tile).find(n => isLand(s.world.tiles[n]) && foundingProblem(s, n) === null)
    return other !== undefined ? { t: 'found', unit: lander.id, tile: other } : null
  }
  const path = findPath(s, lander, lander.tile, site.water)
  if (!path || !path.length) return null
  return { t: 'moveUnit', unit: lander.id, path }
}

/** How many turns of sailing the player's lander is from the nearest coast it could found on, by
 *  the generator's measure: for the opening's telemetry and for the tests. */
export function turnsToCoast(s: GameState): number {
  const lander = playerLander(s)
  if (!lander) return 0
  const w = s.world.width, h = s.world.height
  const d = sailingDistance(w, h, s.world.tiles, i => isLand(s.world.tiles[i]) && isCoastal(w, h, s.world.tiles, i) && foundingProblem(s, i) === null)
  // a sailing distance of one is the water beside the coast, where the lander can already found
  return d[lander.tile] < 0 ? Infinity : Math.ceil((d[lander.tile] - 1) / C.lander.moves)
}
