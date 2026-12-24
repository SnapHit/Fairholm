// What the first forty turns are like for somebody new, measured over a hundred worlds on the terms a
// first game gets (small map, generous charter). The gates of docs/builds/first-forty-turns.md are
// read off this table, so run it before and after anything that touches the opening.
//
// Three players, none of whom knows anything:
//   - the one who takes every card's first suggestion, and holds the best marked ground to found on
//   - the one who only ever presses the orange button, through the function the interface reads
//     (`nextStep` in src/sim/guide.ts), and makes the hold it shows where it only shows one
//   - the one who does nothing but end turns
//
// Run with:  npx vite-node scripts/first-forty.ts
//            WORLDS=20 TURNS=40 SEED=new npx vite-node scripts/first-forty.ts
//
// tests/guide.test.ts pins the phase 1 gates over fewer worlds, from `measure` below.

import { createGame, applyAction, fixAll, type Action } from '../src/sim/actions'
import { deriveQueue, bulkFix } from '../src/sim/queue'
import { SYSTEMS } from '../src/sim/systems'
import { bestSites, siteReport } from '../src/sim/autopilot'
import { goalOf, nextStep, takeStep } from '../src/sim/guide'
import { diplomacyOf } from '../src/sim/ledger'
import type { GameState, QueueItem } from '../src/sim/state'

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
const queue = (s: GameState) => deriveQueue(s, SYSTEMS)
/** Everything a press could change, to tell a press that changed nothing. */
const snapshot = (s: GameState) => JSON.stringify([s.settlements, s.units, s.charters, s.company, s.diplomacy, s.opportunitiesShown, s.goals, s.ship, s.finds, s.world.tiles.reduce((n, t) => n + (t.explored ? 1 : 0), 0)])
/** A card's kind, for counting what is new: each goal's card is a kind of its own, since they are
 *  different things to learn, and the ship's card that asks who to wake or what to send is the same
 *  thing as the goal that first asked it. */
const kindOf = (g: { group: string; items: QueueItem[] }) => g.group === 'goal' ? g.items[0].key : g.group === 'wake' ? 'goal:newcomer' : g.group === 'hold' ? 'goal:cargo' : g.group
/** The old places somebody of the player's has reached (src/sim/finds.ts). */
const reached = (s: GameState) => (s.finds?.places ?? []).filter(f => f.opened !== undefined).length

/** Sail where the game's own ring says until the orange button says Found here, and found there.
 *  Says whether that ground had no forest to build with, or null if forty turns were not enough. */
function followTheRing(s: GameState): boolean | null {
  for (let k = 0; k < 60; k++) {
    if (mine(s).length) return siteReport(s, mine(s)[0].tile).forest === 0
    const step = nextStep(s, queue(s))
    if (!step.button) { applyAction(s, { t: 'endTurn' }); continue }
    let ok = true
    takeStep(s, queue(s), a => { ok = tried(s, a as Action) })
    if (!ok) applyAction(s, { t: 'endTurn' })
  }
  return null
}

/** One tap: the group tap of the highest group that has one, or the first fix of the highest card. */
function tap(s: GameState): QueueItem | null {
  const q = queue(s)
  for (const g of [...q.shown, ...q.folded]) {
    const bulk = bulkFix(g)
    if (bulk && fixAll(s, bulk.keys).length) return g.items[0]
    for (const it of g.items) if (it.choices[0] && tried(s, it.choices[0].action as Action)) return it
  }
  return null
}

/** The actions that are the player deciding something, for the count of decisions in turns 2 to 9. */
const DECISIONS = new Set(['wake', 'consign', 'setBuildOrder', 'assignWorker', 'equip', 'buyPassage', 'found', 'setUnitOrder'])
/** Gold enough to buy something with: held this long unspent, it is a purse nobody told the player to open. */
const HOARD = 100

export interface Row {
  poor: boolean; crops: number; start: number; crossed: boolean; kindsBy5: number; quiet: number; longest: number; lastGoal: number; goalsLeft: boolean
  first: Record<'building' | 'person' | 'consignment' | 'priceFall' | 'second' | 'meeting' | 'payment' | 'find', number>
  /** What the player decided between turn 2 and turn 9: a choice among several taken (a building,
   *  who to wake), a cargo sent, or somebody put to other work or sent out. */
  decided: number
  /** The most gold held at once, and the most turns running with fifty or more held and unspent. */
  hoard: number
  /** The turn the boat was first sent exploring, and how many turns after it the first old place was
   *  reached by anybody: the gate of phase 3. */
  explored: number; sought: number
}

