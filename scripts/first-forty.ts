// What the first forty turns are like for somebody new, measured over a hundred worlds on the terms a
// first game gets (small map, generous charter). The gates of docs/builds/first-forty-turns.md are
// read off this table, so run it before and after anything that touches the opening.
//
// Three players, none of whom knows anything:
//   - the one who takes every card's first suggestion, and holds the best marked ground to found on
//   - the one who only ever presses the orange button
//   - the one who does nothing but end turns
//
// Run with:  npx vite-node scripts/first-forty.ts
//            WORLDS=20 TURNS=40 SEED=new npx vite-node scripts/first-forty.ts

import { createGame, applyAction, fixAll, type Action } from '../src/sim/actions'
import { deriveQueue, bulkFix } from '../src/sim/queue'
import { SYSTEMS } from '../src/sim/systems'
import { bestSites, playerLander, sailHint, siteReport, siteScore } from '../src/sim/autopilot'
import { foundingProblem } from '../src/sim/settlement'
import { findPath } from '../src/sim/units'
import { neighbours8, isLand } from '../src/sim/worldgen'
import { diplomacyOf } from '../src/sim/ledger'
import type { GameState, QueueItem } from '../src/sim/state'

const WORLDS = Number(process.env.WORLDS ?? 100)
const TURNS = Number(process.env.TURNS ?? 40)
const SEED = process.env.SEED ?? 'new'

const mine = (s: GameState) => s.settlements.filter(x => x.owner === 0)
/** Everyone of the player's, wherever they are: somebody walking out to found is not somebody new. */
const people = (s: GameState) => mine(s).reduce((n, st) => n + st.colonists.length, 0)
  + s.units.filter(u => u.owner === 0).reduce((n, u) => n + (u.colonist ? 1 : 0) + u.aboard.length, 0)
/** Buildings by settlement: what a new settlement opens with is not something built. */
const standing = (s: GameState) => new Map(mine(s).map(st => [st.id, Object.values(st.buildings).reduce((n, tier) => n + tier, 0)]))
const built = (was: Map<number, number>, now: Map<number, number>) => [...now].some(([id, n]) => was.has(id) && n > was.get(id)!)
const tried = (s: GameState, a: Action): boolean => { try { applyAction(s, a); return true } catch { return false } }
const at = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))]
const spread = (xs: number[]) => `${at(xs, 0.5)} (${at(xs, 0.1)} to ${at(xs, 0.9)})`

/** Sail where the game's own ring says until a shore to found on lies beside the lander, and found on
 *  the one it flags. Says whether that ground had no forest to build with. */
function followTheRing(s: GameState): boolean | null {
  const w = s.world.width, h = s.world.height
  for (let k = 0; k < 40; k++) {
    const l = playerLander(s)!
    const legal = neighbours8(w, h, l.tile)
      .filter(n => isLand(s.world.tiles[n]) && s.world.tiles[n].explored && foundingProblem(s, n) === null)
      .sort((a, b) => siteScore(s, b) - siteScore(s, a))
    if (legal.length) {
      const poor = siteReport(s, legal[0]).poor
      return tried(s, { t: 'found', unit: l.id, tile: legal[0] }) ? poor : null
    }
    const to = l.moves > 0 ? sailHint(s) : null
    const path = to === null ? null : findPath(s, l, l.tile, to)
    if (path?.length) applyAction(s, { t: 'moveUnit', unit: l.id, path })
    else applyAction(s, { t: 'endTurn' })
  }
  return null
}

/** One tap: the group tap of the highest group that has one, or the first fix of the highest card. */
function tap(s: GameState): QueueItem | null {
  const q = deriveQueue(s, SYSTEMS)
  for (const g of [...q.shown, ...q.folded]) {
    const bulk = bulkFix(g)
    if (bulk && fixAll(s, bulk.keys).length) return g.items[0]
    for (const it of g.items) if (it.choices[0] && tried(s, it.choices[0].action as Action)) return it
  }
  return null
}

interface Row {
  poor: boolean; crops: number; start: number; crossed: boolean; kindsBy5: number; quiet: number; longest: number; lastGoal: number
  first: Record<'building' | 'person' | 'consignment' | 'priceFall' | 'second' | 'meeting', number>
}

