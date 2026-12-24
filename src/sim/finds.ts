// The old places. docs/builds/first-forty-turns.md section 7, setting brief section 10 ("The place is
// old"), decisions 323 to 333.
//
// People lived here before anyone in this game arrived, and left things: where they first came
// ashore, a freight lander nobody unloaded, a core works barred from outside, a field of Bloom gone
// to seed, an adit, a surveyor's cairn. And one thing that is a day old: the camp of somebody who has
// walked out on another charter. Each is a place on the map, seen before it is reached. Somebody
// walks to it, or the boat comes alongside, and it opens: a painting, a few sentences, and a choice
// with every effect said before it is taken.
//
// - **Laid once, by a stream of their own** (`layFinds`), seeded from the seed and the tile the first
//   settlement was founded on, the moment it is. Neither of the game's two streams moves and no tile
//   changes, so every world is the world it was. Only on ground nobody has seen, so a game saved
//   before them gains them in the country it has still to explore
// - **Seen is the fog's to say.** A find shows on the map once its tile has been explored
// - **Opened by standing beside it** (`noteFinds`, after every action, as contact is noted). One a
//   turn, and never on the turn a first meeting opens: the meeting has to be answered, a find waits
// - **One card at most**, an opportunity, so it is said twice and then lapses; left for now, it is
//   quiet until the player comes back to it. Either way an explorer held beside it goes on
// - **Explorers look for them** (`exploreHeld`, which the Explore order asks first): one in sight is
//   walked or sailed to, and the explorer stops beside it
// - **The words are here**, as a first meeting's are in meetings.ts. Read together, in whatever
//   order they are found, they are the half of the first ship's story the Crew do not tell: what it
//   looked like from inside, the year the freight came down and nobody went to meet it. Nothing the
//   Crew say in meetings.ts is contradicted
//
// This departs from the 1994 game, whose equivalent was a random event for stepping on a square.
// Here the place is known before it is entered, the choice is the player's, and its effect is told.
//
// Nothing here writes to the state except through `applyAction`: `noteFinds` and `answerFind` are
// called from it, the system's `resolve` and `exploreHeld` from the turn, `restoreFinds` from a load.

import { C } from './constants'
import type { GameState, TurnContext, Find, FindKind, Finds, GoodId, QueueItem, Unit, Settlement } from './state'
import type { System } from './turn'
import { seedRng, next } from './rng'
import { neighbours8, isLand, dist } from './worldgen'
import { findPath, advance, isHull, maxMoves } from './units'
import { makeColonist, settleIn, tradeLine } from './labour'
import { nameOf } from './people'
import { bestSites, compass, nearbyFrontier, bestLanding } from './autopilot'
import { COMPANY, charterParty, crewParty, diplomacyOf, hasMet, remember } from './ledger'

// ---- what each is called, and what it says ---------------------------------------------------------

/** Each kind as a title, and as it is named in the middle of a sentence. */
export const FIND_NAMES: Record<FindKind, { title: string; a: string; the: string }> = {
  landing: { title: 'The first landing', a: 'an old landing place', the: 'the first landing' },
  wreck: { title: 'A wrecked freight lander', a: 'a wrecked freight lander', the: 'the wrecked lander' },
  coreworks: { title: 'A shut core works', a: 'a core works, shut up', the: 'the core works' },
  bloomfield: { title: 'A field gone to seed', a: 'a field gone to seed', the: 'the field gone to seed' },
  camp: { title: 'A cold camp', a: 'a cold camp', the: 'the cold camp' },
  adit: { title: 'An old adit', a: 'an old adit', the: 'the old adit' },
  cairn: { title: 'A cairn and a journal', a: 'a cairn', the: 'the cairn' },
}

/** What is there, and its piece of the first ship's story: written to its painting (art/finds). */
const WORDS: Record<FindKind, string> = {
  landing: "The first ship's people came ashore here. They dragged a hull panel up from the water for a windbreak and built their huts in its lee, because nobody who stepped off had ever stood in weather. The footings are still square.",
  wreck: "A Company freight lander, sent down for a season's cores. Nobody rowed out to it, and the tide broke it here. The crates are spare parts, still nailed shut, for machines the first ship's people had already given up running.",
  coreworks: 'A core works, barred from the outside. Chalked by the door is a tally of crates carried down to the water, season after season, and the last season has a number and no tick. One core is still lit in the rack.',
  bloomfield: 'Bloom, planted in rows and long gone wild. Every year a core paid off less of the debt, so every year they walled another field. In this one the last bunches are still tied to the frames, and the basket lies where it was dropped.',
  camp: 'The fire is a day cold, but nobody leaves their boots. The pack has a crimson strap, and crimson is Harrow Charter. Its owner comes back with both hands in plain sight: a debtor who walked out, looking for the people inland who are said to owe nobody.',
  adit: "A core is attar and metal, so the first ship's people dug. The gold that came out with the ore they tipped on the spoil heap, and it is still there. A pit prop has snapped just inside.",
  cairn: "A cairn, with ship's cloth tied to the post to be seen from the next rise. The journal in the tin is a surveyor's. Its last page: \"The lander came down off the point and nobody went out to it. So we are staying. I mean to find out what there is.\"",
}

/** A later one of a kind, which there is on any map with more places than paintings: what is there
 *  again, and nothing new claimed. The landing and the camp are never laid twice. */
const AGAIN: Partial<Record<FindKind, string>> = {
  wreck: 'Another freight lander from the same season, by its markings, and no more unloaded than the first. The sea has had longer at this one.',
  coreworks: 'A second core works, barred like the first, with the same unticked line at the foot of its tally. One core is lit in this rack too.',
  bloomfield: 'Another of their fields, walled and left like the first. The Bloom has seeded itself well past the wall.',
  adit: 'Another adit, cut by the same hands: the props are notched the same way. The spoil heap has the same glint in it.',
  cairn: "Another of the surveyor's cairns, with the same knot in the cloth. The tin holds loose pages this time, in the same hand: bearings, and how many days' walk.",
}

/** Whether another of its kind was reached before this one: the first the player comes to has the
 *  kind's own text, whichever was laid first, and a later one the shorter. */
export function findAgain(s: GameState, f: Find): boolean {
  return findsOf(s).some(g => g !== f && g.kind === f.kind && g.opened !== undefined && (f.opened === undefined || g.opened < f.opened || (g.opened === f.opened && g.id < f.id)))
}