function cardsPlayer(seed: string, turns: number): Row | null {
  const s = createGame(seed, { size: 'small', difficulty: 'generous' }, 7)
  const poor = followTheRing(s)
  if (poor === null) return null
  const home = mine(s)[0]
  const start = home.colonists.length
  const crops = home.colonists.filter(c => c.job.kind === 'tile' && c.job.good !== 'food' && c.job.good !== 'timber').length
  const never = turns + 1
  const row: Row = { poor, crops, start, crossed: false, kindsBy5: 0, quiet: 0, longest: 0, lastGoal: 0, goalsLeft: false, first: { building: never, person: never, consignment: never, priceFall: never, second: never, meeting: never, payment: never, find: never }, explored: never, sought: never, decided: 0, hoard: 0 }
  const first = (k: keyof Row['first'], t: number) => { if (row.first[k] === never) row.first[k] = t }
  const kinds = new Set<string>(), goals = new Set([goalOf(s).id]), seen = new Set(s.dispatch)
  const bought: Record<string, number> = {}
  let before = { people: people(s), standing: standing(s), settlements: mine(s).length, finds: reached(s) }, last = 0, held = 0
  for (let t = 0; t <= turns; t++) {
    const q = queue(s)
    for (const g of [...q.shown, ...q.folded]) kinds.add(kindOf(g))
    if (t === 5) { row.kindsBy5 = kinds.size; if (env?.KINDS) console.log(seed, [...kinds].join(' ')) }
    let fresh = diplomacyOf(s).meeting !== null
    if (fresh) first('meeting', t)
    for (let k = 0; k < 8; k++) {
      const took = tap(s)
      if (!took) break
      const a = took.choices[0]?.action as Action | undefined
      if (t >= 2 && t <= 9 && a && DECISIONS.has(a.t)) row.decided++
      if (a?.t === 'buy') bought[a.good] = t
      if (a?.t === 'consign' && bought[a.good] !== undefined && t - bought[a.good] <= 5) row.crossed = true
      for (const g of [...queue(s).shown]) kinds.add(kindOf(g))
    }
    for (const u of s.units.filter(x => x.owner === 0 && x.kind === 'colonist' && !x.order)) {
      const site = bestSites(s, { tile: u.tile }, 1, { walk: true, seen: true })[0]
      if (site !== undefined && site !== u.tile) tried(s, { t: 'moveUnit', unit: u.id, path: [site] })
    }
    if (row.explored === never && s.units.some(u => u.owner === 0 && u.order?.kind === 'explore')) row.explored = t
    applyAction(s, { t: 'endTurn' })
    for (const d of s.dispatch) if (!seen.has(d)) {
      seen.add(d)
      if (/ consigned | sent \d+ \w+ up to the ship/.test(d.text) || d.text.startsWith('Your first cargo')) first('consignment', t)
      if (/falling to/.test(d.text)) first('priceFall', t)
      if (/^(The ship paid|Payment landed)/.test(d.text)) first('payment', t)
    }
    const goal = goalOf(s).id
    if (!goals.has(goal)) { goals.add(goal); row.lastGoal = t + 1 }
    const now = { people: people(s), standing: standing(s), settlements: mine(s).length, finds: reached(s) }
    if (now.people > before.people) { fresh = true; first('person', t) }
    if (built(before.standing, now.standing)) { fresh = true; first('building', t) }
    if (now.settlements > before.settlements) { fresh = true; first('second', t) }
    if (now.finds > before.finds) { fresh = true; first('find', t); if (row.sought === never && row.explored !== never) row.sought = t - row.explored + 1 }
    before = now
    held = s.charters[0].gold >= HOARD ? held + 1 : 0
    row.hoard = Math.max(row.hoard, held)
    if (fresh) { row.longest = Math.max(row.longest, t - last - 1); last = t } else row.quiet++
  }
  row.goalsLeft = goalOf(s).id !== 'charter'
  return row
}

export interface Orange { built: boolean; firstBuilding: number; second: boolean; stuck: number; presses: number
  /** Whether the second settlement was led to ground with no forest to build with. */
  bare: boolean }

/** Only ever the orange button: the next step while there is one, as often as it changes anything,
 *  and End turn when the orange button is End turn. */
function orangePlayer(seed: string, turns: number): Orange | null {
  const s = createGame(seed, { size: 'small', difficulty: 'generous' }, 7)
  if (followTheRing(s) === null) return null
  const was = standing(s)
  const out: Orange = { built: false, firstBuilding: turns + 1, second: false, stuck: 0, presses: 0, bare: false }
  for (let t = 0; t <= turns; t++) {
    for (let k = 0; k < 8; k++) {
      const mark = snapshot(s)
      // past the opening the button is the goal's own step for a few turns, and one of those opens a
      // neighbour's sheet and does nothing by itself: seen, and the turn ended (decision 357)
      const step = nextStep(s, queue(s))
      if (step.button?.does.kind === 'card' && !step.card?.choices.length) break
      const label = takeStep(s, queue(s), a => { tried(s, a as Action) })
      if (label === null) break
      out.presses++
      const now = snapshot(s)
      // a press that changed nothing: the button led nowhere
      if (now === mark) { out.stuck++; break }
    }
    applyAction(s, { t: 'endTurn' })
    if (!out.built && built(was, standing(s))) { out.built = true; out.firstBuilding = t }
    if (mine(s).length > 1 && !out.second) { out.second = true; out.bare = siteReport(s, mine(s)[1].tile).forest === 0 }
  }
  return out
}

