// What an action or a turn brought that is worth seeing, and when each part of it plays. Nothing
// here draws or touches the page: these are plain functions of the game's state, read before and
// after, as src/ui/sound-moments.ts reads it for the sounds, so the simulation knows nothing of
// pictures and tests/moments.test.ts can check them headless. The dispatch's words are never read:
// they change. MOMENT-1 and MOMENT-8 in DECISIONS.md.

import { C } from '../sim/constants'
import type { Action } from '../sim/actions'
import type { BuildingLine, GameState, Payment } from '../sim/state'
import { firstName } from '../sim/people'
import type { SoundName } from './sound-voices'

const M = C.feel.moments

/** What is noted before an action or a turn, to tell afterwards what it brought. */
export interface Mark {
  turn: number
  gold: number
  /** The player's settlements: where each is, what stands in it, and who lives there. */
  places: Map<number, { tile: number; tiers: Partial<Record<BuildingLine, number>>; people: Set<number> }>
  /** Everybody of the player's, wherever they are: settled, walking, aboard, or asleep in the ship. */
  known: Set<number>
  /** Who has been woken in the ship and is on the way down. */
  coming: Set<number>
  /** Whether the ship was overhead. */
  shipUp: boolean
  /** The payments on their way, by identity: the list turns over. */
  owed: Set<Payment>
}

export function markState(s: GameState): Mark {
  const places: Mark['places'] = new Map()
  const known = new Set<number>()
  for (const st of s.settlements) {
    if (st.owner !== 0) continue
    places.set(st.id, { tile: st.tile, tiers: { ...st.buildings }, people: new Set(st.colonists.map(c => c.id)) })
    for (const c of st.colonists) known.add(c.id)
  }
  for (const u of s.units) {
    if (u.owner !== 0) continue
    if (u.colonist) known.add(u.colonist.id)
    for (const c of u.aboard) known.add(c.id)
  }
  const ship = s.ship
  for (const c of ship?.asleep ?? []) known.add(c.id)
  const coming = new Set((ship?.coming ?? []).map(c => c.id))
  return {
    turn: s.turn, gold: s.charters[0]?.gold ?? 0, places, known, coming,
    shipUp: !!ship && ship.left === undefined, owed: new Set(s.company.payments),
  }
}

/** One thing that happened. `tile` is the settlement it happened at. */
export type Brought =
  /** A building finished, or was raised a tier. */
  | { kind: 'built'; settlement: number; tile: number }
  /** Cargo was sent: up to the ship while it is overhead, or to a freight lander after. */
  | { kind: 'cargo'; settlement: number; tile: number; up: boolean }
  /** So many came ashore, by their first names: down from the ship, or by a passage. Not a child
   *  of the place. */
  | { kind: 'arrive'; settlement: number; tile: number; people: number; names: string[] }
  /** The purse changed. `tile` is the place the coins come from, where they come from one. */
  | { kind: 'purse'; from: number; to: number; tile: number | null }
  /** The ship left. */
  | { kind: 'light' }

/** Where the player's cargo goes from when nothing says: the Landing, or their first settlement. */
function home(s: GameState): { id: number; tile: number } | null {
  const own = s.settlements.filter(st => st.owner === 0)
  const st = own.find(x => x.tile === s.charters[0].landing) ?? own[0]
  return st ? { id: st.id, tile: st.tile } : null
}

/** Everything an action (`a`), or a turn's end (null), brought that has a picture, in the order it
 *  is played: what was built, who came, what was sent, the money, and the ship's leaving, which is
 *  played alone. Worked out by comparing, never from the dispatch's words. */
export function brought(mark: Mark, s: GameState, a: Action | null): Brought[] {
  const out: Brought[] = []
  const turn = a === null
  for (const st of s.settlements) {
    if (st.owner !== 0) continue
    const was = mark.places.get(st.id)
    // a place that was not the player's before has its own arrival, the beaching or the fall
    if (!was) continue
    if ((Object.keys(st.buildings) as BuildingLine[]).some(line => st.buildings[line] > (was.tiers[line] ?? 0))) out.push({ kind: 'built', settlement: st.id, tile: st.tile })
  }
  for (const st of s.settlements) {
    if (st.owner !== 0 || !mark.places.has(st.id)) continue
    let people = 0
    const names: string[] = []
    for (const c of st.colonists) {
      if (mark.places.get(st.id)!.people.has(c.id)) continue
      const down = mark.coming.has(c.id)
      // somebody nobody knew of, who is not a child of the place come of age: a passage. By an
      // action, only the one that pays for it: whoever joins from a camp or a neighbour walked in
      const passage = !mark.known.has(c.id) && !(c.standing === 'free' && !c.trade) && (turn ? c.arrived === s.turn : a.t === 'buyPassage')
      if (down || passage) { people++; if (c.name) names.push(firstName(c)) }
    }
    if (people) out.push({ kind: 'arrive', settlement: st.id, tile: st.tile, people, names })
  }
  const sent = s.company.payments.filter(p => !mark.owed.has(p))
  const from = a && a.t === 'consign' ? s.settlements[a.settlement] : null
  const at = from ? { id: from.id, tile: from.tile } : home(s)
  if (sent.length && at) out.push({ kind: 'cargo', settlement: at.id, tile: at.tile, up: sent.some(p => p.hold) })
  const gold = s.charters[0]?.gold ?? 0
  if (Math.abs(Math.round(gold) - Math.round(mark.gold)) >= M.purse.from) out.push({ kind: 'purse', from: mark.gold, to: gold, tile: turn && gold > mark.gold ? home(s)?.tile ?? null : null })
  if (mark.shipUp && s.ship?.left !== undefined) out.push({ kind: 'light' })
  return out
}