/** The words of a find, for its sheet and for the list of what has been found. */
export function findWords(s: GameState, f: Find): string {
  return (findAgain(s, f) ? AGAIN[f.kind] : undefined) ?? WORDS[f.kind]
}

/** The first texts, for a test to count and to check against the rules of the house. */
export const FIND_TEXTS: Readonly<Record<FindKind, string>> = WORDS
export const FIND_TEXTS_AGAIN: Readonly<Partial<Record<FindKind, string>>> = AGAIN

// ---- reading ----------------------------------------------------------------------------------------

const NONE: Find[] = []

/** Every find laid, seen or not. For the simulation; the interface asks `knownFinds`. */
export function findsOf(s: GameState): Find[] {
  return C.flags.finds ? s.finds?.places ?? NONE : NONE
}

/** Whether the player has seen it: its tile is out of the fog. */
export function findSeen(s: GameState, f: Find): boolean {
  return s.world.tiles[f.tile].explored
}

/** The finds the map draws and a tap can open: those seen, but for one a settlement stands on. */
export function knownFinds(s: GameState): Find[] {
  return findsOf(s).filter(f => findSeen(s, f) && f.done?.choice !== 'built')
}

/** The find on a tile the player has seen, if there is one. */
export function findAt(s: GameState, tile: number): Find | undefined {
  return findsOf(s).find(f => f.tile === tile && findSeen(s, f) && f.done?.choice !== 'built')
}

/** The finds dealt with, in the order they were: what the old places have told so far. */
export function findsTold(s: GameState): Find[] {
  return findsOf(s).filter(f => f.done && f.done.choice !== 'built').sort((a, b) => a.done!.turn - b.done!.turn || a.id - b.id)
}

/** Ground the player marked at an old place, a field left growing or an adit shored up, near a tile: how
 *  far off it is, for whoever is about to found there. Null where there is none within three. */
export function markedNear(s: GameState, tile: number): { f: Find; d: number } | null {
  let best: { f: Find; d: number } | null = null
  for (const f of findsOf(s)) {
    if (f.done?.choice !== 'mark') continue
    const d = dist(s.world.width, tile, f.tile)
    if (d <= 3 && (!best || d < best.d)) best = { f, d }
  }
  return best
}

/** Whether a find has been passed over: left for now, or its card said twice and let lapse. It is
 *  quiet from then, and nobody exploring stops for it, until the player comes back to it. */
export function findPassed(s: GameState, f: Find): boolean {
  return f.left !== undefined || (s.opportunitiesShown[`find:${f.id}`] ?? 0) > C.queue.opportunityReturns
}

const mine = (s: GameState) => s.settlements.filter(x => x.owner === 0)

/** The player's settlement nearest a tile: where what is carried off is carried to. */
function nearestOwn(s: GameState, tile: number): Settlement | null {
  const own = mine(s)
  if (!own.length) return null
  return own.reduce((a, b) => dist(s.world.width, a.tile, tile) <= dist(s.world.width, b.tile, tile) ? a : b)
}

/** Until which turn a unit is kept where it is by what it is doing at a find: stripping a wreck, or
 *  laid up by a fall. Nought when it is free. */
export function busyUntil(s: GameState, u: Unit): number {
  const until = u.since['findBusy']
  return until !== undefined && until > s.turn ? until : 0
}

/** Who of the player's stands beside a find, or on it: somebody on foot before a boat, and nobody
 *  who is busy at another. A boat alongside counts as much as somebody walking up. */
export function besideFind(s: GameState, f: Find): Unit | undefined {
  const w = s.world.width
  const there = s.units.filter(u => u.owner === 0 && u.kind !== 'lander' && dist(w, u.tile, f.tile) <= 1 && !busyUntil(s, u))
  return there.find(u => !isHull(u.kind)) ?? there[0]
}

// ---- the choices -------------------------------------------------------------------------------------

export interface FindChoice {
  id: string
  label: string
  /** What it does, said before it is taken: figures where there are figures, odds where there is a risk. */
  effect: string
  /** A toss of the play stream decides it, so it cannot be undone and tried again. */
  dice?: boolean
  apply(s: GameState, by: Unit, ctx: TurnContext): void
}

export interface FindScript {
  title: string
  words: string
  /** One line over the choices where they need it. */
  note?: string
  choices: FindChoice[]
}

const cap = (t: string) => t ? t[0].toUpperCase() + t.slice(1) : t
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`
/** What a choice does to how somebody thinks of the player, on the scale their sheet shows: ten either way
 *  from even. "One point worse with each" had a tester ask one point of what (decision 354). (Not "1 in 10",
 *  which is how odds are said.) */
const of = (n: number) => `${n < 0 ? 'worse' : 'better'} of you, by ${plural(Math.abs(n), 'point')} out of ${C.diplomacy.meter},`

/** What a load of goods would fetch at the Company's prices today, to the gold. */
function worth(s: GameState, goods: Partial<Record<GoodId, number>>): number {
  let v = 0
  for (const g of Object.keys(goods) as GoodId[]) v += (goods[g] ?? 0) * s.market.tables[0][g].price
  return Math.round(v)
}

const GOOD_WORD: Partial<Record<GoodId, string>> = { bloom: 'Bloom' }
function listed(goods: Partial<Record<GoodId, number>>): string {
  const parts = (Object.keys(goods) as GoodId[]).filter(g => (goods[g] ?? 0) > 0).map(g => `${goods[g]} ${g === 'cores' ? (goods[g] === 1 ? 'core' : 'cores') : GOOD_WORD[g] ?? g}`)
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] ?? 'nothing'
}

/** Carry goods to the player's settlement nearest a tile. */
function carry(s: GameState, tile: number, goods: Partial<Record<GoodId, number>>): Settlement | null {
  const to = nearestOwn(s, tile)
  if (to) for (const g of Object.keys(goods) as GoodId[]) to.stock[g] += goods[g] ?? 0
  return to
}

/** Every settlement of the Crew remembers, met or still to be met: word of it goes ahead. */
function crewRemember(s: GameState, f: Find, text: string, weight: number) {
  if (!C.flags.diplomacy) return
  for (const p of s.predecessors) if (!p.gone) remember(s, crewParty(p.id), `find:${f.id}`, text, weight, C.finds.remembered, 'word')
}

/** Lift the fog round a tile, as a map copied does. */
function liftFog(s: GameState, tile: number, radius: number, only?: (i: number) => boolean) {
  const w = s.world.width, h = s.world.height
  const x0 = tile % w, z0 = Math.floor(tile / w)
  for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
    const x = x0 + dx, z = z0 + dz
    if (x < 0 || z < 0 || x >= w || z >= h) continue
    if (!only || only(z * w + x)) s.world.tiles[z * w + x].explored = true
  }
}

/** Whether a tile is shore: land with water beside it, or water with land beside it. */
function isShore(s: GameState, i: number): boolean {
  const land = isLand(s.world.tiles[i])
  return neighbours8(s.world.width, s.world.height, i).some(n => isLand(s.world.tiles[n]) !== land)
}

/** The nearest find to a tile that nobody has seen, of those that pass a test: where a journal's
 *  bearings lead. It is put on the map, and the dispatch says which way it lies. */
function showNext(s: GameState, from: Find, ctx: TurnContext, test: (f: Find) => boolean = () => true) {
  const w = s.world.width
  let best: Find | null = null
  for (const f of findsOf(s)) {
    if (f === from || f.done || findSeen(s, f) || !test(f)) continue
    if (!best || dist(w, from.tile, f.tile) < dist(w, from.tile, best.tile)) best = f
  }
  if (!best) { ctx.log({ kind: 'event', text: "The journal's bearings lead nowhere you have not already been.", tile: from.tile }); return }
  liftFog(s, best.tile, 1)
  best.seen = s.turn
  ctx.log({ kind: 'event', text: `The journal's bearings lead ${compass(w, from.tile, best.tile)}, ${plural(dist(w, from.tile, best.tile), 'tile')}: ${FIND_NAMES[best.kind].a}. It is on your map.`, why: 'Hold it with somebody chosen, and let go, to send them there.', tile: best.tile })
}

