// The Crew: take or trade. Build brief "diplomacy and conquest" (docs/builds), section 9, with
// section 12's lines for the voice. Phase 4 of six.
//
// The Crew are the first ship's crew, settled here for generations: the same people as the player,
// a few generations earlier, under a worse charter. They have speakers, settlements, councils and
// wardens. Each settlement keeps its people and a hoard: the cores and attar it never shipped to
// the Company. With them the game's central choice comes whole: take what they hold for gold now,
// or stand well with them for trade that keeps paying. Both are real, and neither is free.
//
// Take: a raid carries off half the hoard that is left, and the Company pays a bounty on the cores;
// a settlement can be taken, wardens first and then its people; tribute can be demanded under
// threat. Every Crew settlement hears of each, the one struck fortifies, hostile settlements ride
// against the player's outlying ground, and a charter that is tense with the player may arm them.
//
// Trade: premiums that grow with standing, a guide to their country, a warden posted for their
// crop, and, where four things hold, a settlement that asks to join.
//
// This file keeps the rules. The fight itself is in src/sim/military.ts, which has the dice; the
// turn is run from src/sim/predecessors.ts; the cards that wait for an answer are word like any
// other (src/sim/word.ts). Everything here that writes is called from inside applyAction.

import type { GameState, TurnContext, PredecessorSettlement, Settlement, Unit, GoodId, Colonist, PartyId } from './state'
import { C } from './constants'
import { fraction } from './rng'
import { dist, isLand } from './worldgen'
import { sellPrice } from './market'
import { unitAttack, isArmed, isAfloat } from './units'
import { foundSettlement, foundingProblem, syncWorkedTiles } from './settlement'
import { defaultJob, makeColonist } from './labour'
import { siteScore } from './autopilot'
import {
  COMPANY, crewParty, charterParty, ensureDiplomacy, diplomacyOf, recordOf, record, hasMet, hasCard, remember, mark, marked, agree, agreementsWith,
  breakAgreement, sendMessage,
} from './ledger'

const K = () => C.crew

/** Whether the Crew's two roads are open: the diplomacy flag and their own. */
export function crewOn(): boolean { return C.flags.diplomacy && C.flags.diplomacyCrew }

/** A settlement of the Crew that still is one: neither taken nor joined. */
export function stands(p: PredecessorSettlement | undefined): p is PredecessorSettlement { return !!p && !p.gone }

/** The Crew settlement on a tile, if one still stands there. */
export function crewAt(s: GameState, tile: number): PredecessorSettlement | null {
  for (const p of s.predecessors) if (p.tile === tile && !p.gone) return p
  return null
}

// ---- people and hoards ----------------------------------------------------------------------------

/** A whole number between two bounds, worked out from the settlement's id and tile and never drawn,
 *  so worldgen and both streams are untouched and a loaded game reads what a new one does. */
function derived(p: PredecessorSettlement, what: string, min: number, max: number): number {
  return min + Math.floor(fraction(`crew:${p.id}:${p.tile}:${what}`) * (max - min + 1))
}

/** How many people live in a Crew settlement. */
export function crewPop(p: PredecessorSettlement): number {
  return p.pop ?? derived(p, 'people', K().pop.min, K().pop.max)
}

/** What is left of its hoard: the cores and attar it never shipped to the Company. */
export function hoardOf(p: PredecessorSettlement): { cores: number; attar: number } {
  if (p.hoard) return p.hoard
  const H = K().hoard
  return { cores: derived(p, 'cores', H.cores.min, H.cores.max), attar: derived(p, 'attar', H.attar.min, H.attar.max) }
}

/** What a hoard is worth at the Company's price now. */
export function hoardWorth(s: GameState, p: PredecessorSettlement): number {
  const h = hoardOf(p)
  return Math.round(h.cores * sellPrice(s, 'cores') + h.attar * sellPrice(s, 'attar'))
}

/** What the player knows of a hoard: counted by an agent living there, to the nearest hundred; and
 *  otherwise only the bounds every hoard lies between. */
export function hoardKnown(s: GameState, p: PredecessorSettlement): { exact: boolean; about: number; low: number; high: number } {
  const H = K().hoard
  const at = (c: number, a: number) => c * sellPrice(s, 'cores') + a * sellPrice(s, 'attar')
  const whole = hoardOf(p)
  const touched = !!p.hoard
  const share = touched ? (whole.cores + whole.attar) / Math.max(1, derived(p, 'cores', H.cores.min, H.cores.max) + derived(p, 'attar', H.attar.min, H.attar.max)) : 1
  return {
    exact: p.agent || touched, about: Math.round(hoardWorth(s, p) / 100) * 100,
    low: Math.round(at(H.cores.min, H.attar.min) * share / 100) * 100, high: Math.round(at(H.cores.max, H.attar.max) * share / 100) * 100,
  }
}

// ---- wardens --------------------------------------------------------------------------------------

export interface Wardens {
  /** How many they have, and how many of those stand now: one beaten is a while getting up. */
  all: number
  standing: number
  mounted: boolean
  hardened: boolean
  works: number
}

/** A settlement's wardens: one, and three more for each whole point of alarm, rounded down. */
export function wardensOf(s: GameState, p: PredecessorSettlement): Wardens {
  const W = K().wardens
  const all = Math.max(0, Math.floor(W.base + p.alarm * W.perAlarm))
  const down = p.beaten ? Math.max(0, p.beaten.n - Math.floor((s.turn - p.beaten.since) / W.regroup)) : 0
  return { all, standing: Math.max(0, all - down), mounted: p.teaches === 'madder' || all >= W.mountedAt, hardened: !!p.hardened, works: p.works ?? 0 }
}

/** What an attack on a Crew settlement meets first: the best of its wardens, behind its wall, the
 *  stronger for each other warden still standing. Nought where none stands. */
export function wardenDefence(s: GameState, p: PredecessorSettlement): number {
  const w = wardensOf(s, p)
  if (w.standing <= 0) return 0
  const U = C.military.units
  const one = (w.mounted ? U.outrider.defence : U.militia.defence) + (w.hardened ? C.military.qualityStep : 0)
  return one * (C.military.fortMultipliers[w.works] ?? 1) * (1 + K().wardens.beside * (w.standing - 1))
}

