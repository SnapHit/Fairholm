// The table: a deal built term by term, what each party makes of it, and what striking it does.
// Build brief "diplomacy and conquest" (docs/builds), section 7. Phase 2 of six.
//
// A deal has three lists: what the player gives, what the player asks, and what binds both. Every
// term has a worth in gold to the party across the table, and the party takes the deal when what it
// gets is worth at least what it gives times a factor that falls as its standing rises. Nothing is
// rolled and nothing is hidden: the table shows the balance, the party says what it makes of the
// deal as terms go on, and where one change would tip it, it names the change.
//
// The table is for the rival charters. The Crew's own terms and the Company's counter-offers are
// later phases, and until then neither sits at it.
//
// Everything that writes here is called from inside applyAction: by an action, or by a system in
// the turn.

import { settleAtTable } from './ultimatum'
import type { GameState, TurnContext, PartyId, Deal, Term, TermKind, Agreement, GoodId, Settlement, Charter, QueueItem, BuildingLine } from './state'
import { GOODS } from './state'
import type { System } from './turn'
import { C } from './constants'
import { sellPrice, buyPrice, isInputHere } from './market'
import { surplusRuleFor, syncWorkedTiles } from './settlement'
import { defaultJob, makeColonist } from './labour'
import { livesBy, pressures } from './rivals'
import { compass } from './autopilot'
import { isArmed, isHull, makeUnit, findPath } from './units'
import { neighbours8, isLand, dist } from './worldgen'
import {
  charterParty, partyOf, hasMet, recordOf, record, ensureDiplomacy, diplomacyOf, agree, inForce, agreementsWith,
  breakAgreement, bindsYou, AGREED, agreementName, remember,
} from './ledger'
import { partyInfo, standing, giftWeight } from './diplomacy'
import { goToWar, livingRivals, rivalView } from './between'
import { warOn, warWith, beginWar, endWar, concedes, settleOccupations, besidePoints, captured, companyCut, goneIfLast } from './war'

const W = () => C.diplomacy.table.worth
const T = () => C.diplomacy.table

export function emptyDeal(): Deal { return { give: [], ask: [], both: [] } }
export type Side = 'give' | 'ask' | 'both'

/** Where each kind of term can sit: what the player gives, what the player asks, or what binds both. */
export const TERM_SIDES: Record<TermKind, Side[]> = {
  line: ['both'], maps: ['both'], pact: ['both'], jointWar: ['both'], truce: ['both'],
  passage: ['give', 'ask'], purchase: ['give', 'ask'], goods: ['give', 'ask'], gold: ['give', 'ask'], tribute: ['give', 'ask'],
  recall: ['give', 'ask'], cede: ['give', 'ask'], agent: ['give'], pledge: ['ask'],
}

function charterOf(s: GameState, id: PartyId): Charter | null {
  const { kind, n } = partyOf(id)
  if (kind !== 'charter') return null
  const ch = s.charters[n]
  return ch && !ch.player ? ch : null
}
const mine = (s: GameState) => s.settlements.filter(x => x.owner === 0)
const theirs = (s: GameState, ch: Charter) => s.settlements.filter(x => x.owner === ch.id)
const popOf = (s: GameState, ch: Charter) => theirs(s, ch).reduce((a, st) => a + st.abstractPop, 0)
/** Which of the three temperaments a charter has: Harrow 0, Vane and Marlow 1, Sable 2. */
const temper = (ch: Charter) => (ch.id - 1) % C.rivals.count
const held = (s: GameState, g: GoodId) => mine(s).reduce((a, st) => a + st.stock[g], 0)

/** The most gold a rival can hand over now: its purse. */
export function purseOf(s: GameState, ch: Charter): number { return Math.floor(ch.gold) }
/** The most of a good a rival can send at once, and each turn under a purchase. It sends only what
 *  it lives by. */
export function canSend(s: GameState, ch: Charter, g: GoodId, aTurn = false): number {
  if (!livesBy(ch.id).includes(g)) return 0
  return Math.floor(popOf(s, ch) * (aTurn ? T().goods.perPopATurn : T().goods.perPop))
}

/** What a rival is short of, by what its settlements lack: read by an agent's report, and wanted at
 *  the table like the goods it always wants. */
export function shortOf(s: GameState, ch: Charter): GoodId {
  const own = theirs(s, ch)
  if (!own.some(st => st.buildings.smelter > 0)) return 'tooling'
  if (!own.some(st => st.buildings.linenWorks > 0)) return 'linen'
  if (ch.strength < 6) return 'arms'
  return C.diplomacy.rivalWants[temper(ch)][0]
}

function wants(s: GameState, ch: Charter, g: GoodId): boolean {
  return C.diplomacy.rivalWants[temper(ch)].includes(g) || shortOf(s, ch) === g
}

/** What a settlement is worth at the table: so much for each person in it, and its buildings at
 *  what they cost to raise. */
export function settlementWorth(st: Settlement): number {
  const people = st.owner === 0 ? st.colonists.length : Math.round(st.abstractPop)
  let v = people * W().cedePerson
  for (const line of Object.keys(st.buildings) as BuildingLine[]) {
    for (let tier = 1; tier <= st.buildings[line]; tier++) {
      const c = C.buildings.costs[tier]
      if (c) v += c.frame * W().frame + c.tooling * W().tooling
    }
  }
  return v
}

/** How many tiles each would learn of from an exchange of maps: what the player has seen since the
 *  last exchange, and the ground round the rival's settlements the player has not. */
export function mapsWorth(s: GameState, id: PartyId): { toThem: number; toYou: number } {
  const ch = charterOf(s, id)
  if (!ch) return { toThem: 0, toYou: 0 }
  let seen = 0
  for (const t of s.world.tiles) if (t.explored) seen++
  const w = s.world.width
  const own = theirs(s, ch)
  let unseen = 0
  for (let i = 0; i < s.world.tiles.length; i++) {
    if (s.world.tiles[i].explored) continue
    if (own.some(st => dist(w, st.tile, i) <= C.diplomacy.mapsRadius * 2)) unseen++
  }
  return { toThem: Math.min(W().mapsMost, Math.max(0, seen - recordOf(s, id).maps)) * W().map, toYou: Math.min(W().mapsMost, unseen) * W().map }
}

/** What a charter's own aim in a war is worth to it, in gold: the sum it means to be paid; a recall
 *  of the player's raiders, at what a recall is worth to it; the settlement it means to take, at the
 *  share of its worth that taking one already held would cost. Nothing where it only stands with a
 *  partner. */
function stake(s: GameState, ch: Charter): number {
  const aim = warWith(s, ch.id)?.theirAim
  if (!aim) return 0
  if (aim.kind === 'pay') return aim.gold
  if (aim.kind === 'raiding') return (temper(ch) === 2 ? W().recallSable : W().recall) * T().turns.recall
  if (aim.kind === 'take') { const st = s.settlements[aim.settlement]; return st && st.owner === 0 ? settlementWorth(st) * C.war.occupiedShare : 0 }
  return 0
}

/** What a truce is worth to a rival at war: what the war is costing it. So much for each armed unit
 *  the player fields beyond the war parties it can field itself; against, where it is the stronger. */
export function truceWorth(s: GameState, ch: Charter): number {
  // with the war meter: so much a point of it, the player's way up, and a point more for every
  // dozen turns the war has run, since a long war wearies whoever is in it (section 8)
  // A charter that began the war wants what it began it for: until the meter and the turns have
  // made that up, a bare truce costs the player what its aim is worth to it (DECISIONS.md 232)
  const w = warOn() ? warWith(s, ch.id) : null
  if (w) return (w.meter + Math.floor((s.turn - w.since) / T().wearyEvery)) * T().trucePoint - (w.by === 'them' ? stake(s, ch) : 0)
  const armed = s.units.filter(u => u.owner === 0 && isArmed(u.kind) && !isHull(u.kind)).length
  return (armed - Math.floor(ch.strength / T().strengthPerParty)) * T().trucePoint
}