/** How a tile lies to the settlement that could work it, for a choice whose worth depends on that. */
function reach(s: GameState, tile: number): string {
  const to = nearestOwn(s, tile)
  if (!to) return ''
  const d = dist(s.world.width, to.tile, tile)
  return d <= 1 ? ` It lies beside ${to.name}, which can work it.` : ` It lies ${plural(d, 'tile')} from ${to.name}, too far for it to work: a settlement founded nearer could.`
}

/** What a find says and offers, as it stands now. Where a choice speaks of the Crew to somebody who has met
 *  none of them, it says who they are first: "Who are the Crew?" a tester asked of the first one (354). */
export function findScript(s: GameState, f: Find): FindScript {
  const script = scriptOf(s, f)
  if (script.note || !script.choices.some(c => /\b[Tt]he Crew\b/.test(c.effect)) || s.predecessors.some(p => hasMet(s, crewParty(p.id)))) return script
  return { ...script, note: 'The Crew are what the first ship\'s people call themselves now, generations on. They live along this coast still.' }
}

function scriptOf(s: GameState, f: Find): FindScript {
  const F = C.finds
  const base = { title: FIND_NAMES[f.kind].title, words: findWords(s, f) }
  const to = nearestOwn(s, f.tile)
  const home = to?.name ?? 'your settlement'
  const turns = F.remembered
  const finish = (choice: string) => { f.done = { turn: s.turn, choice } }
  switch (f.kind) {
    case 'landing': {
      const L = F.landing
      // the timbers were dressed once already: they come as frame, which is what a building is made
      // of, and not as timber to be stored (a store full of timber only spoils)
      const what = `${L.frame} frame, old timber already dressed for building, and ${listed({ metal: L.metal })}`
      return { ...base, choices: [
        {
          id: 'take', label: 'Take the timbers and the panel',
          effect: `${what} to ${home}. Every settlement of the Crew hears whose hands pulled it down, and thinks ${of(L.taken)} for ${turns} turns.`,
          apply: (s, _by, ctx) => {
            const st = carry(s, f.tile, { metal: L.metal })
            if (st) st.frame += L.frame
            crewRemember(s, f, 'You pulled down the first landing for its timber', L.taken)
            finish('take')
            ctx.log({ kind: 'event', text: `The first landing is taken down: ${what} to ${home}.`, why: 'The Crew are the first ship\'s people. Every settlement of theirs will know of it.', tile: f.tile, settlement: st?.id })
          },
        },
        {
          id: 'marker', label: 'Raise a marker and leave it',
          effect: `Nothing is taken. Every settlement of the Crew hears who honoured it, and thinks ${of(L.honoured)} for ${turns} turns.`,
          apply: (s, _by, ctx) => {
            crewRemember(s, f, 'You raised a marker at the first landing', L.honoured)
            finish('marker')
            ctx.log({ kind: 'event', text: 'A marker stands at the first landing. Nothing was taken.', why: 'The Crew are the first ship\'s people. Every settlement of theirs will know of it.', tile: f.tile })
          },
        },
      ] }
    }
    case 'wreck': {
      const W = F.wreck
      const strip = { metal: W.strip.metal, tooling: W.strip.tooling }
      const lag = C.market.crossingTurns[s.settings.crossing]
      return { ...base, choices: [
        {
          id: 'loose', label: 'Take what is loose',
          effect: `${listed(W.loose)} to ${home}, now. Nobody will miss it.`,
          apply: (s, _by, ctx) => {
            carry(s, f.tile, W.loose)
            finish('loose')
            ctx.log({ kind: 'event', text: `What was loose in the wrecked lander is at ${home}: ${listed(W.loose)}.`, tile: f.tile })
          },
        },
        {
          id: 'strip', label: `Stay ${W.strip.turns} turns and strip it`,
          effect: `Whoever is here works at nothing else for ${W.strip.turns} turns. Then ${listed(strip)} to ${home}, about ${worth(s, strip)} gold at the Company's prices. It is the Company's lander, and the Company thinks ${of(W.strip.company)} for ${turns} turns.`,
          apply: (s, by, ctx) => {
            keep(s, by, W.strip.turns)
            by.since['findStrip'] = f.id
            if (C.flags.diplomacy) remember(s, COMPANY, `find:${f.id}`, 'You broke up one of its landers', W.strip.company, turns, 'revenue')
            finish('strip')
            ctx.log({ kind: 'event', text: `The wrecked lander is being stripped. It will take ${W.strip.turns} turns.`, tile: f.tile })
          },
        },
        {
          id: 'report', label: 'Report it to the Company',
          effect: `The Company pays ${W.report.gold} gold for word of its lander, ${plural(lag, 'turn')} from now, and thinks ${of(W.report.company)} for ${turns} turns. Nothing is taken: the wreck is theirs.`,
          apply: (s, _by, ctx) => {
            s.company.payments.push({ due: s.turn + lag, gold: W.report.gold, word: 0 })
            if (C.flags.diplomacy) remember(s, COMPANY, `find:${f.id}`, 'You reported a lost lander of its own', W.report.company, turns, 'revenue')
            finish('report')
            ctx.log({ kind: 'company', text: `Word of the wrecked lander has gone to the Company. It pays ${W.report.gold} gold when the word lands.`, tile: f.tile })
          },
        },
      ] }
    }
    case 'coreworks': {
      const K = F.coreworks
      const goods = { cores: K.cores, metal: K.metal }
      return { ...base, choices: [
        {
          id: 'take', label: 'Carry off the core and the copper',
          effect: `${listed(goods)} to ${home}, about ${worth(s, goods)} gold at the Company's prices. The Crew hear that a works of theirs was emptied, and every settlement of theirs thinks ${of(K.taken)} for ${turns} turns.`,
          apply: (s, _by, ctx) => {
            carry(s, f.tile, goods)
            crewRemember(s, f, 'You emptied a core works of theirs', K.taken)
            finish('take')
            ctx.log({ kind: 'event', text: `The last core and the still's copper are at ${home}: ${listed(goods)}.`, why: 'Every settlement of the Crew will know of it.', tile: f.tile })
          },
        },
        {
          id: 'bar', label: 'Bar the door again',
          effect: `Nothing is taken, and the core stays lit. The Crew hear of that too, and every settlement of theirs thinks ${of(K.left)} for ${turns} turns.`,
          apply: (s, _by, ctx) => {
            crewRemember(s, f, 'You left a core works of theirs as you found it', K.left)
            finish('bar')
            ctx.log({ kind: 'event', text: 'The core works is barred again, with its one core still lit.', why: 'Every settlement of the Crew will know of it.', tile: f.tile })
          },
        },
      ] }
    }
    case 'bloomfield': {
      const goods = { bloom: F.bloomfield.bloom }
      const now = C.terrain.yields[s.world.tiles[f.tile].terrain].bloom ?? 0
      return { ...base, choices: [
        {
          id: 'gather', label: 'Gather what has grown',
          effect: `${listed(goods)} to ${home}, about ${worth(s, goods)} gold at the Company's price today. The field is picked bare, and is ordinary ground after.`,
          apply: (s, _by, ctx) => {
            carry(s, f.tile, goods)
            finish('gather')
            ctx.log({ kind: 'event', text: `The field is gathered: ${listed(goods)} to ${home}.`, tile: f.tile })
          },
        },
        {
          id: 'mark', label: 'Mark it and leave it growing',
          effect: `Nothing now. It is Bloom ground for good: ${now * C.terrain.primeMultiply} Bloom a turn to whoever works it, where ground like it gives ${now}.${reach(s, f.tile)}`,
          apply: (s, _by, ctx) => {
            s.world.tiles[f.tile].prime = 'bloomMeadow'
            finish('mark')
            ctx.log({ kind: 'event', text: 'The field is marked and left growing. It is Bloom ground for good.', why: `Whoever works it grows ${now * C.terrain.primeMultiply} Bloom a turn.`, tile: f.tile })
          },
        },
      ] }
    }
    case 'camp': {
      const K = F.camp
      const harrow = s.charters[1]
      const name = harrow?.name ?? 'Harrow Charter'
      const theirs = harrow ? s.settlements.find(x => x.owner === harrow.id) : undefined
      const tense = K.taken <= C.diplomacy.rival.tenseAt
      return { ...base, choices: [
        {
          id: 'take', label: 'Take them in',
          effect: `They walk to ${home} and work there, a free settler who owes you nothing. ${name} will know where its debtor went, and thinks ${of(K.taken)} for ${turns} turns${tense ? ', which by itself turns them tense' : ''}.`,
          apply: (s, _by, ctx) => {
            const st = nearestOwn(s, f.tile)
            // whoever joins is made by the one function that makes any colonist, so they have a name,
            // a face and a trade like anybody else, and are put to what they know
            const col = st ? makeColonist(s, 'free') : null
            if (st && col) settleIn(s, st, col)
            if (C.flags.diplomacy && harrow) remember(s, charterParty(harrow.id), `find:${f.id}`, 'You took in a debtor who walked out on them', K.taken, turns, 'word')
            finish('take')
            ctx.log({ kind: 'growth', face: col?.face, text: `${col ? nameOf(col) : 'The walker'} has walked in from ${name} to ${home}, free of what they owed there.${st && col ? tradeLine(s, st, col) : ''}`, why: `${name} will know where its debtor went.`, tile: f.tile, settlement: st?.id })
          },
        },
        {
          id: 'home', label: `Walk them back to ${name.replace(/ Charter$/, '')}`,
          effect: `${name} has its debtor back, remembers who brought them, and thinks ${of(K.home)} for ${turns} turns.${theirs ? ` The way there goes on your map: the ground round ${theirs.name}.` : ''}`,
          apply: (s, _by, ctx) => {
            if (C.flags.diplomacy && harrow) remember(s, charterParty(harrow.id), `find:${f.id}`, 'You walked a debtor of theirs home', K.home, turns, 'word')
            // shown, not sighted: marked as seen the turn before, so the meeting waits for the
            // player's own people to see the place (as a charter's maps do, src/sim/meetings.ts)
            const st = harrow ? s.settlements.find(x => x.owner === harrow.id) : undefined
            if (st) {
              liftFog(s, st.tile, C.diplomacy.mapsRadius)
              if (!st.seen || st.seen.turn < s.turn - 1) st.seen = { turn: s.turn - 1, pop: st.abstractPop, buildings: { ...st.buildings } }
            }
            finish('home')
            ctx.log({ kind: 'rival', text: `The walker has gone back to ${name}, with somebody of yours for company on the road.`, why: `${name} remembers who brought them.`, tile: f.tile })
          },
        },
      ] }
    }
    case 'adit': {
      const A = F.adit
      const goods = { ore: A.ore, gold: A.gold }
      const ore = C.terrain.yields[s.world.tiles[f.tile].terrain].ore ?? 0
      return { ...base, choices: [
        {
          id: 'in', label: 'Go in', dice: true,
          effect: `${10 - A.fallInTen} in 10: ${listed(goods)} to ${home}, about ${worth(s, goods)} gold at the Company's prices. ${A.fallInTen} in 10: the roof comes down, nothing is brought out, and whoever went in is laid up for ${A.laidUp} turns. Either way the adit is finished.`,
          apply: (s, by, ctx) => {
            const fell = next(ctx.rngPlay) * 10 < A.fallInTen
            finish(fell ? 'fell' : 'in')
            if (fell) {
              keep(s, by, A.laidUp)
              ctx.log({ kind: 'loss', text: `The roof of the old adit came down. Nobody is lost, nothing was brought out, and whoever went in is laid up for ${A.laidUp} turns.`, why: `The odds were ${A.fallInTen} in 10.`, tile: f.tile })
            } else {
              carry(s, f.tile, goods)
              ctx.log({ kind: 'event', text: `Out of the old adit: ${listed(goods)} to ${home}.`, why: `The odds of a fall were ${A.fallInTen} in 10.`, tile: f.tile })
            }
          },
        },
        {
          id: 'mark', label: 'Shore it up and mark it',
          effect: `Nothing now, and no risk. It goes on your map as old workings: ${ore + C.terrain.workingsOre} ore a turn to whoever works this ground${ore ? `, one more than it gives` : ', which gave none'}, for good.${reach(s, f.tile)}`,
          apply: (s, _by, ctx) => {
            s.world.tiles[f.tile].workings = true
            finish('mark')
            ctx.log({ kind: 'event', text: 'The old adit is shored up and marked: old workings, with ore in them for whoever works the ground.', tile: f.tile })
          },
        },
      ] }
    }
    case 'cairn': {
      const K = F.cairn
      return { ...base, note: 'The paper will stand one copying. She surveyed twice from here.', choices: [
        {
          id: 'country', label: 'Copy her survey of the country',
          effect: `The ground ${K.country} tiles round the cairn goes on your map, and so does the nearest old place you have not seen.`,
          apply: (s, _by, ctx) => {
            liftFog(s, f.tile, K.country)
            finish('country')
            ctx.log({ kind: 'event', text: `The surveyor's country is on your map: ${K.country} tiles round the cairn.`, tile: f.tile })
            showNext(s, f, ctx)
          },
        },
        {
          id: 'coast', label: 'Copy her survey of the coast',
          effect: `Every shore within ${K.coast} tiles of the cairn goes on your map, and so does the nearest old place on a shore that you have not seen.`,
          apply: (s, _by, ctx) => {
            liftFog(s, f.tile, K.coast, i => isShore(s, i))
            finish('coast')
            ctx.log({ kind: 'event', text: `The surveyor's coast is on your map: every shore within ${K.coast} tiles of the cairn.`, tile: f.tile })
            showNext(s, f, ctx, x => isShore(s, x.tile))
          },
        },
      ] }
    }
  }
}