/** What its people resist with once no warden stands: as a charter's people do, behind their wall. */
export function crewResist(p: PredecessorSettlement): number {
  return C.military.units.militia.defence * (C.military.fortMultipliers[p.works ?? 0] ?? 1)
}

/** The chance of winning a fight of so many exchanges, each won with chance `p`: more won than lost. */
export function bestOf(p: number): number {
  const n = C.military.exchanges
  let win = 0
  for (let k = Math.floor(n / 2) + 1; k <= n; k++) {
    let ways = 1
    for (let j = 0; j < k; j++) ways = ways * (n - j) / (j + 1)
    win += ways * Math.pow(p, k) * Math.pow(1 - p, n - k)
  }
  return win
}

/** The chance the next attack on a Crew settlement wins, as the route shows it: against the
 *  wardens while any stands; with none, a raid meets nobody, and a taking meets the people. */
export function crewOdds(s: GameState, u: Unit, p: PredecessorSettlement, intent: 'raid' | 'take' = p.intent ?? 'raid'): number {
  const A = unitAttack(u, 'settlement')
  if (A <= 0) return 0
  const D = wardenDefence(s, p)
  if (D > 0) return bestOf(A / (A + D))
  return intent === 'raid' ? 1 : A / (A + crewResist(p))
}

// ---- standing with them, as far as this file needs it ---------------------------------------------

/** Whether a Crew settlement still remembers being struck: raided, made to pay, or set upon. */
export function struck(s: GameState, p: PredecessorSettlement): boolean {
  return recordOf(s, crewParty(p.id)).lines.some(l => l.key === 'struck' && l.until > s.turn)
}

/** Why a Crew settlement will not deal with the player now, in its own words, or null where it will. */
export function crewShut(s: GameState, p: PredecessorSettlement): string | null {
  if (p.gone) return 'There is no one there to deal with.'
  if (crewOn() && struck(s, p)) return 'They will not deal with people who took from them.'
  if (p.closed) return 'They have closed their gates to you.'
  if (p.alarm > C.predecessors.alarmRefuse) return 'They will not deal with you while they are alarmed.'
  return null
}

/** The player's settlement nearest a tile. */
export function nearestOwn(s: GameState, tile: number): Settlement | null {
  let best: Settlement | null = null
  for (const st of s.settlements) {
    if (st.owner !== 0 || st.occupied) continue
    if (!best || dist(s.world.width, st.tile, tile) < dist(s.world.width, best.tile, tile)) best = st
  }
  return best
}

function bumpAlarm(s: GameState, p: PredecessorSettlement, by: number, ctx: TurnContext | null) {
  const before = p.alarm
  p.alarm = Math.max(0, Math.min(1, p.alarm + by))
  if (before <= C.predecessors.alarmClose && p.alarm > C.predecessors.alarmClose && !p.closed) {
    p.closed = true
    if (ctx && p.scouted) ctx.log({ kind: 'predecessor', text: `${p.name} have closed their gates to you.`, why: 'Their alarm has passed the mark where they close entirely.', tile: p.tile })
  }
}

// ---- what taking costs ----------------------------------------------------------------------------

const DID = { raid: 'raided', take: 'set upon', tribute: 'made a demand of' } as const

/** Any taking is a declaration against that settlement. It remembers; its teaching ends for the
 *  player; an agent living there is sent home; what was agreed with it is broken. And every Crew
 *  settlement hears: a line with each, and their alarm up, once a turn however many blows fall. */
export function strikeAt(s: GameState, p: PredecessorSettlement, what: keyof typeof DID, ctx: TurnContext) {
  const H = K().heard
  const d = ensureDiplomacy(s)
  const id = crewParty(p.id)
  d.struck = s.turn
  const first = !struck(s, p)
  remember(s, id, 'struck', what === 'raid' ? 'You raided them' : what === 'take' ? 'You set upon them' : 'You demanded tribute under threat', H.struck, H.turns)
  p.taught = true
  if (p.agent) {
    p.agent = false
    delete p.agentSince
    const home = nearestOwn(s, p.tile)
    if (home) {
      const c: Colonist = makeColonist(s, 'free')
      home.colonists.push(c)
      c.job = defaultJob(s, home)
      syncWorkedTiles(s)
      ctx.log({ kind: 'predecessor', text: `${p.name} sent your agent home to ${home.name}.`, why: 'An agent lives with them by their leave, and that is over.', settlement: home.id })
    }
  }
  // what was agreed with them is broken, where it bound the player: a warden posted for their crop
  const list = agreementsWith(s, id)
  const bound = list.find(a => a.term === 'protection')
  if (bound) {
    breakAgreement(s, bound, 'You struck at them while their warden stood with you')
    ctx.log({ kind: 'predecessor', text: `Their warden has left you. What you agreed with ${p.name} is broken, and your good faith is the worse for it.`, why: 'An attack on a party breaks what you had agreed with it.' })
  }
  d.agreements = d.agreements.filter(a => a.party !== id || a.term === 'crewTribute')
  for (const st of s.settlements) if (st.warden?.crew === p.id) delete st.warden
  d.messages = d.messages.filter(m => m.party !== id)
  for (const q of s.predecessors) {
    if (q.gone) continue
    const party = crewParty(q.id)
    if (q.id !== p.id) remember(s, party, `heard:${p.id}`, `You ${DID[what]} ${p.name}`, H.weight, H.turns)
    if (!marked(s, party, 'heardNow')) { bumpAlarm(s, q, H.alarm, ctx); mark(s, party, 'heardNow', 1) }
  }
  if (first) ctx.log({ kind: 'predecessor', text: `Every Crew settlement has heard what happened at ${p.name}.`, why: `Each holds it against you, ${H.weight} for ${H.turns} turns, and their alarm is up. ${p.name} will neither trade with you nor teach you while it remembers.`, tile: p.tile })
}

/** The Company pays its bounty on cores taken from the Crew, at once. */
function payBounty(s: GameState, cores: number): number {
  if (cores <= 0 || s.declaration?.declared) return 0
  const gold = cores * K().bounty
  s.charters[0].gold += gold
  ensureDiplomacy(s).bounty = s.turn
  return gold
}