/** Why a term cannot go on the table at all, in the party's words, or null where it can. */
export function termProblem(s: GameState, id: PartyId, t: Term, side: Side): string | null {
  const ch = charterOf(s, id)
  if (!C.flags.diplomacy || !C.flags.diplomacyTable) return 'The table is not in this build yet.'
  if (!ch || ch.fell || !theirs(s, ch).length) return 'There is no one there to deal with.'
  if (!hasMet(s, id)) return 'You have not met them yet.'
  if (!TERM_SIDES[t.kind].includes(side)) return 'That term does not go there.'
  const war = ch.relation === 'war'
  if (war && !['truce', 'gold', 'goods', 'tribute', 'cede', 'recall'].includes(t.kind)) return 'Not while we are at war. Peace first.'
  const has = (term: Agreement['term'], by?: Agreement['by']) => agreementsWith(s, id).some(a => a.term === term && (by === undefined || (a.by ?? 'both') === by || (a.by ?? 'both') === 'both'))
  const bound = side === 'give' ? 'you' : 'them'
  switch (t.kind) {
    case 'gold': {
      if (!t.amount || t.amount <= 0) return 'No gold named.'
      if (side === 'give' && t.amount > s.charters[0].gold) return 'There is not that much gold in your purse.'
      if (side === 'ask' && t.amount > purseOf(s, ch)) return `We have ${purseOf(s, ch)} gold to spare, no more.`
      return null
    }
    case 'tribute': {
      if (!t.amount || t.amount <= 0) return 'No gold named.'
      if (has('tribute')) return 'Gold already passes between us every turn.'
      if (side === 'ask' && t.amount > Math.floor(popOf(s, ch) * T().purse.income)) return `We could not find more than ${Math.floor(popOf(s, ch) * T().purse.income)} gold a turn.`
      return null
    }
    case 'goods': {
      if (!t.good || !t.amount || t.amount <= 0) return 'No goods named.'
      if (side === 'give' && held(s, t.good) < t.amount) return `Your stores do not hold ${t.amount} ${t.good}.`
      if (side === 'ask' && canSend(s, ch, t.good) < t.amount) return canSend(s, ch, t.good) > 0 ? `We can send ${canSend(s, ch, t.good)} ${t.good}, no more.` : `We have no ${t.good} to send.`
      return null
    }
    case 'purchase': {
      if (!t.good || !t.amount || t.amount <= 0 || !t.price || t.price <= 0) return 'No purchase named.'
      if (!C.market.goods[t.good].traded) return `Nobody trades in ${t.good}.`
      if (agreementsWith(s, id).some(a => a.term === 'purchase' && a.good === t.good)) return `We already have a standing purchase of ${t.good}.`
      if (side === 'ask' && canSend(s, ch, t.good, true) < t.amount) return canSend(s, ch, t.good, true) > 0 ? `We can send ${canSend(s, ch, t.good, true)} ${t.good} a turn, no more.` : `We have no ${t.good} to send.`
      return null
    }
    case 'line': return has('line') ? 'We have a line already.' : null
    case 'passage': return has('passage', bound) ? 'That passage is already agreed.' : null
    case 'recall': return has('recall', bound) ? 'That is already agreed.' : null
    case 'maps': { const m = mapsWorth(s, id); return m.toThem + m.toYou <= 0 ? 'Neither of us has anything new to show.' : null }
    case 'agent': {
      if (!C.flags.diplomacyAgents) return 'Agents with a charter are not in this build yet.'
      if (recordOf(s, id).agent) return 'Your agent lives with us already.'
      if (ch.relation !== 'peace') return 'Not while things stand as they do between us.'
      if (agentFrom(s, t.settlement) === null) return 'You have no colonist to spare for it.'
      return null
    }
    case 'pact': {
      if (has('pact')) return 'We have a pact already.'
      if (ch.relation !== 'peace') return 'Not while things stand as they do between us.'
      return null
    }
    case 'jointWar': {
      const x = t.against !== undefined ? s.charters[t.against] : undefined
      if (!x || x.player || x.id === ch.id || x.fell || !theirs(s, x).length) return 'No one is named to go to war with.'
      if (!hasMet(s, charterParty(x.id))) return 'You have not met them.'
      if (has('jointWar')) return 'We are at war together already.'
      const theyFight = atWarBetween(s, ch.id, x.id), youFight = x.relation === 'war'
      if (!theyFight && !youFight) return `Neither of us is at war with ${x.name}.`
      if (pactBetween(s, ch.id, x.id)) return `We have a pact with ${x.name}. We will not fight them.`
      return null
    }
    case 'truce': return war ? null : 'We are not at war.'
    case 'cede': {
      const st = t.settlement !== undefined ? s.settlements[t.settlement] : undefined
      if (!st) return 'No settlement named.'
      if (side === 'give') {
        if (st.owner !== 0) return 'That is not yours to give.'
        if (st.tile === s.charters[0].landing || mine(s).length < 2) return 'You cannot hand over your first settlement.'
        if (st.occupied && st.occupied.by !== ch.id) return 'Someone else holds it.'
        return null
      }
      if (st.owner !== ch.id) return 'That is not ours to give.'
      // one the player holds already is theirs to ask for, whatever else
      if (warOn() && st.occupied?.by === 0) return null
      if (theirs(s, ch).length < 2) return 'It is the last we hold here. We will not hand it over.'
      if (!st.seen) return 'Your people have never seen it.'
      return null
    }
    case 'pledge': {
      if (has('pledge')) return 'Our ships are pledged to you already.'
      if (s.declaration?.declared) return 'You have declared already. It is too late to pledge.'
      return null
    }
  }
  return null
}

/** The settlement an agent would leave, and which of its people: the one named, or the biggest, and
 *  the one on the least work who is not a master. Null where nobody can be spared. */
export function agentFrom(s: GameState, settlement?: number): { st: Settlement; index: number } | null {
  const named = settlement !== undefined ? s.settlements[settlement] : undefined
  const from = named && named.owner === 0 ? [named] : mine(s).slice().sort((a, b) => b.colonists.length - a.colonists.length)
  for (const st of from) {
    if (st.colonists.length < 2) continue
    let best = -1
    for (let i = 0; i < st.colonists.length; i++) {
      const c = st.colonists[i]
      if (c.standing === 'master') continue
      if (best < 0 || (c.job.kind === 'idle' && st.colonists[best].job.kind !== 'idle')) best = i
    }
    if (best >= 0) return { st, index: best }
  }
  return null
}

function atWarBetween(s: GameState, a: number, b: number): boolean {
  return diplomacyOf(s).between.some(d => d.term === 'war' && ((d.a === a && d.b === b) || (d.a === b && d.b === a)))
}
function pactBetween(s: GameState, a: number, b: number): boolean {
  return diplomacyOf(s).between.some(d => d.term === 'pact' && ((d.a === a && d.b === b) || (d.a === b && d.b === a)))
}

/** How long a term runs, in turns, or null for one done once or one with no end of its own. */
export function termTurns(t: Term): number | null {
  const L = T().turns
  switch (t.kind) {
    case 'line': return t.turns ?? L.line
    case 'passage': return t.turns ?? L.passage
    case 'purchase': return t.turns ?? L.purchase
    case 'tribute': return t.turns ?? L.tribute
    case 'recall': return t.turns ?? L.recall
    case 'pact': return t.turns ?? L.pact
    case 'truce': return t.turns ?? L.truce
    default: return null
  }
}