/** What was done at a find, as its sheet says it afterwards. */
export function findDone(f: Find): string {
  const done: Record<string, string> = {
    'landing:take': 'You took the timbers and the panel.', 'landing:marker': 'You raised a marker and left it.',
    'wreck:loose': 'You took what was loose.', 'wreck:strip': 'You stripped it.', 'wreck:report': 'You reported it to the Company.',
    'coreworks:take': 'You carried off the core and the copper.', 'coreworks:bar': 'You barred the door again.',
    'bloomfield:gather': 'You gathered it.', 'bloomfield:mark': 'You marked it. It is Bloom ground.',
    'camp:take': 'You took the walker in.', 'camp:home': 'You walked them back.',
    'adit:in': 'Somebody went in, and came out with ore and gold.', 'adit:fell': 'Somebody went in, and the roof came down.', 'adit:mark': 'You shored it up and marked it.',
    'cairn:country': "You copied the surveyor's country.", 'cairn:coast': "You copied the surveyor's coast.",
  }
  return f.done ? done[`${f.kind}:${f.done.choice}`] ?? '' : ''
}

/** Keep a unit where it is for some turns: it has no moves until then, and an order to wait where
 *  it had none, so nothing asks what it is doing. */
function keep(s: GameState, u: Unit, turns: number) {
  u.since['findBusy'] = s.turn + turns
  u.moves = 0
  u.path = []
  if (u.order?.kind === 'goto') u.order = null
  if (!u.order) { u.order = { kind: 'reserve' }; u.since['findWaits'] = s.turn }
}