/** The bounty reported: a line of its own in the dispatch, with the assessor's face (build brief
 *  section 10). The line of the raid or the taking still says what was paid; this one is the
 *  Company's side of it, and what it does to the player's own people. */
function bountyReported(s: GameState, cores: number, gold: number, from: string, ctx: TurnContext, tile?: number) {
  if (gold <= 0 || !C.flags.diplomacyCompany) return
  ctx.log({
    kind: 'company', party: COMPANY, tile,
    text: `The Company paid its bounty on ${cores === 1 ? 'one core' : `${cores} cores`} from ${from}: ${gold} gold.`,
    why: `${K().bounty} gold a core, about half the open price, paid at once. For ${K().bountyTurns} turns after a bounty your own people's grievance gathers at ${K().bountyGrievance === 0.75 ? 'three quarters' : `${Math.round(K().bountyGrievance * 100)} per cent`}: it is hard to resent the Company while doing its work.`,
  })
}

/** Whether the Company has paid a bounty lately: while it has, the player's own people gather
 *  their grievance more slowly. */
export function bountyFresh(s: GameState): boolean {
  if (!crewOn()) return false
  const t = diplomacyOf(s).bounty
  return t !== null && s.turn - t < K().bountyTurns
}

/** What grievance gathers at, of what it would: less while the Company's bounty is fresh. */
export function bountyFactor(s: GameState): number {
  return bountyFresh(s) ? K().bountyGrievance : 1
}

/** One of its wardens is beaten, and is a while getting up. */
export function wardenBeaten(s: GameState, p: PredecessorSettlement) {
  const w = wardensOf(s, p)
  const down = w.all - w.standing
  p.beaten = { n: down + 1, since: s.turn }
}

/** A raid that got through: the raiders carry off half the hoard that is left to the player's
 *  nearest settlement, and leave. The Company pays its bounty. The settlement fortifies. */
export function raidSucceeds(s: GameState, u: Unit, p: PredecessorSettlement, ctx: TurnContext, unitName: string) {
  const R = K().raid
  const h = hoardOf(p)
  const cores = Math.ceil(h.cores * R.share), attar = Math.ceil(h.attar * R.share)
  p.hoard = { cores: h.cores - cores, attar: h.attar - attar }
  const to = nearestOwn(s, p.tile)
  if (to) { to.stock.cores += cores; to.stock.attar += attar }
  const bounty = payBounty(s, cores)
  p.works = Math.max(p.works ?? 0, R.works)
  p.hardened = true
  p.raids = (p.raids ?? 0) + 1
  delete p.beaten
  delete p.intent
  p.last = { turn: s.turn, what: 'raid', cores, attar, bounty }
  ctx.log({
    kind: 'war', text: `Your ${unitName} raided ${p.name} and carried off ${cores} cores and ${attar} attar${to ? ` to ${to.name}` : ''}.${bounty ? ` The Company paid ${bounty} gold for the cores.` : ''}`,
    why: `A raid takes half the hoard that is left. ${p.name} has put up its wall and hardened its wardens: the next raid is harder, for half as much.`, tile: p.tile, settlement: to?.id,
  })
  bountyReported(s, cores, bounty, p.name, ctx, p.tile)
  void u
}

/** Charters and the Company hear of a Crew settlement taken as of any conquest. */
function conquestHeard(s: GameState, st: Settlement) {
  const F = C.war.fall
  const tell = (id: PartyId) => { if (hasMet(s, id)) remember(s, id, `conquest:${st.id}`, `You took ${st.name} from the Crew`, F.heard, F.heardTurns) }
  for (const ch of s.charters) if (!ch.player && !ch.fell && s.settlements.some(x => x.owner === ch.id)) tell(charterParty(ch.id))
  tell(COMPANY)
}

/** A Crew settlement becomes one of the player's settlements, with so many of its people. */
function becomeSettlement(s: GameState, p: PredecessorSettlement, people: Colonist[], how: 'joined' | 'taken'): Settlement {
  const d = ensureDiplomacy(s)
  const id = crewParty(p.id)
  const st = foundSettlement(s, p.tile, 0, people, p.name)
  st.nameChosen = true
  // what comes with it waits here for the player's word. A settlement they found inland sends what it
  // can spare to the coast by itself (decision 338); a hoard taken is not to walk off that way
  st.orders.surplus.destination = { kind: 'consign' }
  st.buildings.works = Math.max(st.buildings.works, p.works ?? 0)
  st.crewOf = { crew: p.id, how }
  const h = hoardOf(p)
  st.stock.cores += h.cores
  st.stock.attar += h.attar
  for (const [g, n] of Object.entries(p.store ?? {}) as [GoodId, number][]) st.stock[g] += n ?? 0
  p.hoard = { cores: 0, attar: 0 }
  p.store = {}
  p.gone = { how, turn: s.turn, settlement: st.id }
  p.agent = false
  delete p.agentSince
  delete p.intent
  delete p.beaten
  for (const t of p.territory) if (s.world.tiles[t].owner === null) s.world.tiles[t].owner = 0
  d.agreements = d.agreements.filter(a => a.party !== id)
  d.messages = d.messages.filter(m => m.party !== id)
  if (d.meeting === id) d.meeting = null
  for (const x of s.settlements) if (x.warden?.crew === p.id) delete x.warden
  record(s, id).pulled = null
  syncWorkedTiles(s)
  for (const c of st.colonists) { c.job = defaultJob(s, st); syncWorkedTiles(s) }
  return st
}

function newPeople(s: GameState, n: number): Colonist[] {
  const out: Colonist[] = []
  for (let i = 0; i < n; i++) out.push(makeColonist(s, 'free'))
  return out
}

/** How many colonists a Crew settlement's people would be, taken by force. */
export function takenPeople(p: PredecessorSettlement): number {
  return Math.max(1, Math.floor(crewPop(p) / K().take.peoplePer))
}

/** How many colonists they would be, joining of their own accord. */
export function joiningPeople(p: PredecessorSettlement): number {
  return Math.max(1, Math.floor(crewPop(p) / K().joining.peoplePer))
}