/** Nothing but the end of the turn, with a meeting answered by its first answer because it must be. */
function endsTurns(seed: string, turns: number): boolean {
  const s = createGame(seed, { size: 'small', difficulty: 'generous' }, 7)
  followTheRing(s)
  const was = standing(s)
  for (let t = 0; t < turns; t++) {
    while (diplomacyOf(s).meeting !== null) applyAction(s, { t: 'answerMeeting', choice: 0 })
    applyAction(s, { t: 'endTurn' })
  }
  return built(was, standing(s))
}

export interface Measured { rows: Row[]; orange: Orange[]; idleBuilt: boolean[] }

export function measure(worlds: number, turns: number, seed: string): Measured {
  const names = Array.from({ length: worlds }, (_, i) => `${seed}-${i}`)
  return {
    rows: names.map(n => cardsPlayer(n, turns)).filter((r): r is Row => r !== null),
    orange: names.map(n => orangePlayer(n, turns)).filter((r): r is Orange => r !== null),
    idleBuilt: names.map(n => endsTurns(n, turns)),
  }
}

export function table(m: Measured, worlds: number, turns: number): [string, string][] {
  const { rows, orange, idleBuilt } = m
  const count = (f: (r: Row) => boolean) => `${rows.filter(f).length} of ${rows.length}`
  const oc = (f: (r: Orange) => boolean) => `${orange.filter(f).length} of ${orange.length}`
  return [
    ['worlds measured', `${rows.length} of ${worlds}`],
    ['the ring leads to ground with no forest', count(r => r.poor)],
    ['half or more start on a cash crop', count(r => r.crops * 2 >= r.start)],
    ['cards buy a good, then sell it within five turns', count(r => r.crossed)],
    ['kinds of card met by turn 5', spread(rows.map(r => r.kindsBy5))],
    [`turns of the first ${turns + 1} with nothing new`, spread(rows.map(r => r.quiet))],
    ['longest wait for something new', spread(rows.map(r => r.longest))],
    ['turn of the last new goal', spread(rows.map(r => r.lastGoal))],
    [`goals still to come at turn ${turns}`, count(r => r.goalsLeft)],
    ['first building', spread(rows.map(r => r.first.building))],
    ['first new person', spread(rows.map(r => r.first.person))],
    ['first consignment', spread(rows.map(r => r.first.consignment))],
    ['first cargo sent by turn 8', count(r => r.first.consignment <= 8)],
    ['first payment landed by turn 10', count(r => r.first.payment <= 10)],
    ['worlds that have sold something by turns 8, 15 and 25', [8, 15, 25].map(t => rows.filter(r => r.first.consignment <= t).length).join(', ') + ` of ${rows.length}`],
    ['decisions taken in turns 2 to 9', spread(rows.map(r => r.decided))],
    ['worlds with two or more decisions in turns 2 to 9', count(r => r.decided >= 2)],
    [`longest run of turns holding ${HOARD} gold or more`, spread(rows.map(r => r.hoard))],
    ['first price fall', spread(rows.map(r => r.first.priceFall))],
    ['second settlement', spread(rows.map(r => r.first.second))],
    ['first meeting', spread(rows.map(r => r.first.meeting))],
    ['first old place reached', spread(rows.map(r => r.first.find))],
    ['something found within 6 turns of the boat going exploring', count(r => r.sought <= 6)],
    ['turns from the boat going exploring to the first find', spread(rows.map(r => r.sought))],
    [`only the orange button: nothing built after ${turns}`, oc(r => !r.built)],
    ['only the orange button: first building', spread(orange.map(r => r.firstBuilding))],
    [`only the orange button: a second settlement by ${turns}`, oc(r => r.second)],
    ['only the orange button: that settlement has no forest', oc(r => r.bare)],
    ['only the orange button: presses that changed nothing', String(orange.reduce((n, r) => n + r.stuck, 0)) + ` of ${orange.reduce((n, r) => n + r.presses, 0)}`],
    [`only ends turns: nothing built after ${turns}`, `${idleBuilt.filter(x => !x).length} of ${idleBuilt.length}`],
  ]
}

// run as a script, it prints the table; imported by the test, it does nothing
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env
if (env && !env.VITEST && !env.FIRST_FORTY_QUIET) {
  const WORLDS = Number(env.WORLDS ?? 100)
  const TURNS = Number(env.TURNS ?? 40)
  const SEED = env.SEED ?? 'new'
  console.log(`Turns count from founding. Middle world, with the tenth and ninetieth of a hundred in brackets.`)
  console.log(`New means a new person, building, settlement, meeting or find. ${TURNS + 1} means never.\n`)
  for (const [k, v] of table(measure(WORLDS, TURNS, SEED), WORLDS, TURNS)) console.log(k.padEnd(56) + v)
}