/** What one term is worth to the party across the table: what it gets by it and what it gives by
 *  it, in gold. Section 7's starting worths, each about what the term costs the giver. A party's
 *  temperament is in the numbers the brief gives it by name (a line to Harrow, a contract to Vane
 *  and Marlow, a recall to Sable), and doubles what else it is moved by: for Harrow, passage and a
 *  settlement, which are ground. */
export function termWorth(s: GameState, id: PartyId, t: Term, side: Side): { gets: number; gives: number } {
  const ch = charterOf(s, id)
  if (!ch) return { gets: 0, gives: 0 }
  const k = temper(ch)
  const turns = termTurns(t) ?? 0
  const ground = k === 0 ? C.diplomacy.moved : 1
  const to = (v: number) => side === 'give' ? { gets: v, gives: 0 } : { gets: 0, gives: v }
  switch (t.kind) {
    case 'gold': return side === 'ask' && conceded(s, ch, t) ? { gets: 0, gives: 0 } : to(t.amount ?? 0)
    case 'tribute': return to((t.amount ?? 0) * turns)
    case 'goods': {
      const g = t.good!, n = t.amount ?? 0
      return side === 'give' ? { gets: n * sellPrice(s, g) * (wants(s, ch, g) ? W().wanted : 1), gives: 0 } : { gets: 0, gives: n * sellPrice(s, g) }
    }
    case 'purchase': {
      const g = t.good!, n = (t.amount ?? 0) * turns, contract = k === 1 ? W().contract * turns : 0
      // they buy: the goods are theirs and the gold is gone; they sell: the other way about
      return side === 'give'
        ? { gets: n * sellPrice(s, g) * (wants(s, ch, g) ? W().wanted : 1) + contract, gives: n * (t.price ?? 0) }
        : { gets: n * (t.price ?? 0) + contract, gives: n * sellPrice(s, g) }
    }
    case 'line': return { gets: (k === 0 ? W().lineHarrow : W().line) * turns, gives: W().line * turns }
    case 'passage': return to(W().passage * turns * ground)
    case 'recall': {
      // conceded with the war, where ending their raiding is what the player went to war for
      if (side === 'ask' && conceded(s, ch, t)) return { gets: 0, gives: 0 }
      return to((k === 2 ? W().recallSable : W().recall) * turns)
    }
    case 'maps': { const m = mapsWorth(s, id); return { gets: m.toThem, gives: m.toYou } }
    case 'agent': return { gets: W().agent, gives: 0 }
    case 'pact': return { gets: W().pact * turns * mine(s).length, gives: W().pact * turns * theirs(s, ch).length }
    case 'jointWar': {
      // worth the war meter it adds, so much a point (section 8): the player's soldiers to a charter
      // already at war with the one named, or that charter's war parties to the player
      const theyFight = t.against !== undefined && atWarBetween(s, ch.id, t.against)
      const v = W().jointWarPoint * besidePoints(s, ch.id, theyFight ? 'you' : 'them')
      return theyFight ? { gets: v, gives: 0 } : { gets: 0, gives: v }
    }
    case 'truce': {
      const v = truceWorth(s, ch)
      // they make peace on the player's terms once the aim is met or the meter has reached its mark
      if (warOn() && concedes(s, ch.id)) return { gets: Math.max(0, v), gives: 0 }
      return v >= 0 ? { gets: v, gives: 0 } : { gets: 0, gives: -v }
    }
    case 'cede': {
      const st = t.settlement !== undefined ? s.settlements[t.settlement] : undefined
      if (!st) return to(0)
      if (side === 'ask' && warOn()) {
        // what the player went to war for, conceded with the war; and one the player holds already
        // costs them a share of its worth, most of the loss being taken
        if (conceded(s, ch, t)) return { gets: 0, gives: 0 }
        if (st.occupied?.by === 0) return { gets: 0, gives: settlementWorth(st) * ground * C.war.occupiedShare }
      }
      return to(settlementWorth(st) * ground)
    }
    case 'pledge': return { gets: 0, gives: W().pledge }
  }
}

/** Whether a term the player asks is what the player went to war for, at a time the charter makes
 *  peace on the player's terms: such a term costs them nothing more, the war having cost it already. */
function conceded(s: GameState, ch: Charter, t: Term): boolean {
  if (!warOn() || !concedes(s, ch.id)) return false
  const aim = warWith(s, ch.id)?.aim
  if (!aim) return false
  if (t.kind === 'cede') {
    const st = t.settlement !== undefined ? s.settlements[t.settlement] : undefined
    if (!st || st.owner !== ch.id) return false
    if (aim.kind === 'take') return aim.settlement === st.id
    if (aim.kind === 'coast') { const home = s.settlements[aim.settlement]; return !!home && dist(s.world.width, st.tile, home.tile) <= C.war.aims.coastRadius }
    return false
  }
  if (t.kind === 'gold') return aim.kind === 'pay' && (t.amount ?? 0) <= aim.gold
  if (t.kind === 'recall') return aim.kind === 'raiding'
  return false
}

/** Whether a deal gives a charter at war what it went to war for: then it makes peace, and hands
 *  back what it holds, without being paid for either. */
function yields(s: GameState, ch: Charter, deal: Deal): boolean {
  const aim = warOn() ? warWith(s, ch.id)?.theirAim : null
  if (!aim) return false
  if (aim.kind === 'pay') {
    const gold = deal.give.filter(t => t.kind === 'gold').reduce((a, t) => a + (t.amount ?? 0), 0)
    return gold >= aim.gold || (gold > 0 && gold >= Math.floor(s.charters[0].gold / 10) * 10)
  }
  if (aim.kind === 'raiding') return deal.give.some(t => t.kind === 'recall') || agreementsWith(s, charterParty(ch.id)).some(a => a.term === 'recall' && a.by !== 'them')
  if (aim.kind === 'take') { const st = s.settlements[aim.settlement]; return !!st && (st.owner === ch.id || deal.give.some(t => t.kind === 'cede' && t.settlement === st.id)) }
  return false
}

/** What a truce settles that its terms do not name: a settlement held for the peace goes back to
 *  whose it is unless the deal hands it over. To a charter, getting one back is worth the rest of
 *  what losing it would have cost; giving one back costs it the same. */
export function handedBack(s: GameState, id: PartyId, deal: Deal): { gets: number; gives: number; toThem: Settlement[]; toYou: Settlement[] } {
  const ch = charterOf(s, id)
  const out = { gets: 0, gives: 0, toThem: [] as Settlement[], toYou: [] as Settlement[] }
  if (!ch || !warOn() || !deal.both.some(t => t.kind === 'truce')) return out
  const ground = temper(ch) === 0 ? C.diplomacy.moved : 1
  const rest = 1 - C.war.occupiedShare
  const named = (side: 'give' | 'ask') => deal[side].filter(t => t.kind === 'cede').map(t => t.settlement)
  for (const st of s.settlements) {
    if (st.owner === ch.id && st.occupied?.by === 0 && !named('ask').includes(st.id)) { out.toThem.push(st); out.gets += settlementWorth(st) * ground * rest }
    if (st.owner === 0 && st.occupied?.by === ch.id && !named('give').includes(st.id)) { out.toYou.push(st); out.gives += settlementWorth(st) * rest }
  }
  return out
}

/** The factor a party wants over an even deal: 1.2 less 0.03 for each point of standing, and a
 *  tenth less with an agent of the player's living there. */