/** A Crew settlement is taken: its wardens beaten and then its people. It is the player's, with the
 *  rest of its hoard, its ground and its people, who are kept bitter. Its teaching is not kept. The
 *  Company pays its bounty on the hoard's cores. Returns the settlement it became. */
export function crewTaken(s: GameState, u: Unit, p: PredecessorSettlement, ctx: TurnContext): Settlement {
  const F = C.war.fall
  const h = hoardOf(p)
  const people = takenPeople(p)
  const all = crewPop(p)
  const name = p.name
  const st = becomeSettlement(s, p, newPeople(s, people), 'taken')
  st.bitter = { until: s.turn + F.bitterTurns, from: -1, idle: 0, crew: p.id }
  const bounty = payBounty(s, h.cores)
  p.last = { turn: s.turn, what: 'take', cores: h.cores, attar: h.attar, bounty }
  u.tile = st.tile
  u.path = []
  u.order = { kind: 'reserve' }
  ensureDiplomacy(s).captures.push(s.turn)
  conquestHeard(s, st)
  ctx.log({
    kind: 'war', text: `${name} is yours. ${people} of its ${all} people stayed, bitter for ${F.bitterTurns} turns; the rest walked out. Its hoard is in your store: ${h.cores} cores and ${h.attar} attar.${bounty ? ` The Company paid ${bounty} gold for the cores.` : ''}`,
    why: `They did not choose you. Until then they make half what they would, and ${F.riseAfter} turns with no armed unit in the settlement and they walk out too. What they taught, they will not teach you.`, settlement: st.id, tile: st.tile,
  })
  bountyReported(s, h.cores, bounty, name, ctx, st.tile)
  // a settlement taken tells its part of the story about the player instead (section 12)
  ctx.log({ kind: 'predecessor', text: `They tell it now as the year the Company's people came back, and took ${name}.`, why: "Each settlement of the Crew held a part of the first ship's story. This is the part they tell of you.", tile: st.tile })
  return st
}

/** A taken settlement's bitter people rise: they walk out to the nearest settlement of the Crew
 *  that still stands, and take what is left of the hoard with them. The place stays the player's,
 *  and stands empty. Called by the conquest turn (src/sim/war.ts). */
export function crewWalkOut(s: GameState, st: Settlement, ctx: TurnContext) {
  const n = st.colonists.length
  let to: PredecessorSettlement | null = null
  for (const q of s.predecessors) if (!q.gone && (!to || dist(s.world.width, q.tile, st.tile) < dist(s.world.width, to.tile, st.tile))) to = q
  const cores = st.stock.cores, attar = st.stock.attar
  if (to) {
    const h = hoardOf(to)
    to.hoard = { cores: h.cores + cores, attar: h.attar + attar }
    to.pop = crewPop(to) + n * K().take.peoplePer
    remember(s, crewParty(to.id), `walked:${st.id}`, `The people of ${st.name} came to them from you`, K().heard.weight, K().heard.turns)
  }
  st.stock.cores = 0
  st.stock.attar = 0
  st.colonists = []
  st.buildQueue = []
  st.building = null
  st.education = null
  delete st.bitter
  syncWorkedTiles(s)
  ctx.log({
    kind: 'loss', text: `The people of ${st.name} have walked out${to ? `, to ${to.name}` : ''}, and taken what was left of the hoard with them: ${cores} cores and ${attar} attar. ${st.name} stands empty.`,
    why: `They were bitter, and went ${C.war.fall.riseAfter} turns with no armed unit of yours in the settlement.`, settlement: st.id, tile: st.tile,
  })
}

// ---- tribute --------------------------------------------------------------------------------------

function beside(s: GameState, a: number, b: number): boolean { return dist(s.world.width, a, b) <= 1 }

/** Why tribute cannot be demanded of a Crew settlement with a unit, or null where it can. */
export function tributeProblem(s: GameState, u: Unit | null, p: PredecessorSettlement): string | null {
  if (!crewOn()) return 'Tribute is not in this build yet.'
  if (p.gone) return 'There is no one there to demand it of.'
  if (agreementsWith(s, crewParty(p.id)).some(a => a.term === 'crewTribute')) return 'They are paying you already.'
  if (!u || u.owner !== 0 || !isArmed(u.kind) || isAfloat(u.kind)) return 'A demand needs an armed unit of yours beside them. Tap one, then come back here.'
  if (!beside(s, u.tile, p.tile)) return 'A demand needs an armed unit of yours beside them. Yours is too far off.'
  return null
}

/** Whether a Crew settlement would pay if tribute were demanded with this unit: where a raid by it
 *  would win as often as not. */
export function wouldPay(s: GameState, u: Unit, p: PredecessorSettlement): boolean {
  return crewOdds(s, u, p, 'raid') >= K().tribute.yieldAt
}

/** What a Crew settlement pays each turn under tribute: its crop at its store rate, and cores from
 *  the hoard while it lasts. */
export function tributeATurn(p: PredecessorSettlement): { crop: GoodId; amount: number; cores: number } {
  return { crop: p.teaches as GoodId, amount: C.predecessors.storePerTurn, cores: Math.min(K().tribute.cores, hoardOf(p).cores) }
}

/** Demand tribute under threat. It is a declaration against the settlement either way. They pay
 *  where the threat is good; where it is not, they say no, and every Crew settlement has still heard. */
export function demandTribute(s: GameState, u: Unit, p: PredecessorSettlement, ctx: TurnContext) {
  const problem = tributeProblem(s, u, p)
  if (problem) throw new Error(problem)
  const T = K().tribute
  const pays = wouldPay(s, u, p)
  strikeAt(s, p, 'tribute', ctx)
  if (!pays) {
    p.last = { turn: s.turn, what: 'refused', cores: 0, attar: 0, bounty: 0 }
    ctx.log({ kind: 'predecessor', text: `${p.name} would not pay. Their wardens are a match for what you sent.`, why: 'A demand is met where a raid by the unit beside them would win as often as not. It was a declaration all the same.', tile: p.tile })
    return
  }
  agree(s, crewParty(p.id), 'crewTribute', 0, { by: 'them', open: true })
  p.alarm = Math.max(p.alarm, T.alarmTo)
  const t = tributeATurn(p)
  p.last = { turn: s.turn, what: 'tribute', cores: 0, attar: 0, bounty: 0 }
  ctx.log({
    kind: 'predecessor', text: `${p.name} will pay: ${t.amount} ${t.crop} and ${t.cores} cores a turn, for as long as they are afraid of you.`,
    why: `Tribute lasts while their alarm stays above the mark where they stop trading. It fades with no armed unit of yours within ${T.within} tiles of them, and each turn of it raises every Crew settlement's alarm.`, tile: p.tile,
  })
}