/** Take one of a find's choices, or leave it for now. Somebody has to be standing beside it. */
export function answerFind(s: GameState, id: number, choice: string, ctx: TurnContext) {
  const f = findsOf(s).find(x => x.id === id)
  if (!f || !findSeen(s, f)) throw new Error('There is nothing there.')
  if (f.done) throw new Error('That has been dealt with.')
  if (choice === 'leave') { f.left = s.turn; return }
  const by = besideFind(s, f)
  if (!by) throw new Error('Somebody has to be there. Hold it with a unit chosen, and let go, to send them.')
  const c = findScript(s, f).choices.find(x => x.id === choice)
  if (!c) throw new Error('That is not one of the choices.')
  f.opened = f.opened ?? s.turn
  c.apply(s, by, ctx)
}

// ---- laying them ---------------------------------------------------------------------------------------

type Where = 'shoreFirst' | 'shore' | 'near' | 'nearMaybe' | 'far'

/** Which kinds are laid, in the order they are given places, and where each goes. The first ten are
 *  a small map's: the landing on the shore the boat reaches first, a cairn and a field a short walk
 *  from the first settlement and in half of worlds an adit as well, a wreck and a second cairn on
 *  further shores, and the rest out in the country. Past them the list goes round `MORE`. */
const PLAN: [FindKind, Where][] = [
  ['landing', 'shoreFirst'], ['cairn', 'near'], ['bloomfield', 'near'], ['adit', 'nearMaybe'], ['wreck', 'shore'],
  ['camp', 'far'], ['coreworks', 'far'], ['cairn', 'shore'], ['adit', 'far'], ['bloomfield', 'far'],
]
const MORE: FindKind[] = ['cairn', 'adit', 'wreck', 'bloomfield', 'coreworks']