export function acceptanceFactor(s: GameState, id: PartyId): number {
  const f = T().factor
  return Math.max(f.least, f.base - f.perStanding * standing(s, id) - (recordOf(s, id).agent ? f.agent : 0))
}

export interface Weighing {
  gets: number
  gives: number
  factor: number
  /** What it would have to get to say yes. */
  need: number
  /** The first term that cannot be on the table at all, and why. */
  problem: { side: Side; index: number; words: string } | null
  empty: boolean
  ok: boolean
}

const SIDES: Side[] = ['give', 'ask', 'both']
function eachTerm(deal: Deal, f: (t: Term, side: Side, index: number) => void) {
  for (const side of SIDES) deal[side].forEach((t, i) => f(t, side, i))
}

/** What a party makes of a deal: what it gets, what it gives, and whether that is enough. */
export function weigh(s: GameState, id: PartyId, deal: Deal): Weighing {
  let gets = 0, gives = 0
  let problem: Weighing['problem'] = null
  let n = 0
  eachTerm(deal, (t, side, index) => {
    n++
    const words = termProblem(s, id, t, side)
    if (words && !problem) problem = { side, index, words }
    const w = termWorth(s, id, t, side)
    gets += w.gets
    gives += w.gives
  })
  // gold and goods on one side must be there to give, taken together as well as term by term
  if (!problem) {
    const ch = charterOf(s, id)
    const gold = deal.give.filter(t => t.kind === 'gold').reduce((a, t) => a + (t.amount ?? 0), 0)
    if (gold > s.charters[0].gold) problem = { side: 'give', index: deal.give.findIndex(t => t.kind === 'gold'), words: 'There is not that much gold in your purse.' }
    const asked = deal.ask.filter(t => t.kind === 'gold').reduce((a, t) => a + (t.amount ?? 0), 0)
    if (!problem && ch && asked > purseOf(s, ch)) problem = { side: 'ask', index: deal.ask.findIndex(t => t.kind === 'gold'), words: `We have ${purseOf(s, ch)} gold to spare, no more.` }
  }
  // at war, with a truce on the table: what is held for the peace and not named goes back, and a
  // charter given what it went to war for wants nothing more for the peace or for what it hands back
  const war = charterOf(s, id)
  if (war && warOn() && deal.both.some(t => t.kind === 'truce')) {
    const back = handedBack(s, id, deal)
    const given = yields(s, war, deal)
    gets += back.gets
    if (!given) gives += back.gives
    else if (!concedes(s, war.id)) { const v = truceWorth(s, war); if (v < 0) gives += v }
  }
  const factor = acceptanceFactor(s, id)
  const need = gives * factor
  const empty = n === 0
  return { gets, gives, factor, need, problem, empty, ok: !empty && !problem && gets + 1e-9 >= need }
}

/** The one change that would tip a deal the party will not take as it stands. */
export interface Tip {
  /** What the party says about it, and the label of the one tap. */
  words: string
  label: string
  deal: Deal
}

const copy = (d: Deal): Deal => ({ give: d.give.map(t => ({ ...t })), ask: d.ask.map(t => ({ ...t })), both: d.both.map(t => ({ ...t })) })

/** A term in a few words, as the table lists it and the party names it: "the pledge", "20 linen a
 *  turn". `whose` words it from the player's side of the table. */
export function termName(s: GameState, t: Term, side: Side): string {
  const yours = side === 'give'
  switch (t.kind) {
    case 'gold': return `${t.amount} gold`
    case 'tribute': return `${t.amount} gold a turn`
    case 'goods': return `${t.amount} ${t.good}`
    case 'purchase': return `${t.amount} ${t.good} a turn at ${t.price} gold`
    case 'line': return 'the line'
    case 'passage': return yours ? 'passage across your ground' : 'passage across their ground'
    case 'recall': return yours ? 'your raiders kept home' : 'their raiders kept home'
    case 'maps': return 'the maps'
    case 'agent': return 'your agent'
    case 'pact': return 'the defence pact'
    case 'jointWar': return `the war with ${t.against !== undefined ? s.charters[t.against]?.name ?? 'them' : 'them'}`
    case 'truce': return 'the truce'
    case 'cede': return t.settlement !== undefined ? s.settlements[t.settlement]?.name ?? 'the settlement' : 'the settlement'
    case 'pledge': return 'the pledge'
  }
}

/** Where a deal falls short, the one change that would tip it: take out the one thing asked that
 *  they will not give, or add gold, or goods they want, to what is given. Null where the deal
 *  stands, or where no one change would do. */
export function tip(s: GameState, id: PartyId, deal: Deal): Tip | null {
  const w = weigh(s, id, deal)
  if (w.ok || w.empty) return null
  if (w.problem) {
    const d = copy(deal)
    const gone = d[w.problem.side].splice(w.problem.index, 1)[0]
    return { words: w.problem.words, label: `Take out ${termName(s, gone, w.problem.side)}`, deal: d }
  }
  const short = Math.ceil(w.need - w.gets)
  // a little gold, where the purse has it and it is the smaller change
  const step = T().steps.gold
  const gold = Math.ceil(short / step) * step
  const alreadyGold = deal.give.filter(t => t.kind === 'gold').reduce((a, t) => a + (t.amount ?? 0), 0)
  const canPay = gold + alreadyGold <= s.charters[0].gold
  // the one thing asked whose going would be enough, the least of them
  let best: { side: Side; index: number; gives: number } | null = null
  for (const side of ['ask', 'both'] as Side[]) deal[side].forEach((t, index) => {
    const d = copy(deal)
    d[side].splice(index, 1)
    const after = weigh(s, id, d)
    if (!after.ok) return
    const gives = termWorth(s, id, t, side).gives
    if (!best || gives < best.gives) best = { side, index, gives }
  })
  // a little gold is the smaller change; more than a little, and what was asked comes out instead
  const cheap = canPay && gold <= step * 3
  if (best && !cheap) {
    const b = best as { side: Side; index: number; gives: number }
    const d = copy(deal)
    const gone = d[b.side].splice(b.index, 1)[0]
    const name = termName(s, gone, b.side)
    return { words: `Not ${name}. Not yet. The rest we'd take.`, label: `Take out ${name}`, deal: d }
  }
  // nothing given and nothing shared: there is no deal yet to tip
  if (w.gets <= 0) return null
  if (canPay) {
    const d = copy(deal)
    const at = d.give.findIndex(t => t.kind === 'gold')
    if (at >= 0) d.give[at].amount = (d.give[at].amount ?? 0) + gold
    else d.give.push({ kind: 'gold', amount: gold })
    if (weigh(s, id, d).ok) return { words: gold <= step * 3 ? `Nearly. Add ${gold} gold and we have a deal.` : `Not as it stands. With ${gold} gold more from you, we have a deal.`, label: `Add ${gold} gold`, deal: d }
  }
  // goods they want, from the stores
  const ch = charterOf(s, id)
  if (ch) for (const g of GOODS) {
    if (!wants(s, ch, g) || deal.give.some(t => t.kind === 'goods' && t.good === g)) continue
    const each = sellPrice(s, g) * W().wanted
    const n = Math.ceil(short / each / T().steps.goods) * T().steps.goods
    if (n <= 0 || held(s, g) < n) continue
    const d = copy(deal)
    d.give.push({ kind: 'goods', good: g, amount: n })
    if (weigh(s, id, d).ok) return { words: `Nearly. Add ${n} ${g} and we have a deal.`, label: `Add ${n} ${g}`, deal: d }
  }
  return null
}