function tributes(s: GameState, ctx: TurnContext) {
  const T = K().tribute
  const d = ensureDiplomacy(s)
  for (const a of [...d.agreements]) {
    if (a.term !== 'crewTribute') continue
    const p = s.predecessors[Number(a.party.split(':')[1])]
    const end = (text: string, why: string) => {
      d.agreements = d.agreements.filter(x => x.id !== a.id)
      if (p) ctx.log({ kind: 'predecessor', text, why, tile: p.tile })
    }
    if (!stands(p)) { d.agreements = d.agreements.filter(x => x.id !== a.id); continue }
    if (p.alarm <= C.predecessors.alarmRefuse) { end(`${p.name} have stopped paying. They are no longer afraid of you.`, `Tribute lasts while their alarm stays above the mark where they stop trading. It fades with no armed unit of yours within ${T.within} tiles of them.`); continue }
    const to = nearestOwn(s, p.tile)
    if (!to) continue
    const t = tributeATurn(p)
    const store = p.store ?? (p.store = {})
    const crop = Math.min(t.amount, store[t.crop] ?? 0)
    store[t.crop] = (store[t.crop] ?? 0) - crop
    to.stock[t.crop] += crop
    if (t.cores > 0) {
      const h = hoardOf(p)
      p.hoard = { cores: h.cores - t.cores, attar: h.attar }
      to.stock.cores += t.cores
      // the bounty on tribute is paid each turn and reported once, when the first of it is paid:
      // a line a turn for a handful of gold would bury the dispatch
      const first = (a.amount ?? 0) === 0
      const gold = payBounty(s, t.cores)
      a.amount = (a.amount ?? 0) + t.cores
      if (first && gold > 0 && C.flags.diplomacyCompany) ctx.log({
        kind: 'company', party: COMPANY, tile: p.tile,
        text: `The Company pays its bounty on the cores ${p.name} hands over: ${gold} gold a turn, for as long as they pay.`,
        why: `${K().bounty} gold a core, paid each turn with the tribute. While a bounty is fresh your own people's grievance gathers more slowly.`,
      })
    }
    d.struck = s.turn
    for (const q of s.predecessors) if (!q.gone) bumpAlarm(s, q, T.alarm, ctx)
    const watched = s.units.some(u => u.owner === 0 && isArmed(u.kind) && !isAfloat(u.kind) && dist(s.world.width, u.tile, p.tile) <= T.within)
    if (!watched) bumpAlarm(s, p, -T.fade, ctx)
  }
}

// ---- hostile settlements, and who arms them -------------------------------------------------------

/** Whether a settlement of the player's has someone to keep riders off its ground: an armed unit
 *  standing in it, or a warden of the Crew posted there. */
export function guarded(s: GameState, st: Settlement): boolean {
  return !!st.warden || s.units.some(u => u.owner === 0 && u.tile === st.tile && isArmed(u.kind) && !isAfloat(u.kind))
}

/** The tiles a hostile Crew settlement's wardens could ride against: worked by the player's people
 *  within reach of it, at a settlement nobody guards. Ploughed ground first, then the nearest. */
export function openGround(s: GameState, p: PredecessorSettlement): { tile: number; st: Settlement }[] {
  const w = s.world.width
  const out: { tile: number; st: Settlement }[] = []
  for (const st of s.settlements) {
    if (st.owner !== 0 || st.occupied || guarded(s, st)) continue
    for (const c of st.colonists) if (c.job.kind === 'tile' && dist(w, c.job.tile, p.tile) <= K().outlying.reach) out.push({ tile: c.job.tile, st })
  }
  const improved = (t: number) => s.world.tiles[t].improved ? 0 : 1
  return out.sort((a, b) => improved(a.tile) - improved(b.tile) || dist(w, a.tile, p.tile) - dist(w, b.tile, p.tile) || a.tile - b.tile)
}

/** Whether a Crew settlement is hostile, by the standing its ledger adds up to. Passed in by the
 *  caller that has it, so this file need not import the ledger's sum. */
export type StandingOf = (s: GameState, id: PartyId) => number

function ride(s: GameState, standing: StandingOf, ctx: TurnContext) {
  const O = K().outlying
  for (const p of s.predecessors) {
    if (p.gone) continue
    const id = crewParty(p.id)
    const r = recordOf(s, id)
    if (r.pulled && r.pulled.until <= s.turn) record(s, id).pulled = null
    if (standing(s, id) > C.diplomacy.crew.hostileAt) continue
    if (s.turn - (p.rode ?? p.last?.turn ?? -O.every) < O.every) continue
    const target = openGround(s, p)[0]
    if (!target) continue
    const tile = s.world.tiles[target.tile]
    const was = tile.improved
    tile.improved = false
    p.rode = s.turn
    record(s, id).pulled = { tiles: [target.tile], until: s.turn + O.season }
    const st = target.st
    const moved = st.colonists.filter(c => c.job.kind === 'tile' && c.job.tile === target.tile)
    for (const c of moved) c.job = { kind: 'idle' }
    syncWorkedTiles(s)
    for (const c of moved) { c.job = defaultJob(s, st); syncWorkedTiles(s) }
    ctx.log({
      kind: 'loss', text: `Wardens from ${p.name} rode against ${st.name}'s ground. ${was ? 'The ploughing is undone, and the' : 'The'} tile is lost for ${O.season} turns.`,
      why: `${p.name} is hostile, and ${st.name} works ground within ${O.reach} tiles of it with nobody under arms inside. An armed unit standing in ${st.name} keeps them off.`, settlement: st.id, tile: target.tile,
    })
  }
}