/** How many steps each tile is from a start, over the tiles that pass a test. */
function flood(s: GameState, from: number[], pass: (i: number) => boolean): Int32Array {
  const w = s.world.width, h = s.world.height
  const far = new Int32Array(w * h).fill(-1)
  const queue: number[] = []
  for (const i of from) if (far[i] < 0) { far[i] = 0; queue.push(i) }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q]
    for (const n of neighbours8(w, h, i)) if (far[n] < 0 && pass(n)) { far[n] = far[i] + 1; queue.push(n) }
  }
  return far
}

/** Where the boat the lander carried will pass if it is sent exploring now: the tiles it sails
 *  through on each turn, worked out on a copy of the state by the rule the Explore order itself
 *  follows (the nearest water from which something unseen would be seen, src/sim/orders.ts). The
 *  state is not touched. Empty where there is no boat or nothing for it to look at. */
function boatCourse(s: GameState, turns: number): number[][] {
  const c = structuredClone(s)
  const u = c.units.find(x => x.owner === 0 && isHull(x.kind))
  const out: number[][] = []
  if (!u) return out
  for (let k = 0; k < turns; k++) {
    u.moves = maxMoves(u)
    const from = u.tile
    let way: number[] = []
    for (const to of nearbyFrontier(c, u).slice(0, C.orders.exploreNearTries)) {
      const path = to === u.tile ? null : findPath(c, u, u.tile, to, 120)
      if (!path || !path.length) continue
      way = [...path]
      u.path = path
      advance(c, u)
      break
    }
    if (u.tile === from) break
    out.push(way.slice(0, way.indexOf(u.tile) + 1))
  }
  return out
}

/** Lay the old places over the country: once, from the seed and the first settlement's tile, by a
 *  stream that is nobody else's. See the head of this file for the rules. Returns nothing where the
 *  player has no settlement yet. */
export function layFinds(s: GameState): Finds | null {
  const home = mine(s)[0]
  if (!home) return null
  const F = C.finds
  const w = s.world.width, h = s.world.height, tiles = s.world.tiles
  const rng = seedRng(`${s.seed}:finds:${home.tile}`)
  const walkable = (i: number) => isLand(tiles[i]) && tiles[i].terrain !== 'mountain'
  const walk = flood(s, [home.tile], walkable)
  const sail = flood(s, neighbours8(w, h, home.tile).filter(n => !isLand(tiles[n])), i => !isLand(tiles[i]))
  /** How far a boat sails from the first settlement to lie alongside a tile; minus one if it cannot. */
  const alongside = (i: number) => {
    let best = -1
    for (const n of neighbours8(w, h, i)) if (sail[n] >= 0 && (best < 0 || sail[n] < best)) best = sail[n]
    return best
  }
  const held = new Set<number>()
  for (const p of s.predecessors) for (const t of p.territory) held.add(t)
  // never where the game would send whoever founds the second settlement (DECISIONS.md 195, 293)
  const sites = new Set(bestSites(s, home, C.founding.ringed, { walk: true }))
  // but beside the way there, where there is room: whoever walks out to found the second settlement
  // sees it as they pass, a colonist seeing the tiles round them
  const settler = { id: -1, owner: 0, kind: 'colonist', tile: home.tile, quality: 'raw', moves: 1, cargo: {}, colonist: null, order: null, path: [], damage: 0, progress: 0, since: {}, flagged: true, aboard: [] } as Unit
  const site = [...sites][0]
  const road = site !== undefined ? findPath(s, settler, home.tile, site) ?? [] : []
  const onTheWay = (i: number) => site !== undefined && dist(w, site, i) > 1 && road.some(t => dist(w, t, i) <= C.fog.sight.colonist)
  // nor where another charter's lander, still at sea, is making for: the shore it would choose now,
  // by the rule it sails by (src/sim/rivals.ts)
  const bound: number[] = []
  for (const u of s.units) {
    if (u.owner <= 0 || u.kind !== 'lander') continue
    const settled = s.settlements.filter(x => x.owner !== u.owner).map(x => ({ tile: x.tile, clear: C.rivals.landingClearance }))
    const site = bestLanding(s, u.tile, undefined, settled) ?? bestLanding(s, u.tile)
    if (site) bound.push(site.tile)
  }
  const places: Find[] = []
  // `pressed` is for the one find that has to be where the boat will pass: it keeps only as clear of
  // a lander's shore as of a settlement, where keeping further leaves it nowhere
  const open = (i: number, pressed = false) => {
    const t = tiles[i]
    if (!walkable(i) || t.river !== 0 || t.prime || t.workings || t.road || t.explored || t.owner !== null) return false
    if (held.has(i) || sites.has(i)) return false
    for (const b of bound) if (dist(w, b, i) < (pressed ? F.clear : F.clearOfLanders)) return false
    if (walk[i] < 0 && alongside(i) < 0) return false
    for (const st of s.settlements) if (dist(w, st.tile, i) < F.clear) return false
    for (const p of s.predecessors) if (dist(w, p.tile, i) < F.clear) return false
    for (const f of places) if (dist(w, f.tile, i) < F.spacing) return false
    return true
  }
  const suits = (kind: FindKind, i: number) => {
    const t = tiles[i]
    switch (kind) {
      case 'landing': case 'wreck': return alongside(i) >= 0
      case 'bloomfield': return !t.forest && (C.terrain.yields[t.terrain].bloom ?? 0) > 0
      case 'adit': return t.terrain === 'highland' || t.terrain === 'downs' || t.terrain === 'dry'
      case 'camp': return walk[i] >= 0
      default: return true
    }
  }
  const within = (v: number, band: { min: number; max: number }) => v >= band.min && v <= band.max
  // where the boat will pass: the tiles alongside its course, by the turn it is there
  const course = boatCourse(s, F.shore.routeTurns)
  const later = (i: number) => course.some((way, k) => k + 1 >= F.shore.laterFrom && way.some(t => dist(w, t, i) <= C.fog.sight.hull))
  /** Whether the boat would have a tile in sight before a turn of its course: it turns aside for
   *  an old place it can see, so one meant for later must not be seen sooner. */
  const sightedBefore = (i: number, turn: number) => course.some((way, k) => k + 1 < turn && way.some(t => dist(w, t, i) <= C.fog.sight.hull))
  const where = (place: Where, i: number) => {
    switch (place) {
      case 'shoreFirst': return within(alongside(i), F.shore.first)
      case 'shore': return within(alongside(i), F.shore.rest)
      case 'near': case 'nearMaybe': return within(walk[i], F.near)
      case 'far': return dist(w, home.tile, i) >= F.far
    }
  }
  const total = F.count[s.settings.size] ?? F.count.small
  for (let k = 0; k < total; k++) {
    let [kind, place] = k < PLAN.length ? PLAN[k] : [MORE[(k - PLAN.length) % MORE.length], 'far' as Where]
    const roll = next(rng), pickAt = next(rng)
    if (place === 'nearMaybe') place = roll < F.near.third ? 'near' : 'far'
    // the place it was meant for; failing that anywhere it suits; failing that it is not laid, and
    // a cairn, which suits anywhere, is laid in its stead
    let cands: number[] = []
    // a shore find lies alongside the boat's course where that has room, and in its band where not
    // (the turns of choice first, then whichever later turn of its course has room)
    const turnsToTry = [...F.shore.firstTurns, ...course.map((_, k) => k + 1).filter(k => !(F.shore.firstTurns as readonly number[]).includes(k))]
    if (place === 'shoreFirst') for (const pressed of [false, true]) {
      for (const turn of pressed ? F.shore.firstTurns : turnsToTry.slice(0, F.shore.firstTurns.length)) {
        // it comes into the boat's sight on that turn, and the boat turns aside and lies alongside on
        // the next: a boat sails a tile or two off a shore it has not seen, never along it
        for (let i = 0; i < tiles.length; i++) if (open(i, pressed) && suits(kind, i) && sightedBefore(i, turn + 1) && !sightedBefore(i, turn)) cands.push(i)
        if (cands.length) break
      }
      if (cands.length) break
    }
    if (place === 'shoreFirst' && !cands.length) for (const turn of turnsToTry) {
      for (let i = 0; i < tiles.length; i++) if (open(i) && suits(kind, i) && sightedBefore(i, turn + 1) && !sightedBefore(i, turn)) cands.push(i)
      if (cands.length) break
    }
    // (every other is kept out of the boat's sight until the first has had its turns)
    const quiet = (i: number) => place === 'shoreFirst' || !sightedBefore(i, F.shore.laterFrom)
    if (place === 'shore') for (let i = 0; i < tiles.length; i++) if (open(i) && suits(kind, i) && later(i) && quiet(i)) cands.push(i)
    // the first of those a short walk off lies beside the way to the second settlement's ground
    if (place === 'near' && !places.some(f => onTheWay(f.tile))) for (let i = 0; i < tiles.length; i++) if (open(i) && suits(kind, i) && onTheWay(i) && dist(w, home.tile, i) >= F.near.min && quiet(i)) cands.push(i)
    if (!cands.length) for (let i = 0; i < tiles.length; i++) if (open(i) && suits(kind, i) && where(place, i) && quiet(i)) cands.push(i)
    if (!cands.length && place === 'shoreFirst') {
      // no shore in the band: the nearest shore a boat can lie beside
      let best = -1
      for (let i = 0; i < tiles.length; i++) if (open(i) && suits(kind, i) && alongside(i) >= 0 && (best < 0 || alongside(i) < alongside(best))) best = i
      if (best >= 0) cands = [best]
    }
    if (!cands.length) for (let i = 0; i < tiles.length; i++) if (open(i) && suits(kind, i)) cands.push(i)
    if (!cands.length && kind !== 'cairn') { kind = 'cairn'; for (let i = 0; i < tiles.length; i++) if (open(i)) cands.push(i) }
    if (!cands.length) continue
    const tile = cands[Math.floor(pickAt * cands.length)]
    places.push({ id: places.length, kind, tile })
  }
  return { from: home.tile, places }
}