/** What the party says as terms go on (mockup 4: the face answers). */
export function reply(s: GameState, id: PartyId, deal: Deal): string {
  const w = weigh(s, id, deal)
  if (w.empty) return 'What did you have in mind?'
  if (w.problem) return w.problem.words
  if (w.ok) {
    if (w.gives === 0) return w.gets > 0 ? "That costs us nothing. We'd take it." : "We'd take that."
    return w.gets >= w.need * 1.5 ? "You're generous. Agreed, if you mean it." : "We'd take that."
  }
  const t = tip(s, id, deal)
  if (t) return t.words
  if (w.gets === 0) return 'And what do we get?'
  return 'That asks more of us than it gives. Not on these terms.'
}

/** Where the balance sits, from nought (nothing for them) through a half (just enough) to one
 *  (twice what they would need), for the table's meter. */
export function balance(w: Weighing): number {
  if (w.empty) return 0.5
  if (w.need <= 0) return w.gets > 0 ? 1 : 0.5
  return Math.max(0, Math.min(1, w.gets / w.need / 2))
}

// ---- what a deal is worth to the player ---------------------------------------------------------

/** What a deal is worth to the player, in gold, as the machine players and the offer cards reckon
 *  it: what comes in less what goes out, at the Company's prices net of its charge, and a term
 *  that stays in force counted at the standing it brings. Not shown as a verdict: a player weighs
 *  a deal for themselves. */
export function worthToYou(s: GameState, id: PartyId, deal: Deal): number {
  const ch = charterOf(s, id)
  if (!ch) return 0
  const net = 1 - s.company.charge
  let v = 0, lasting = false
  eachTerm(deal, (t, side) => {
    const turns = termTurns(t) ?? 0
    const sign = side === 'give' ? -1 : 1
    if (turns > 0 || t.kind === 'agent' || t.kind === 'pledge') lasting = true
    switch (t.kind) {
      case 'gold': v += sign * (t.amount ?? 0); break
      case 'tribute': v += sign * (t.amount ?? 0) * turns; break
      case 'goods': v += side === 'give' ? -(t.amount ?? 0) * sellPrice(s, t.good!) * net : (t.amount ?? 0) * sellPrice(s, t.good!); break
      case 'purchase': v += (t.amount ?? 0) * turns * (side === 'give' ? (t.price ?? 0) - sellPrice(s, t.good!) * net : buyPrice(s, t.good!) - (t.price ?? 0)); break
      case 'passage': v += sign * W().passage * turns; break
      case 'recall': v += side === 'give' ? (s.units.some(u => u.owner === 0 && u.kind === 'raider') ? -W().recall * turns : 0) : W().recall * turns; break
      case 'maps': v += mapsWorth(s, id).toYou; break
      case 'agent': v -= W().cedePerson - W().agent; break
      case 'pact': v += W().pact * turns * (theirs(s, ch).length - mine(s).length); break
      case 'jointWar': v += t.against !== undefined && s.charters[t.against]?.relation === 'war' ? W().jointWarPoint * W().jointWarPoints : -W().jointWarPoint * W().jointWarPoints * 2; break
      case 'truce': v += Math.max(W().jointWarPoint * W().jointWarPoints, -truceWorth(s, ch)); break
      case 'cede': { const st = t.settlement !== undefined ? s.settlements[t.settlement] : undefined; v += sign * (st ? settlementWorth(st) : 0); break }
      case 'pledge': v += W().pledge; break
      case 'line': break
    }
  })
  return v + (lasting ? T().goodwill : 0)
}

// ---- striking a deal --------------------------------------------------------------------------------

/** Take goods out of the player's stores, the fullest first. */
function takeGoods(s: GameState, g: GoodId, amount: number) {
  let left = amount
  for (const st of mine(s).slice().sort((a, b) => b.stock[g] - a.stock[g])) {
    const n = Math.min(left, st.stock[g])
    st.stock[g] -= n
    left -= n
    if (left <= 0) break
  }
}

/** Where what a rival sends comes ashore: the first settlement, or the biggest. */
function receiving(s: GameState): Settlement | null {
  const own = mine(s)
  return own.find(st => st.tile === s.charters[0].landing) ?? own.slice().sort((a, b) => b.colonists.length - a.colonists.length)[0] ?? null
}

/** Lift the fog round a tile. */
function liftFog(s: GameState, tile: number, radius: number) {
  const w = s.world.width, h = s.world.height
  const x0 = tile % w, z0 = Math.floor(tile / w)
  for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
    const x = x0 + dx, z = z0 + dz
    if (x < 0 || z < 0 || x >= w || z >= h) continue
    s.world.tiles[z * w + x].explored = true
  }
}

/** A settlement handed over by treaty. To the player: its people come with it, one colonist of
 *  free standing for every two of its abstract people, and it is the player's from now. To a rival:
 *  the colonists become its abstract people, and anyone under arms there walks home. */
function handOver(s: GameState, st: Settlement, to: number) {
  const from = st.owner
  // whoever held it for the peace holds it no longer: it is handed over for good
  if (st.occupied) {
    if (to !== 0) s.units = s.units.filter(u => !(u.owner === st.occupied!.by && u.owner !== 0 && u.tile === st.tile))
    delete st.occupied
    const d = ensureDiplomacy(s)
    d.falls = d.falls.filter(f => f !== st.id)
  }
  delete st.hold
  delete st.bitter
  if (to === 0) {
    const n = Math.max(1, Math.floor(st.abstractPop / T().cedePeople))
    st.colonists = []
    for (let i = 0; i < n; i++) st.colonists.push(makeColonist(s, 'free'))
    st.abstractPop = 0
    st.seen = null
    st.orders.reviewed = false
  } else {
    st.abstractPop = Math.max(1, st.colonists.length)
    st.colonists = []
    st.buildQueue = []
    st.building = null
    st.education = null
    st.conditions = {}
    st.seen = { turn: s.turn, pop: st.abstractPop, buildings: { ...st.buildings } }
    const home = mine(s).find(x => x !== st)
    for (const u of s.units) if (u.owner === 0 && u.tile === st.tile && !isHull(u.kind) && home) { u.order = { kind: 'goto', tile: home.tile }; u.path = [] }
  }
  st.owner = to
  for (const t of s.world.tiles) if (t.worked === st.id) { t.owner = to; if (to !== 0) t.worked = null }
  for (const n of neighbours8(s.world.width, s.world.height, st.tile)) if (s.world.tiles[n].owner === from) s.world.tiles[n].owner = to
  s.world.tiles[st.tile].owner = to
  syncWorkedTiles(s)
}

/** Strike a deal the party will take: everything done once is done, and everything that lasts is
 *  an agreement in force from now. Throws, with the party's words, where it will not. */