function arming(s: GameState, standing: StandingOf, ctx: TurnContext) {
  const w = s.world.width
  for (const ch of s.charters) {
    if (ch.player || ch.fell || (ch.relation !== 'tense' && ch.relation !== 'war')) continue
    const own = s.settlements.filter(x => x.owner === ch.id)
    if (!own.length) continue
    const near = (p: PredecessorSettlement) => Math.min(...own.map(x => dist(w, x.tile, p.tile)))
    const hostile = s.predecessors.filter(p => !p.gone && standing(s, crewParty(p.id)) <= C.diplomacy.crew.hostileAt).sort((a, b) => near(a) - near(b))[0]
    if (!hostile || hostile.hardened) continue
    hostile.hardened = true
    hostile.armedBy = ch.id
    if (hostile.scouted) ctx.log({
      kind: 'rival', text: `${ch.name} have armed the wardens of ${hostile.name}.`,
      why: `A charter that is tense or at war with you may arm the nearest Crew settlement that is hostile to you. Its wardens are hardened. ${ch.name} think no better of you for it, and no worse.`, tile: hostile.tile,
    })
    return
  }
}

// ---- trade: premiums, a guide, protection ----------------------------------------------------------

/** What a Crew settlement pays over its usual price, for standing: so much a point above nought. */
export function standingPremium(value: number): number {
  const P = K().premium
  return Math.min(P.most, P.perPoint * Math.max(0, value))
}

/** How much of a good a Crew settlement would buy each turn under a standing purchase at a price:
 *  as much as its purse for one buys, in whole steps. */
export function purchaseAmount(price: number): number {
  const P = K().purchase
  return Math.max(P.step, Math.floor(P.gold / Math.max(1, price) / P.step) * P.step)
}

/** Why a Crew settlement will not sign a standing purchase of a good, or null where it will. */
export function purchaseProblem(s: GameState, p: PredecessorSettlement, g: GoodId): string | null {
  if (!crewOn() || !C.flags.diplomacyTable) return 'Standing purchases with the Crew are not in this build yet.'
  if (!hasMet(s, crewParty(p.id))) return 'You have not met them yet.'
  const shut = crewShut(s, p)
  if (shut) return shut
  if (agreementsWith(s, crewParty(p.id)).some(a => a.term === 'purchase')) return 'They have a standing purchase with you already.'
  if (!C.market.goods[g].predecessor && !['metal', 'tooling', 'arms', 'horses'].includes(g)) return 'They buy what is made, not what is grown.'
  return null
}

/** They sign to buy a good of the player's each turn, at the price given, which the caller reads
 *  from what they would pay for it today. */
export function crewPurchase(s: GameState, crew: number, g: GoodId, price: number, ctx: TurnContext) {
  const p = s.predecessors[crew]
  if (!p) throw new Error('There is no one there to ask.')
  const problem = purchaseProblem(s, p, g)
  if (problem) throw new Error(problem)
  const P = K().purchase
  const amount = purchaseAmount(price)
  agree(s, crewParty(p.id), 'purchase', P.turns, { by: 'you', good: g, amount, price, missed: 0 })
  ctx.log({
    kind: 'predecessor', text: `${p.name} will buy ${amount} ${g} a turn at ${price} gold each, for ${P.turns} turns.`,
    why: `It is filled from your stores each turn, before the Company is sold what is left, with no charge and no fall in the price. Unfilled ${C.diplomacy.table.missedBreak} turns running, it is broken.`, tile: p.tile,
  })
}

/** The stretches of good ground a guide would show: the best to found on within reach of them. */
export function guideSites(s: GameState, p: PredecessorSettlement): number[] {
  const G = K().guide
  const w = s.world.width, h = s.world.height
  const found: { i: number; score: number }[] = []
  const x0 = p.tile % w, z0 = Math.floor(p.tile / w)
  for (let dz = -G.reach; dz <= G.reach; dz++) for (let dx = -G.reach; dx <= G.reach; dx++) {
    const x = x0 + dx, z = z0 + dz
    if (x < 0 || z < 0 || x >= w || z >= h) continue
    const i = z * w + x
    const t = s.world.tiles[i]
    if (!isLand(t) || t.terrain === 'mountain' || foundingProblem(s, i) !== null) continue
    if (s.predecessors.some(q => q.territory.includes(i))) continue
    found.push({ i, score: siteScore(s, i) })
  }
  found.sort((a, b) => b.score - a.score || a.i - b.i)
  const out: number[] = []
  for (const f of found) {
    if (out.length >= G.sites) break
    if (out.some(o => dist(w, o, f.i) < C.founding.ringSpread)) continue
    out.push(f.i)
  }
  return out
}

/** What a guide costs now: a gift's price for a point, or nothing where a gift is still remembered
 *  and has not already bought one. */
export function guideCost(s: GameState, p: PredecessorSettlement): number {
  const id = crewParty(p.id)
  return recordOf(s, id).gifts.length > 0 && !marked(s, id, 'guided') ? 0 : K().guide.gold
}

/** Why a guide cannot be had of a Crew settlement, or null where one can. */
export function guideProblem(s: GameState, p: PredecessorSettlement): string | null {
  if (!crewOn()) return 'Guides are not in this build yet.'
  if (!hasMet(s, crewParty(p.id))) return 'You have not met them yet.'
  const shut = crewShut(s, p)
  if (shut) return shut
  if (marked(s, crewParty(p.id), 'guideSent')) return 'Their guide has shown you what there is to show, for now.'
  if (guideCost(s, p) > s.charters[0].gold) return `It would take ${guideCost(s, p)} gold, or a gift first.`
  if (!guideSites(s, p).some(t => unseenNear(s, t))) return 'Your people have seen their country already.'
  return null
}

function unseenNear(s: GameState, tile: number): boolean {
  const w = s.world.width, h = s.world.height, r = K().guide.radius
  const x0 = tile % w, z0 = Math.floor(tile / w)
  for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    const x = x0 + dx, z = z0 + dz
    if (x < 0 || z < 0 || x >= w || z >= h) continue
    if (!s.world.tiles[z * w + x].explored) return true
  }
  return false
}