/** After a load: what a find changed about the ground that a save does not carry, put back. A
 *  field marked is Bloom ground, and a tile's prime is not among the deltas a save keeps. */
export function restoreFinds(s: GameState) {
  for (const f of s.finds?.places ?? []) if (f.kind === 'bloomfield' && f.done?.choice === 'mark') s.world.tiles[f.tile].prime = 'bloomMeadow'
}

// ---- after every action ----------------------------------------------------------------------------------

/** The turn a find's sheet last came up by itself, so a first meeting can wait a turn for it. */
export function findOpenedThisTurn(s: GameState): boolean {
  return findsOf(s).some(f => f.opened === s.turn && f.left === undefined)
}

/** After every action and every turn, as contact is noted: lay the finds once there is a first
 *  settlement; say which have come into sight; note one a settlement has been founded over; and
 *  open the one somebody now stands beside, one a turn and never on a turn a first meeting opened. */
export function noteFinds(s: GameState, ctx: TurnContext) {
  if (!C.flags.finds) return
  if (!s.finds) {
    const laid = layFinds(s)
    if (!laid) return
    s.finds = laid
  }
  const w = s.world.width
  const home = mine(s)[0]
  // come into sight: one line, however many
  const fresh = s.finds.places.filter(f => f.seen === undefined && !f.done && findSeen(s, f))
  for (const f of fresh) f.seen = s.turn
  if (fresh.length && home) {
    const f = fresh[0]
    const d = dist(w, home.tile, f.tile)
    ctx.log({ kind: 'event', text: `Something old stands ${plural(d, 'tile')} ${compass(w, home.tile, f.tile)} of ${home.name}: ${FIND_NAMES[f.kind].a}${fresh.length > 1 ? `, and ${fresh.length === 2 ? 'another place' : `${fresh.length - 1} more`} near it` : ''}.`, why: 'Somebody has to go there to see what it is. Hold it with a unit chosen, and let go, to send them.', tile: f.tile })
  }
  // founded over, by anyone, or taken into the ground another charter has founded on: it is gone,
  // so none ever stands under a settlement or on ground a rival holds
  for (const f of s.finds.places) {
    if (f.done) continue
    const st = s.settlements.find(x => x.tile === f.tile)
    const owner = s.world.tiles[f.tile].owner
    if (!st && !(owner !== null && owner > 0)) continue
    f.done = { turn: s.turn, choice: 'built' }
    if (f.seen === undefined) continue
    if (st) ctx.log({ kind: 'event', text: `${st.name} was founded on ${FIND_NAMES[f.kind].the}. What was there is under its first street now, and nothing was taken from it.`, tile: f.tile, settlement: st.id })
    else ctx.log({ kind: 'rival', text: `${cap(FIND_NAMES[f.kind].the)} is inside ${s.charters[owner!]?.name ?? 'another charter'}'s ground now, and is theirs.`, tile: f.tile })
  }
  // somebody beside one: it opens, unless a meeting has this turn or another find has
  const d = diplomacyOf(s)
  // (a meeting opened on an earlier turn has been answered, or the turn would not have ended)
  if (d.meetingTurn === s.turn || findOpenedThisTurn(s)) return
  // nor on the turn the ship goes home, which is news enough for one turn
  if (s.ship?.left !== undefined && s.ship.left === s.turn) return
  for (const f of s.finds.places) {
    if (f.done || f.opened !== undefined || findPassed(s, f)) continue
    const by = besideFind(s, f)
    if (!by) continue
    f.opened = s.turn
    f.seen = f.seen ?? s.turn
    ctx.log({ kind: 'event', text: `${isHull(by.kind) ? 'Your boat has come alongside' : 'Somebody of yours has reached'} ${FIND_NAMES[f.kind].a}.`, why: 'What is done there is yours to choose, and each choice says what it does.', tile: f.tile })
    break
  }
}