export function strike(s: GameState, id: PartyId, deal: Deal, ctx: TurnContext, theirOffer = false) {
  const w = weigh(s, id, deal)
  if (w.empty) throw new Error('There is nothing on the table.')
  if (w.problem) throw new Error(w.problem.words)
  // what they offered themselves, they stand by
  if (!w.ok && !theirOffer) throw new Error(reply(s, id, deal))
  const ch = charterOf(s, id)!
  const info = partyInfo(s, id)!
  const you = s.charters[0]
  const done: string[] = []
  // any deal struck is the deal the goal asked for: two hundred tiles of map and twenty gold were not one,
  // since nothing about them lasts, and the goal stood for twenty seven turns more (decision 354)
  you.unlocked.dealt = true
  // and one worth more to them than they would have said yes for is remembered for it, as a gift is: what
  // was handed over past that, and not what was promised, which counts for itself while it is in force
  let handed = 0
  eachTerm(deal, (t, side) => { if (side !== 'ask' && (t.kind === 'gold' || t.kind === 'goods' || t.kind === 'maps')) handed += termWorth(s, id, t, side).gets })
  const over = theirOffer ? 0 : giftWeight(s, id, Math.min(handed, w.gets - w.need))
  if (over >= 1) { remember(s, id, 'generous', 'A deal better than they would have asked', over, C.diplomacy.gift.turns, 'gift'); record(s, id).gifts.push(s.turn) }
  const hb = handedBack(s, id, deal)
  const handedBackNames = [...hb.toYou.map(st => `${st.name} comes back to you`), ...hb.toThem.map(st => `${st.name} goes back to them`)]
  eachTerm(deal, (t, side) => {
    const turns = termTurns(t) ?? 0
    const by = side === 'both' ? 'both' as const : side === 'give' ? 'you' as const : 'them' as const
    switch (t.kind) {
      case 'gold': {
        const n = t.amount ?? 0
        if (side === 'give') { you.gold -= n; ch.gold += n } else { you.gold += n; ch.gold = Math.max(0, ch.gold - n) }
        done.push(side === 'give' ? `you paid ${n} gold` : `they paid ${n} gold`)
        break
      }
      case 'goods': {
        const g = t.good!, n = t.amount ?? 0
        if (side === 'give') takeGoods(s, g, n)
        else { const to = receiving(s); if (to) to.stock[g] += n }
        done.push(side === 'give' ? `you sent ${n} ${g}` : `they sent ${n} ${g}`)
        break
      }
      case 'purchase': agree(s, id, 'purchase', turns, { by, good: t.good, amount: t.amount, price: t.price, missed: 0 }); done.push(side === 'give' ? `they buy ${t.amount} ${t.good} a turn at ${t.price} gold for ${turns} turns` : `they sell you ${t.amount} ${t.good} a turn at ${t.price} gold for ${turns} turns`); break
      case 'tribute': agree(s, id, 'tribute', turns, { by, amount: t.amount, missed: 0 }); done.push(side === 'give' ? `you pay ${t.amount} gold a turn for ${turns} turns` : `they pay ${t.amount} gold a turn for ${turns} turns`); break
      case 'line': agree(s, id, 'line', turns); done.push(`a line for ${turns} turns`); break
      case 'passage': agree(s, id, 'passage', turns, { by }); done.push(side === 'give' ? `passage across your ground for ${turns} turns` : `passage across their ground for ${turns} turns`); break
      case 'recall': {
        agree(s, id, 'recall', turns, { by })
        if (side === 'ask') s.units = s.units.filter(u => !(u.owner === ch.id && u.kind === 'raider'))
        done.push(side === 'give' ? `your raiders kept out of their waters for ${turns} turns` : `their raiders kept out of yours for ${turns} turns`)
        break
      }
      case 'maps': {
        for (const st of theirs(s, ch)) {
          liftFog(s, st.tile, C.diplomacy.mapsRadius * 2)
          if (!st.seen || st.seen.turn < s.turn - 1) st.seen = { turn: s.turn - 1, pop: st.abstractPop, buildings: { ...st.buildings } }
        }
        let seen = 0
        for (const tile of s.world.tiles) if (tile.explored) seen++
        record(s, id).maps = seen
        done.push('maps exchanged')
        break
      }
      case 'agent': {
        const from = agentFrom(s, t.settlement)!
        const col = from.st.colonists.splice(from.index, 1)[0]
        col.job = { kind: 'idle' }
        syncWorkedTiles(s)
        record(s, id).agent = { colonist: col, since: s.turn }
        agree(s, id, 'agent', 0, { by: 'you', open: true })
        done.push(`a colonist from ${from.st.name} lives with them as your agent`)
        break
      }
      case 'pact': agree(s, id, 'pact', turns); done.push(`a defence pact for ${turns} turns`); break
      case 'jointWar': {
        const x = s.charters[t.against!]
        agree(s, id, 'jointWar', 0, { against: x.id, open: true })
        if (x.relation !== 'war') {
          x.relation = 'war'
          if (warOn()) beginWar(s, x.id, 'you')
          record(s, charterParty(x.id)).warned = null
          ctx.log({ kind: 'war', text: `You are at war with ${x.name}, beside ${ch.name}.`, why: 'A joint war is a declaration.' })
        }
        goToWar(s, ch.id, x.id, ctx)
        done.push(`war together against ${x.name}`)
        break
      }
      case 'truce': {
        ch.relation = 'peace'
        record(s, id).warned = null
        delete record(s, id).marks['attacked']
        agree(s, id, 'truce', turns)
        // their war parties go home
        s.units = s.units.filter(u => !(u.owner === ch.id && isArmed(u.kind)))
        // and a war fought beside someone else against them is over
        ensureDiplomacy(s).agreements = diplomacyOf(s).agreements.filter(a => !(a.term === 'jointWar' && a.against === ch.id))
        // what was held for the peace and not handed over in the terms goes back, and the war is done
        if (warOn()) { settleOccupations(s, ch.id, ctx); endWar(s, ch.id); delete record(s, id).marks['peaceAsked'] }
        done.push(`a truce for ${turns} turns`)
        break
      }
      case 'cede': {
        const st = s.settlements[t.settlement!]
        // one the player took by force and held for the peace is kept as any kept settlement is:
        // its people bitter, the taking counted, and the Company's cut due (DECISIONS.md 232)
        const taken = warOn() && side === 'ask' && st.occupied?.by === 0
        handOver(s, st, side === 'give' ? ch.id : 0)
        if (taken) {
          // put to work as anyone kept is, so nobody starves on the first turn of the peace
          for (const c of st.colonists) { c.job = defaultJob(s, st); syncWorkedTiles(s) }
          st.bitter = { until: s.turn + C.war.fall.bitterTurns, from: ch.id, idle: 0 }
          captured(s)
          companyCut(s, st, ctx)
        }
        done.push(side === 'give' ? `${st.name} is theirs` : taken ? `${st.name} is yours, its people bitter for ${C.war.fall.bitterTurns} turns` : `${st.name} is yours`)
        break
      }
      case 'pledge': agree(s, id, 'pledge', 0, { by: 'them', open: true }); done.push('their ships are pledged to you when you declare'); break
    }
  })
  const back = handedBackNames
  ctx.log({
    kind: 'rival', text: `${theirOffer ? `You took ${info.name}'s offer` : `${info.name} agreed`}: ${[...done, ...back].join('; ')}.`,
    why: `They take a deal when what they get is worth at least ${w.factor.toFixed(2)} times what they give. That falls as their standing with you rises.`, tile: info.place ?? undefined,
  })
  // an ultimatum of theirs that was waiting is settled by a deal worth what it asked (section 7)
  settleAtTable(s, id, w.gets, w.gives, ctx)
  if (warOn()) goneIfLast(s, ch.id, ctx)
}

// ---- keeping and breaking -----------------------------------------------------------------------

/** Bring an agent home: a colonist beside the settlement it lived in, walking to the player's
 *  nearest. Not a break: the colonist was always the player's. */