function liftFog(s: GameState, tile: number, radius: number) {
  const w = s.world.width, h = s.world.height
  const x0 = tile % w, z0 = Math.floor(tile / w)
  for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
    const x = x0 + dx, z = z0 + dz
    if (x < 0 || z < 0 || x >= w || z >= h) continue
    s.world.tiles[z * w + x].explored = true
  }
}

/** A speaker sends someone with the player's people: the fog lifts along the way to each stretch of
 *  good ground within reach of them, and round it. */
export function takeGuide(s: GameState, crew: number, ctx: TurnContext): number[] {
  const p = s.predecessors[crew]
  if (!p) throw new Error('There is no one there to ask.')
  const problem = guideProblem(s, p)
  if (problem) throw new Error(problem)
  const G = K().guide
  const id = crewParty(p.id)
  const cost = guideCost(s, p)
  s.charters[0].gold -= cost
  if (cost > 0) p.wealth = Math.min(C.predecessors.transactionCap, p.wealth + cost)
  else mark(s, id, 'guided', C.diplomacy.gift.turns)
  const sites = guideSites(s, p)
  const w = s.world.width
  for (const site of sites) {
    // along the way from them to it, a tile at a time, and then round it
    let x = p.tile % w, z = Math.floor(p.tile / w)
    const tx = site % w, tz = Math.floor(site / w)
    while (x !== tx || z !== tz) { x += Math.sign(tx - x); z += Math.sign(tz - z); liftFog(s, z * w + x, 1) }
    liftFog(s, site, G.radius)
  }
  mark(s, id, 'guideSent', C.diplomacy.gift.turns)
  const names = C.diplomacy.speakers
  ctx.log({
    kind: 'predecessor', text: `${names[p.id % names.length]} of ${p.name} sent a guide with your people. They were shown ${sites.length === 1 ? 'a stretch' : `${sites.length} stretches`} of good ground within ${G.reach} tiles of ${p.name}.`,
    why: cost > 0 ? `It cost ${cost} gold. A gift they still remember would have bought it.` : 'The gift they remember bought it.', tile: sites[0] ?? p.tile,
  })
  return sites
}

/** The settlements of the player's a Crew settlement could post a warden at: within reach, and
 *  with none posted. */
export function protectable(s: GameState, p: PredecessorSettlement): Settlement[] {
  return s.settlements.filter(st => st.owner === 0 && !st.occupied && !st.warden && dist(s.world.width, st.tile, p.tile) <= K().protection.reach)
}

/** Why a warden cannot be posted at a settlement, or null where one can. */
export function protectionProblem(s: GameState, p: PredecessorSettlement, st: Settlement | null, standing: number): string | null {
  if (!crewOn()) return 'Protection is not in this build yet.'
  if (!hasMet(s, crewParty(p.id))) return 'You have not met them yet.'
  const shut = crewShut(s, p)
  if (shut) return shut
  if (standing < C.diplomacy.crew.trustingAt) return 'They post a warden only with people they trust.'
  if (agreementsWith(s, crewParty(p.id)).some(a => a.term === 'protection')) return 'A warden of theirs is posted with you already.'
  if (!st) return `None of your settlements stands within ${K().protection.reach} tiles of them without a warden.`
  if (st.owner !== 0 || st.warden || dist(s.world.width, st.tile, p.tile) > K().protection.reach) return `${st.name} is too far from them, or has a warden already.`
  return null
}

/** They post a warden at a settlement of the player's, paid in their crop each turn. */
export function takeProtection(s: GameState, crew: number, settlement: number, standing: number, ctx: TurnContext) {
  const p = s.predecessors[crew]
  const st = s.settlements[settlement]
  if (!p) throw new Error('There is no one there to ask.')
  const problem = protectionProblem(s, p, st ?? null, standing)
  if (problem) throw new Error(problem)
  const P = K().protection
  const crop = p.teaches as GoodId
  agree(s, crewParty(p.id), 'protection', P.turns, { by: 'you', settlement: st.id, good: crop, amount: C.predecessors.storePerTurn, missed: 0 })
  st.warden = { crew: p.id, since: s.turn }
  ctx.log({
    kind: 'predecessor', text: `${p.name} have posted a warden at ${st.name}, for ${C.predecessors.storePerTurn} ${crop} a turn, for ${P.turns} turns.`,
    why: `With a warden among them its people resist ${P.resist} times as hard, and nobody rides against its ground. Unpaid ${P.unpaid} turns running, the warden goes home.`, settlement: st.id, tile: st.tile,
  })
}

function protections(s: GameState, ctx: TurnContext) {
  const d = ensureDiplomacy(s)
  const P = K().protection
  for (const a of [...d.agreements]) {
    if (a.term !== 'protection') continue
    const p = s.predecessors[Number(a.party.split(':')[1])]
    const st = a.settlement !== undefined ? s.settlements[a.settlement] : undefined
    const home = (text: string, why: string) => {
      d.agreements = d.agreements.filter(x => x.id !== a.id)
      if (st) { delete st.warden; ctx.log({ kind: 'predecessor', text, why, settlement: st.id, tile: st.tile }) }
    }
    if (!stands(p) || !st || st.owner !== 0) { home(`The warden at ${st?.name ?? 'your settlement'} has gone home.`, 'There is no one left to post one.'); continue }
    const n = a.amount ?? 0, g = a.good as GoodId
    if (st.stock[g] >= n) {
      st.stock[g] -= n
      const store = p.store ?? (p.store = {})
      store[g] = Math.min(C.predecessors.storeCap, (store[g] ?? 0) + n)
      a.missed = 0
      continue
    }
    a.missed = (a.missed ?? 0) + 1
    if (a.missed >= P.unpaid) home(`The warden from ${p.name} has left ${st.name}. Nobody had paid for ${P.unpaid} turns.`, `Protection is paid in ${g}, ${n} a turn, from the store of the settlement the warden stands at. It is not held against your good faith.`)
  }
  // a warden whose agreement has run its length, or fallen, goes home
  for (const st of s.settlements) {
    if (!st.warden) continue
    if (d.agreements.some(a => a.term === 'protection' && a.settlement === st.id)) continue
    delete st.warden
    if (st.owner === 0) ctx.log({ kind: 'predecessor', text: `The warden posted at ${st.name} has gone home.`, why: 'What was agreed has run its length. It can be agreed again from their sheet.', settlement: st.id, tile: st.tile })
  }
}