function cardsPlayer(seed: string): Row | null {
  const s = createGame(seed, { size: 'small', difficulty: 'generous' }, 7)
  const poor = followTheRing(s)
  if (poor === null) return null
  const home = mine(s)[0]
  const start = home.colonists.length
  const crops = home.colonists.filter(c => c.job.kind === 'tile' && c.job.good !== 'food' && c.job.good !== 'timber').length
  const never = TURNS + 1
  const row: Row = { poor, crops, start, crossed: false, kindsBy5: 0, quiet: 0, longest: 0, lastGoal: 0, first: { building: never, person: never, consignment: never, priceFall: never, second: never, meeting: never } }
  const first = (k: keyof Row['first'], t: number) => { if (row.first[k] === never) row.first[k] = t }
  const kinds = new Set<string>(), goals = new Set([s.intent]), seen = new Set(s.dispatch)
  const bought: Record<string, number> = {}
  let before = { people: people(s), standing: standing(s), settlements: mine(s).length }, last = 0
  for (let t = 0; t <= TURNS; t++) {
    const q = deriveQueue(s, SYSTEMS)
    for (const g of [...q.shown, ...q.folded]) kinds.add(g.group)
    if (t === 5) row.kindsBy5 = kinds.size
    let fresh = diplomacyOf(s).meeting !== null
    if (fresh) first('meeting', t)
    for (let k = 0; k < 8; k++) {
      const took = tap(s)
      if (!took) break
      const label = took.choices[0]?.label ?? ''
      const buy = /^Buy \d+ (\w+)/.exec(label), sell = /^Consign \d+ (\w+)/.exec(label)
      if (buy) bought[buy[1]] = t
      if (sell && bought[sell[1]] !== undefined && t - bought[sell[1]] <= 5) row.crossed = true
    }
    for (const u of s.units.filter(x => x.owner === 0 && x.kind === 'colonist' && !x.order)) {
      const site = bestSites(s, { tile: u.tile }, 1, { walk: true, seen: true })[0]
      if (site !== undefined && site !== u.tile) tried(s, { t: 'moveUnit', unit: u.id, path: [site] })
    }
    applyAction(s, { t: 'endTurn' })
    for (const d of s.dispatch) if (!seen.has(d)) {
      seen.add(d)
      if (/ consigned /.test(d.text)) first('consignment', t)
      if (/falling to/.test(d.text)) first('priceFall', t)
    }
    if (!goals.has(s.intent)) { goals.add(s.intent); row.lastGoal = t + 1 }
    const now = { people: people(s), standing: standing(s), settlements: mine(s).length }
    if (now.people > before.people) { fresh = true; first('person', t) }
    if (built(before.standing, now.standing)) { fresh = true; first('building', t) }
    if (now.settlements > before.settlements) { fresh = true; first('second', t) }
    before = now
    if (fresh) { row.longest = Math.max(row.longest, t - last - 1); last = t } else row.quiet++
  }
  return row
}

/** Nothing but the end of the turn, with a meeting answered by its first answer because it must be. */
function endsTurns(seed: string): boolean {
  const s = createGame(seed, { size: 'small', difficulty: 'generous' }, 7)
  followTheRing(s)
  const was = standing(s)
  for (let t = 0; t < TURNS; t++) {
    while (diplomacyOf(s).meeting !== null) applyAction(s, { t: 'answerMeeting', choice: 0 })
    applyAction(s, { t: 'endTurn' })
  }
  return built(was, standing(s))
}

const rows = Array.from({ length: WORLDS }, (_, i) => cardsPlayer(`${SEED}-${i}`)).filter((r): r is Row => r !== null)
const idle = Array.from({ length: WORLDS }, (_, i) => endsTurns(`${SEED}-${i}`))
const count = (f: (r: Row) => boolean) => `${rows.filter(f).length} of ${rows.length}`
const table: [string, string][] = [
  ['worlds measured', `${rows.length} of ${WORLDS}`],
  ['the ring leads to ground with no forest', count(r => r.poor)],
  ['half or more start on a cash crop', count(r => r.crops * 2 >= r.start)],
  ['cards buy a good, then sell it within five turns', count(r => r.crossed)],
  ['kinds of card met by turn 5', spread(rows.map(r => r.kindsBy5))],
  [`turns of the first ${TURNS + 1} with nothing new`, spread(rows.map(r => r.quiet))],
  ['longest wait for something new', spread(rows.map(r => r.longest))],
  ['turn of the last new goal', spread(rows.map(r => r.lastGoal))],
  ['first building', spread(rows.map(r => r.first.building))],
  ['first new person', spread(rows.map(r => r.first.person))],
  ['first consignment', spread(rows.map(r => r.first.consignment))],
  ['first price fall', spread(rows.map(r => r.first.priceFall))],
  ['second settlement', spread(rows.map(r => r.first.second))],
  ['first meeting', spread(rows.map(r => r.first.meeting))],
  [`only ends turns: nothing built after ${TURNS}`, `${idle.filter(x => !x).length} of ${idle.length}`],
]
console.log(`Turns count from founding. Middle world, with the tenth and ninetieth of a hundred in brackets.`)
console.log(`New means a new person, building, settlement or meeting. ${TURNS + 1} means never.\n`)
for (const [k, v] of table) console.log(k.padEnd(52) + v)