/** How long a moment is, played alone. `coins` is whether coins go to the purse before it counts. */
export function lengthOf(b: Brought, coins = false): number {
  switch (b.kind) {
    case 'built': return M.built.ms
    case 'cargo': return b.up ? M.cargoUp.ms : M.freight.ms
    case 'arrive': return M.walk.ms + (Math.min(b.people, M.walk.most) - 1) * M.walk.behindMs
    case 'purse': return b.to < b.from ? M.purse.downMs : (coins ? M.purse.coinMs : 0) + M.purse.upMs
    case 'light': return M.light.ms
  }
}

/** How soon after a moment begins the next may. */
function leadOf(b: Brought): number {
  switch (b.kind) {
    case 'built': return M.built.nextMs
    case 'cargo': return b.up ? M.cargoUp.nextMs : M.freight.nextMs
    case 'arrive': return M.walk.nextMs
    default: return 0
  }
}

export interface Timed { what: Brought; atMs: number; ms: number; coins: boolean }

/** When each plays. `shown` says whether a thing's place can be seen: one that cannot is left out,
 *  and is the plain change of picture it always was; the purse is at the top wherever the player
 *  is looking, and counts all the same, without coins when their place cannot be seen.
 *
 *  Each begins a little after the one before, and all are over within `withinMs`: a turn that
 *  brought more is played closer together, down to `pressTo` of its length, and past that the last
 *  to begin is left out. The ship's leaving is played alone, with the purse, and is the one moment
 *  let run longer: it happens once in a game.
 *
 *  `hurried` is a turn that ended itself in a run that is going on: only the purse counts, quickly,
 *  and the ship's light crosses. Turns come every 0.8 seconds then, and a picture each would be a
 *  film nobody asked to watch. */
export function programme(list: Brought[], shown: (b: Brought) => boolean, hurried = false): Timed[] {
  const purse = list.find(b => b.kind === 'purse')
  const light = list.find(b => b.kind === 'light')
  let rest = hurried || light ? [] : list.filter(b => b.kind !== 'purse' && b.kind !== 'light' && shown(b))
  for (;;) {
    const out: Timed[] = []
    let at = 0
    if (light && shown(light)) out.push({ what: light, atMs: 0, ms: M.light.ms, coins: false })
    for (const b of rest) { out.push({ what: b, atMs: at, ms: lengthOf(b), coins: false }); at += leadOf(b) }
    if (purse) {
      const coins = !hurried && !light && purse.to > purse.from && purse.to - purse.from >= M.purse.coinsFrom && purse.tile !== null && shown(purse)
      const up = purse.to > purse.from
      out.push({ what: purse, atMs: at, ms: hurried ? Math.min(M.purse.runMs, lengthOf(purse)) : lengthOf(purse, coins), coins: up && coins })
    }
    // the ship's light is let run its own length: it happens once
    const end = out.reduce((n, t) => t.what.kind === 'light' ? n : Math.max(n, t.atMs + t.ms), 0)
    if (end <= M.withinMs) return out
    const press = Math.max(M.pressTo, M.withinMs / end)
    if (end * press <= M.withinMs + 1 || !rest.length) {
      return out.map(t => t.what.kind === 'light' ? t : ({ ...t, atMs: Math.round(t.atMs * press), ms: Math.round(t.ms * press) }))
    }
    rest = rest.slice(0, -1)
  }
}

/** The sounds the pictures carry, so the turn's phrase leaves them out and nothing is heard twice
 *  (the header of src/ui/sound.ts): the hammer with a building going up, boots with somebody
 *  walking up, and the purse with the count. Only for what is really played. */
export function carried(plan: Timed[]): Set<SoundName> {
  const out = new Set<SoundName>()
  for (const t of plan) {
    if (t.what.kind === 'built') out.add('finished')
    else if (t.what.kind === 'arrive') out.add('arrive')
    else if (t.what.kind === 'purse' && t.what.to - t.what.from >= C.feel.sound.coinsFrom) out.add('coins')
  }
  return out
}