// ---- joining --------------------------------------------------------------------------------------

export interface Joining {
  met: number
  of: number
  all: boolean
  lines: { ok: boolean; text: string }[]
}

/** How long an agent must have lived with them before they would ask to join: a share of the
 *  game's length, so it is the same part of a small game and a large one. */
export function joiningAgentTurns(s: GameState): number {
  const turns = s.settings.turns || C.session.sizes[s.settings.size].turns
  return Math.round(turns * K().joining.agentShare)
}

/** The four things that must hold for a settlement to ask to join the player, each said as it
 *  stands, for its sheet to count ("3 of 4 met"). */
export function joining(s: GameState, p: PredecessorSettlement, standing: number): Joining {
  const J = K().joining
  const agentTurns = joiningAgentTurns(s)
  const lived = p.agent ? s.turn - (p.agentSince ?? s.turn) : 0
  const last = diplomacyOf(s).struck
  const since = last === null ? null : s.turn - last
  const lines = [
    { ok: standing >= J.standing, text: standing >= J.standing ? 'They stand well with you' : `Their standing with you is ${standing}. They would ask at ${J.standing}` },
    { ok: p.agent && lived >= agentTurns, text: !p.agent ? 'No agent of yours lives there' : lived >= agentTurns ? `Your agent has lived there ${lived} turns` : `Your agent has lived there ${lived} ${lived === 1 ? 'turn' : 'turns'} of ${agentTurns}` },
    { ok: p.alarm < J.alarm, text: p.alarm < J.alarm ? 'Their alarm is low' : 'Their alarm is too high: too much of their ground is worked or crowded' },
    { ok: since === null || since >= J.quiet, text: since === null ? 'You have taken nothing from the Crew' : since >= J.quiet ? `You have taken nothing from the Crew in ${J.quiet} turns` : `It is ${since} ${since === 1 ? 'turn' : 'turns'} since you last took from the Crew, and it wants ${J.quiet}` },
  ]
  const met = lines.filter(l => l.ok).length
  return { met, of: lines.length, all: met === lines.length, lines }
}

/** A settlement joins the player: its people of free standing, two of them masters of its crop, its
 *  hoard and its store with them, and its teaching kept for every colonist the player brings. The
 *  Company asks for more at once, because by its books they still owe. */
export function crewJoins(s: GameState, p: PredecessorSettlement, ctx: TurnContext): Settlement {
  const J = K().joining
  const agent = p.agent
  const people = newPeople(s, joiningPeople(p) + (agent ? 1 : 0))
  for (let i = 0; i < Math.min(J.masters, people.length); i++) { people[i].standing = 'master'; people[i].speciality = p.teaches }
  const name = p.name
  const h = hoardOf(p)
  // its wardens as they stood the day it joined: they are the player's units at the declaration
  const w = wardensOf(s, p)
  const st = becomeSettlement(s, p, people, 'joined')
  st.crewOf = { crew: p.id, how: 'joined', wardens: w.all, mounted: w.mounted, hardened: w.hardened }
  for (const q of s.predecessors) if (!q.gone && hasMet(s, crewParty(q.id))) remember(s, crewParty(q.id), `joined:${p.id}`, `${name} chose to join you`, C.war.fall.freed, C.war.fall.freedTurns)
  ctx.log({
    kind: 'growth', text: `${name} has joined you. ${people.length} of its people are yours, of free standing, ${Math.min(J.masters, people.length)} of them masters of ${p.teaches}${agent ? ', and your agent is home among them' : ''}. Its hoard came with it: ${h.cores} cores and ${h.attar} attar.`,
    why: 'They chose you, so nobody is bitter and no garrison is needed. Any colonist you bring there can still be taught its crop.', settlement: st.id, tile: st.tile,
  })
  // the Company asks for more at once
  if (!s.declaration?.declared) {
    if (!hasMet(s, COMPANY)) record(s, COMPANY).met = s.turn
    const sent = sendMessage(s, COMPANY, { kind: 'demand', what: 'joinDue', gold: J.gold })
    if (!sent) {
      s.company.charge = Math.min(1, s.company.charge + J.charge)
      ctx.log({ kind: 'company', party: COMPANY, text: `The Company has put ${Math.round(J.charge * 100)} points on its charge for ${name}: by its books, they still owe.`, why: 'It had word waiting for you already, and did not ask twice.' })
    }
  }
  return st
}

function askToJoin(s: GameState, standing: StandingOf) {
  for (const p of s.predecessors) {
    if (p.gone) continue
    const id = crewParty(p.id)
    if (!hasMet(s, id) || hasCard(s, id) || marked(s, id, 'joinAsked')) continue
    if (!joining(s, p, standing(s, id)).all) continue
    if (!s.settlements.some(x => x.owner === 0)) continue
    sendMessage(s, id, { kind: 'offer', what: 'join' })
  }
}

// ---- the turn -------------------------------------------------------------------------------------

/** The Crew's turn, after the predecessors' own: tribute paid, wardens paid or sent home, hostile
 *  settlements riding, a charter arming one, and a settlement asking to join. */
export function crewTurn(s: GameState, standing: StandingOf, ctx: TurnContext) {
  if (!crewOn()) return
  for (const p of s.predecessors) if (p.agent && p.agentSince === undefined) p.agentSince = s.turn
  tributes(s, ctx)
  protections(s, ctx)
  ride(s, standing, ctx)
  arming(s, standing, ctx)
  askToJoin(s, standing)
}

/** A unit that could learn at a settlement that joined: a colonist beside it or in it, not a debtor. */
export function learnerAt(s: GameState, p: PredecessorSettlement): Unit | undefined {
  return s.units.find(u => u.owner === 0 && u.kind === 'colonist' && !!u.colonist && u.colonist.standing !== 'debtor' && u.colonist.standing !== 'master' && dist(s.world.width, u.tile, p.tile) <= 1)
}