// ---- explorers --------------------------------------------------------------------------------------------

/** What the Explore order asks before it looks for unseen ground (src/sim/orders.ts): whether an
 *  old place holds this explorer this turn. Somebody busy at one stays. Somebody beside one that
 *  has not been dealt with or passed over stops there. And one in sight, within a few tiles and
 *  with a way to it, is gone to first. Returns whether the order is spoken for. */
export function exploreHeld(s: GameState, u: Unit): boolean {
  if (!C.flags.finds || u.owner !== 0) return false
  if (busyUntil(s, u)) return true
  const w = s.world.width, h = s.world.height
  // (seen as of the last action: one that another explorer has only just uncovered waits a turn)
  const open = findsOf(s).filter(f => !f.done && !findPassed(s, f) && f.seen !== undefined)
  if (!open.length) return false
  if (open.some(f => dist(w, u.tile, f.tile) <= 1)) { u.path = []; return true }
  const boat = isHull(u.kind)
  let best: number[] | null = null
  for (const f of open) {
    if (dist(w, u.tile, f.tile) > C.finds.lookRange) continue
    // a boat lies alongside; somebody on foot walks up to it
    const ends = boat ? neighbours8(w, h, f.tile).filter(n => !isLand(s.world.tiles[n])) : [f.tile]
    for (const end of ends) {
      const path = findPath(s, u, u.tile, end, 120)
      if (path && path.length && (!best || path.length < best.length)) best = path
    }
  }
  if (!best) return false
  // as far as beside it, and no further
  const stop = best.findIndex(t => open.some(f => dist(w, t, f.tile) <= 1))
  u.path = stop >= 0 ? best.slice(0, stop + 1) : best
  advance(s, u)
  if (open.some(f => dist(w, u.tile, f.tile) <= 1)) u.path = []
  return true
}

// ---- the system -----------------------------------------------------------------------------------------------

/** The one card: the find somebody stands beside whose sheet has come up and has not been dealt
 *  with, left or let lapse. Its choices are the find's own, and the last is to leave it for now. */
function findCard(s: GameState): QueueItem[] {
  for (const f of findsOf(s)) {
    if (f.done || f.opened === undefined || findPassed(s, f) || !besideFind(s, f)) continue
    const script = findScript(s, f)
    const names = FIND_NAMES[f.kind]
    return [{
      key: `find:${f.id}`, group: 'find', type: 5, title: script.title, short: script.title,
      body: `Somebody of yours is at ${names.the}. What is done there is yours to choose.`,
      explain: 'People lived here before anyone came down with you, and left things. An old place opens when somebody walks to it or a boat comes alongside.',
      tile: f.tile, magnitude: C.finds.cardRank, since: f.opened, opens: 'find',
      choices: [
        ...script.choices.map(c => ({ label: c.label, hint: c.effect, action: { t: 'find', find: f.id, choice: c.id } })),
        { label: 'Leave it for now', hint: 'It stays as it is, and can be come back to.', action: { t: 'find', find: f.id, choice: 'leave' } },
      ],
      step: { label: `Look at ${names.the}` },
    }]
  }
  return []
}

export const findsSystem: System = {
  id: 'finds',
  enabled: c => c.flags.finds,
  /** Before anything moves: whoever is busy at a find stays there this turn, and whoever has
   *  finished is free again, with what they stripped carried home. */
  resolve(s: GameState, ctx: TurnContext) {
    for (const u of s.units) {
      const until = u.since['findBusy']
      if (u.owner !== 0 || until === undefined) continue
      if (s.turn < until) { u.moves = 0; continue }
      delete u.since['findBusy']
      if (u.since['findWaits'] !== undefined) { delete u.since['findWaits']; if (u.order?.kind === 'reserve') u.order = null }
      const strip = u.since['findStrip']
      delete u.since['findStrip']
      const f = strip !== undefined ? findsOf(s).find(x => x.id === strip) : undefined
      if (f) {
        const goods = { metal: C.finds.wreck.strip.metal, tooling: C.finds.wreck.strip.tooling }
        const to = carry(s, f.tile, goods)
        ctx.log({ kind: 'event', text: `The wrecked lander is stripped: ${listed(goods)}${to ? ` to ${to.name}` : ''}.`, tile: f.tile, settlement: to?.id })
      } else ctx.log({ kind: 'event', text: 'Whoever the old adit fell on is back on their feet.', tile: u.tile })
    }
  },
  queueItems: s => findCard(s),
}

/** A machine player passes every old place by: left for now the moment it is seen, so its
 *  explorers never turn aside and its games are the games they were (src/sim/policy.ts). Returns
 *  the actions to take. */
export function findsToPass(s: GameState): { t: 'find'; find: number; choice: 'leave' }[] {
  return findsOf(s).filter(f => !f.done && f.left === undefined && findSeen(s, f)).map(f => ({ t: 'find' as const, find: f.id, choice: 'leave' as const }))
}