export function agentHome(s: GameState, id: PartyId, ctx: TurnContext | null, why: string) {
  const r = record(s, id)
  const ch = charterOf(s, id)
  if (!r.agent) return
  const col = r.agent.colonist
  r.agent = null
  const d = ensureDiplomacy(s)
  d.agreements = d.agreements.filter(a => !(a.party === id && a.term === 'agent'))
  const own = mine(s)
  if (!own.length) return
  const w = s.world.width
  const their = ch ? theirs(s, ch)[0] : undefined
  const start = their ? neighbours8(w, s.world.height, their.tile).find(n => isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain' && !s.settlements.some(x => x.tile === n)) : undefined
  const home = own.reduce((a, b) => dist(w, a.tile, start ?? a.tile) <= dist(w, b.tile, start ?? a.tile) ? a : b)
  const u = makeUnit(s, 0, 'colonist', start ?? home.tile, col)
  // where no road leads home, the agent comes back by sea and steps ashore at home
  if (start !== undefined && !findPath(s, u, start, home.tile)) u.tile = home.tile
  if (u.tile === home.tile) { col.job = { kind: 'idle' }; home.colonists.push(col) }
  else { u.order = { kind: 'goto', tile: home.tile }; s.units.push(u) }
  if (ctx && ch) ctx.log({ kind: 'rival', text: `Your agent with ${ch.name} is on the way home to ${home.name}.`, why, tile: start ?? home.tile })
}

/** End an agreement before its time. Where it bound the player that is a break: its party
 *  remembers, and so does everyone, through good faith. An agent called home, or a party let off
 *  what only it was bound to, is not. */
export function endAgreement(s: GameState, agreementId: number, ctx: TurnContext) {
  const a = diplomacyOf(s).agreements.find(x => x.id === agreementId)
  if (!a) throw new Error('That agreement is no longer in force.')
  const info = partyInfo(s, a.party)
  const who = info?.name ?? 'them'
  if (a.term === 'agent') { agentHome(s, a.party, ctx, 'You called your agent home. That breaks nothing.'); return }
  if (!bindsYou(a)) {
    const d = ensureDiplomacy(s)
    d.agreements = d.agreements.filter(x => x.id !== a.id)
    ctx.log({ kind: 'rival', text: `You let ${who} off ${agreementName(a)}.`, why: 'It bound only them, so ending it breaks nothing.' })
    return
  }
  breakAgreement(s, a, `You ended ${agreementName(a)} early`)
  ctx.log({ kind: 'rival', text: `You ended ${agreementName(a)} with ${who} before its time. They hold it against you, and your good faith is the worse for it.`, why: `An agreement ended early is broken: ${C.diplomacy.agreement.brokenWeight} with its party for ${C.diplomacy.agreement.brokenTurns} turns, and good faith down ${-C.diplomacy.goodFaith.broken}.` })
}

/** The player has attacked a party it had agreements with: the first that bound the player is
 *  broken, and the rest fall with it. An agent comes home. */
export function attackedParty(s: GameState, id: PartyId, ctx: TurnContext) {
  if (!C.flags.diplomacy) return
  const list = agreementsWith(s, id)
  const info = partyInfo(s, id)
  // passage they gave is abused by attacking from it; the rest are broken where they bound the player
  const broken = list.find(a => a.term === 'passage' && a.by !== 'you') ?? list.find(a => bindsYou(a) && a.term !== 'agent' && a.term !== 'floor')
  agentHome(s, id, ctx, 'An attack ends everything between you.')
  if (broken) {
    breakAgreement(s, broken, broken.term === 'passage' ? 'You attacked from the passage they gave you' : broken.term === 'truce' ? 'You broke the truce' : `You attacked while ${AGREED[broken.term]} stood between you`)
    ctx.log({ kind: 'rival', text: `You attacked ${info?.name ?? 'them'} with ${AGREED[broken.term]} in force. It is broken, and your good faith is the worse for it.`, why: 'An attack on a party breaks what you had agreed with it.' })
  }
  const d = ensureDiplomacy(s)
  d.agreements = d.agreements.filter(a => a.party !== id)
}

/** A rival has gone to war with the player: what stood between them falls, by their doing and not
 *  the player's, and an agent comes home. */
export function warEnds(s: GameState, id: PartyId, ctx: TurnContext) {
  agentHome(s, id, ctx, 'Agents are sent home when a charter goes to war.')
  const d = ensureDiplomacy(s)
  if (d.agreements.some(a => a.party === id)) {
    d.agreements = d.agreements.filter(a => a.party !== id)
    ctx.log({ kind: 'rival', text: `Everything agreed with ${partyInfo(s, id)?.name ?? 'them'} has fallen with the peace.`, why: 'They went to war, so it is not held against your good faith.' })
  }
}

// ---- standing purchases and tribute, each turn ----------------------------------------------------

/** What a settlement keeps of a good under its surplus rule: the rule's threshold for that good,
 *  twice over for horses and for something a building here needs, as the market step keeps it. */
function keeps(s: GameState, st: Settlement, g: GoodId): number {
  const rule = surplusRuleFor(s, st, g)
  return isInputHere(st, g) || g === 'horses' ? rule.threshold * 2 : rule.threshold
}

/** How much of a good the player's surplus rules leave over this turn, across every settlement. */
export function surplusOf(s: GameState, g: GoodId): number {
  return mine(s).reduce((a, st) => a + Math.max(0, st.stock[g] - keeps(s, st, g)), 0)
}

/** Take a turn of a standing purchase out of the stores: what the surplus rules leave over first,
 *  the fullest store first, and then what they keep. A promise made at the table comes before the
 *  Company and before a rule to hold or to keep (DECISIONS.md 222). */
function takeForPurchase(s: GameState, g: GoodId, amount: number) {
  let left = amount
  for (const st of mine(s).slice().sort((a, b) => (b.stock[g] - keeps(s, b, g)) - (a.stock[g] - keeps(s, a, g)))) {
    const n = Math.min(left, Math.max(0, st.stock[g] - keeps(s, st, g)))
    st.stock[g] -= n
    left -= n
    if (left <= 0) return
  }
  takeGoods(s, g, left)
}

/** One turn of an agreement that moves goods or gold: filled whole, or not at all and counted as
 *  missed. A rival always fills its side; where the player's side cannot be filled three turns
 *  running there is a card, and on the fourth it is broken (section 7, keeping and breaking). */
function runAgreement(s: GameState, a: Agreement, ctx: TurnContext) {
  // a settlement of the Crew buys under a standing purchase as a charter does (section 9): what it
  // takes goes to the store it trades in kind from
  const crew = partyOf(a.party).kind === 'crew' ? s.predecessors[partyOf(a.party).n] : null
  if (crew) {
    if (a.term !== 'purchase' || a.by !== 'you' || crew.gone) return
    const n = a.amount ?? 0, g = a.good!
    if (held(s, g) >= n) {
      takeForPurchase(s, g, n)
      s.charters[0].gold += n * (a.price ?? 0)
      const store = crew.store ?? (crew.store = {})
      store[g] = Math.min(C.predecessors.storeCap, (store[g] ?? 0) + n)
      a.missed = 0
      return
    }
    a.missed = (a.missed ?? 0) + 1
    if (a.missed >= T().missedBreak) {
      breakAgreement(s, a, `You let ${agreementName(a)} go unfilled`)
      ctx.log({ kind: 'predecessor', text: `${crew.name} went ${T().missedBreak} turns without the ${g} you promised them. The agreement is broken, and your good faith is the worse for it.`, why: `A standing purchase unfilled ${T().missedCard} turns running is a card with its fix; on the turn after, it is a break.`, tile: crew.tile })
    }
    return
  }
  const ch = charterOf(s, a.party)
  if (!ch) return
  const you = s.charters[0]
  const n = a.amount ?? 0
  let filled = true
  if (a.term === 'purchase' && a.by === 'you') {
    if (held(s, a.good!) >= n) { takeForPurchase(s, a.good!, n); you.gold += n * (a.price ?? 0) }
    else filled = false
  } else if (a.term === 'purchase') {
    const cost = n * (a.price ?? 0), to = receiving(s)
    if (you.gold >= cost && to) { you.gold -= cost; to.stock[a.good!] += n }
    else filled = false
  } else if (a.term === 'tribute' && a.by === 'you') {
    if (you.gold >= n) { you.gold -= n; ch.gold += n }
    else filled = false
  } else if (a.term === 'tribute') {
    you.gold += n
    ch.gold = Math.max(0, ch.gold - n)
  }
  if (filled) { a.missed = 0; return }
  a.missed = (a.missed ?? 0) + 1
  if (a.missed >= T().missedBreak) {
    const what = a.term === 'tribute' ? 'the gold you owed them every turn' : a.by === 'you' ? `the ${a.good} you promised them` : `the gold for the ${a.good} they sent`
    breakAgreement(s, a, a.term === 'tribute' ? 'You stopped paying what you agreed' : `You let ${agreementName(a)} go unfilled`)
    ctx.log({ kind: 'rival', text: `${ch.name} went ${T().missedBreak} turns without ${what}. The agreement is broken, and your good faith is the worse for it.`, why: `A standing purchase or a payment unfilled ${T().missedCard} turns running is a card with its fix; on the turn after, it is a break.` })
  }
}

/** Make good one turn of an agreement that has gone unfilled, from whatever the stores hold, kept
 *  or not, or by buying the shortfall from the Company; or pay what is owed. The count of missed
 *  turns starts again. A problem's fix (src/sim/problems.ts). */
export function makeGood(s: GameState, agreementId: number, ctx: TurnContext) {
  const a = diplomacyOf(s).agreements.find(x => x.id === agreementId)
  const crew = a && partyOf(a.party).kind === 'crew' ? s.predecessors[partyOf(a.party).n] : null
  const ch = a ? charterOf(s, a.party) ?? (crew ? { name: crew.name, gold: 0 } as Charter : null) : null
  if (!a || !ch) throw new Error('That agreement is no longer in force.')
  const fix = makeGoodPlan(s, a)
  if (!fix) throw new Error('Nothing in the stores or the purse would fill it.')
  const you = s.charters[0]
  const n = a.amount ?? 0
  if (a.term === 'purchase' && a.by === 'you') {
    takeGoods(s, a.good!, n - fix.buy)
    you.gold += n * (a.price ?? 0) - fix.cost
    if (crew) { const store = crew.store ?? (crew.store = {}); store[a.good!] = Math.min(C.predecessors.storeCap, (store[a.good!] ?? 0) + n) }
    ctx.log({ kind: crew ? 'predecessor' : 'rival', text: `You sent ${ch.name} the ${n} ${a.good} they were owed${fix.buy ? `, ${fix.buy} of it bought from the Company for ${fix.cost} gold` : ''}.` })
  } else if (a.term === 'purchase') {
    const to = receiving(s)
    you.gold -= fix.cost
    if (to) to.stock[a.good!] += n
    ctx.log({ kind: 'rival', text: `You paid ${ch.name} ${fix.cost} gold for the ${n} ${a.good} they sent.` })
  } else {
    you.gold -= fix.cost
    ch.gold += fix.cost
    ctx.log({ kind: 'rival', text: `You paid ${ch.name} the ${fix.cost} gold you owed.` })
  }
  a.missed = 0
}

/** What making good would take: how much of the good must be bought, and the gold it costs. Null
 *  where neither the stores nor the purse can do it. */
export function makeGoodPlan(s: GameState, a: Agreement): { buy: number; cost: number } | null {
  const you = s.charters[0]
  const n = a.amount ?? 0
  if (a.term === 'purchase' && a.by === 'you') {
    const have = Math.min(n, held(s, a.good!))
    const buy = n - have
    const cost = buy * buyPrice(s, a.good!)
    if (buy > 0 && (cost > you.gold + n * (a.price ?? 0) || s.company.embargoed.includes(a.good!) || !mine(s).length)) return null
    return { buy, cost }
  }
  const cost = a.term === 'purchase' ? n * (a.price ?? 0) : n
  return you.gold >= cost ? { buy: 0, cost } : null
}

/** The standing purchases and payments, before the market sells what is left: a third market. */
export const contractsSystem: System = {
  id: 'contracts',
  enabled: () => C.flags.diplomacy && C.flags.diplomacyTable,
  resolve(s: GameState, ctx: TurnContext) {
    for (const a of [...diplomacyOf(s).agreements]) {
      if (a.term !== 'purchase' && a.term !== 'tribute') continue
      if (a.until < s.turn) continue
      runAgreement(s, a, ctx)
    }
  },
  queueItems(): QueueItem[] { return [] },
}

// ---- an agent's report ----------------------------------------------------------------------------

export interface AgentReport {
  since: number
  /** Where it means to found next, what it can put in the field, and what it is short of. */
  founding: string
  arming: string
  short: string
  shortOf: GoodId
  /** What is wearing on them now, and how long to the next point of it. */
  wearing: string[]
  /** What it makes of each other charter. */
  others: string[]
}

/** What an agent living with a rival reports: what it plans, and every line of its ledger down to
 *  what is still wearing toward the next point. Rival settlements stay abstract inside: an agent
 *  reports intentions, never a settlement screen. Null where no agent lives there. */
export function agentReport(s: GameState, id: PartyId): AgentReport | null {
  const ch = charterOf(s, id)
  const r = recordOf(s, id)
  if (!ch || !r.agent || !C.flags.diplomacyAgents) return null
  const own = theirs(s, ch)
  const w = s.world.width
  let founding = 'No new settlement is planned yet.'
  if (r.plan !== null && own.length) {
    const from = own.reduce((a, b) => dist(w, a.tile, r.plan!) <= dist(w, b.tile, r.plan!) ? a : b)
    founding = `They mean to found next ${dist(w, from.tile, r.plan)} tiles ${compass(w, from.tile, r.plan)} of ${from.name}, and are ${Math.min(99, Math.round(ch.expansion * 100))} per cent of the way to it.`
  }
  const parties = Math.max(1, Math.floor(ch.strength / T().strengthPerParty))
  const arming = `They can put ${parties === 1 ? 'one war party' : `${parties} war parties`} in the field${ch.strength > 12 ? ', hardened hands among them' : ''}.`
  const short = shortOf(s, ch)
  const wearing: string[] = []
  const Wr = C.diplomacy.wear
  const next = (name: string, v: number, rate: number, most: number) => {
    if (v <= 0) return
    const to = Math.floor(v + 0.5) + 0.5
    if (v >= most - 1e-6) wearing.push(`${name} is at its worst with them.`)
    else if (to <= most) wearing.push(`${name} costs another point in about ${Math.max(1, Math.ceil((to - v) / rate))} turns, if nothing changes.`)
  }
  const now = pressures(s, ch.id)
  if (now.crowded > 0) next('Crowding', r.wear.crowding ?? 0, Wr.crowding * now.crowded, Wr.crowdingMost)
  if (now.undercut.length) next('Undercutting', r.wear.undercut ?? 0, Wr.undercut, Wr.undercutMost)
  if (ch.suspicion > 0) wearing.push(ch.suspicion >= C.rivals.tenseAt ? 'They hold the raids on their ships to be yours.' : 'They wonder whether the raids on their ships are yours.')
  const others: string[] = []
  for (const o of livingRivals(s)) {
    if (o.id === ch.id) continue
    const v = rivalView(s, ch.id, o.id)
    const worst = v.lines.slice().sort((a, b) => a.weight - b.weight)[0]
    others.push(`Toward ${hasMet(s, charterParty(o.id)) ? o.name : 'a charter you have not met'}: ${v.value > 0 ? '+' : ''}${v.value}${worst && worst.weight < 0 && hasMet(s, charterParty(o.id)) ? `. ${worst.text}` : ''}.`)
  }
  return { since: r.agent.since, founding, arming, short: `They are short of ${short}, and would pay over the odds for it.`, shortOf: short, wearing, others }
}

export { AGREED, agreementName }
