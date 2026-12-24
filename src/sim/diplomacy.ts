// Diplomacy: who the player has met, what each party makes of them and why, and what a gift buys.
// Build brief "diplomacy and conquest" (docs/builds), section 6. Phase 1 of six: contact, first
// meetings, ledgers, standing, good faith and gifts. The table, war and the Crew's two roads build
// on what is laid here.
//
// Every feeling has a reason that can be read. A party's view of the player is its ledger: lines of
// what it remembers, each with a weight and an end. Some lines are kept (a gift, a first answer, an
// agreement broken) and forgotten on their turn; the rest hold "while it lasts" and are worked out
// afresh from the world whenever the ledger is read: crowding, undercutting, raids, war, an
// agreement in force, good faith. Standing is the sum. Nothing is hidden and nothing is rolled.
//
// The words spoken at a first meeting and what each answer does are in src/sim/meetings.ts.

import type { GameState, TurnContext, QueueItem, PartyId, LedgerKind, GoodId, PredecessorSettlement, Charter, Settlement, Unit, Agreement } from './state'
import { isArmed, isHull } from './units'
import type { System } from './turn'
import { C } from './constants'
import { dist } from './worldgen'
import { sellPrice } from './market'
import { pressures, livesBy } from './rivals'
import {
  COMPANY, charterParty, crewParty, partyOf, ensureDiplomacy, diplomacyOf, recordOf, record, hasMet, marked,
  agreementsWith, keepAgreement, remember, agreementName, mark,
} from './ledger'
import { meetingScript, tellStory, storyLeft, storyOpen } from './meetings'
import { warOn, aimWords } from './war'
import { rivalAim } from './conquest'
import { breakBehind, sendUltimatum, openUltimatum } from './ultimatum'
import { findOpenedThisTurn } from './finds'

// ---- who the parties are ---------------------------------------------------------------------------

export interface PartyInfo {
  id: PartyId
  kind: 'charter' | 'crew' | 'company'
  /** What the party is called: the charter, the Crew settlement, the Company. */
  name: string
  /** Who speaks for it, and as what. */
  speaker: string
  role: string
  /** A charter's own colour; the interface has the Crew's and the Company's. */
  colour: string | null
  /** The painting its speaker is shown with, by name (public/portraits). */
  portrait: string
  /** Where it is, for the camera: its first settlement, the Crew settlement, or nowhere. */
  place: number | null
  wants: GoodId[]
  livesBy: GoodId[]
  /** What it weighs double, and the brief's words for that and for what it wants most. */
  moved: LedgerKind[]
  movedBy: string
  wantsMost: string
}

/** Temperaments, section 6: what each party is moved most by, and wants most. The three charters in
 *  their order, then the Crew and the Company. */
const TEMPER: { moved: LedgerKind[]; movedBy: string; wantsMost: string }[] = [
  { moved: ['ground'], movedBy: 'Ground: crowding, and lines crossed', wantsMost: 'Room, and lines kept' },
  { moved: ['prices'], movedBy: 'Prices: undercutting, and contracts', wantsMost: 'Steady trade, and a share of your war if it pays' },
  { moved: ['shipping'], movedBy: 'Shipping: raids, both ways', wantsMost: 'Open water for its raiders' },
]
const CREW_TEMPER = { moved: ['company', 'ground'] as LedgerKind[], movedBy: 'The Company, and crowding', wantsMost: 'To be left alone by the Company, and goods they cannot make' }
const COMPANY_TEMPER = { moved: ['revenue'] as LedgerKind[], movedBy: 'Revenue', wantsMost: 'Its charge paid and its debt repaid' }

/** The speaker of a Crew settlement: a name of its own by its index, and the face of its crop. */
export function speakerOf(p: PredecessorSettlement): string {
  const names = C.diplomacy.speakers
  return names[p.id % names.length]
}

export function partyInfo(s: GameState, id: PartyId): PartyInfo | null {
  const { kind, n } = partyOf(id)
  if (kind === 'company') {
    return { id, kind, name: 'The Company', speaker: 'The assessor', role: "The Company's assessor for this coast", colour: null, portrait: 'assessor', place: null, wants: ['cores', 'attar'], livesBy: [], ...COMPANY_TEMPER }
  }
  if (kind === 'crew') {
    const p = s.predecessors[n]
    if (!p) return null
    return { id, kind, name: p.name, speaker: speakerOf(p), role: 'Speaker, the Crew', colour: null, portrait: p.teaches, place: p.tile, wants: [p.strong, ...p.minor.filter(g => g !== p.strong)], livesBy: [p.teaches], ...CREW_TEMPER }
  }
  const ch = s.charters[n]
  if (!ch || ch.player) return null
  const k = (n - 1) % C.rivals.count
  const first = s.settlements.find(x => x.owner === n)
  return {
    id, kind, name: ch.name, speaker: C.diplomacy.directors[k], role: `Director, ${ch.name}`, colour: ch.colour, portrait: C.diplomacy.portraits[k],
    place: first ? ch.landing : null, wants: C.diplomacy.rivalWants[k], livesBy: livesBy(n), ...TEMPER[k],
  }
}

/** Every party there is, met or not: the charters in their order, the Crew's settlements, the Company. */
export function allParties(s: GameState): PartyId[] {
  return [
    ...s.charters.filter(c => !c.player).map(c => charterParty(c.id)),
    ...s.predecessors.map(p => crewParty(p.id)),
    COMPANY,
  ]
}

/** How well the player knows a party: met, glimpsed (seen or shown on a map, and not yet spoken
 *  with), or not at all. */
export function knowledgeOf(s: GameState, id: PartyId): 'met' | 'glimpsed' | 'unknown' {
  const r = recordOf(s, id)
  if (r.met !== null) return 'met'
  if (r.sighted !== null) return 'glimpsed'
  const { kind, n } = partyOf(id)
  if (kind === 'crew') return s.predecessors[n]?.scouted ? 'glimpsed' : 'unknown'
  if (kind === 'charter') return s.settlements.some(x => x.owner === n && x.seen !== null) ? 'glimpsed' : 'unknown'
  return 'unknown'
}

// ---- the ledger ------------------------------------------------------------------------------------

export interface LedgerEntry {
  key: string
  text: string
  /** As the party weighs it: doubled already where its temperament doubles it. */
  weight: number
  kind: LedgerKind
  /** The turn it is forgotten, or null for "while it lasts". */
  until: number | null
  since: number
  doubled: boolean
}

/** How many tiles of a Crew settlement's ground the player has taken, counted as their alarm counts
 *  it: tiles of theirs the player owns, and a settlement of the player's hard against them. */
export function groundTaken(s: GameState, p: PredecessorSettlement): number {
  let taken = 0
  for (const t of p.territory) if (s.world.tiles[t].owner === 0) taken++
  for (const st of s.settlements) if (st.owner === 0 && dist(s.world.width, st.tile, p.tile) <= C.predecessors.crowdingReach) taken++
  return taken
}

/** What an agreement in force reads as on its party's ledger. Gold they pay and ships they have
 *  pledged are theirs to give and warm nobody; the rest are worth the same, to a ceiling. */
function termLine(a: Agreement): string | null {
  switch (a.term) {
    case 'line': return 'A line agreed, and kept so far'
    case 'recall': return (a.by ?? 'both') === 'both' ? 'Raiders kept home, both ways' : a.by === 'you' ? 'You keep your raiders out of their waters' : 'They keep their raiders home'
    case 'passage': return a.by === 'you' ? 'You give them passage' : 'They give you passage'
    case 'purchase': return `A standing purchase of ${a.good}, kept so far`
    case 'tribute': return a.by === 'you' ? 'You pay them gold every turn' : null
    case 'pact': return 'A defence pact'
    case 'jointWar': return 'At war together'
    case 'truce': return 'A truce, kept so far'
    case 'agent': return 'Your agent lives with them'
    case 'floor': return `You keep your ${a.good} price up`
    case 'pledge': return null
    case 'protection': return 'Their warden stands with your people, paid in crop'
    case 'crewTribute': return null
  }
}

/** A party's ledger about the player: what it remembers and what holds while it lasts, each as the
 *  party weighs it. What is forgotten on a turn comes first, newest first; then what lasts. */
export function ledger(s: GameState, id: PartyId): LedgerEntry[] {
  const info = partyInfo(s, id)
  if (!info) return []
  const r = recordOf(s, id)
  const D = C.diplomacy
  const out: LedgerEntry[] = []
  const add = (key: string, text: string, weight: number, kind: LedgerKind, until: number | null, since: number) => {
    if (!weight) return
    const doubled = info.moved.includes(kind)
    out.push({ key, text, weight: weight * (doubled ? D.moved : 1), kind, until, since, doubled })
  }
  for (const l of [...r.lines].sort((a, b) => b.since - a.since)) if (l.until > s.turn) add(l.key, l.text, l.weight, l.kind, l.until, l.since)
  // an agreement in force, each kind once, and no more than the ceiling between them all
  let inForce = 0
  const kinds = new Set<string>()
  for (const a of agreementsWith(s, id)) {
    const text = termLine(a)
    if (!text || kinds.has(a.term) || inForce >= D.agreement.inForceMost) continue
    kinds.add(a.term)
    inForce += D.agreement.inForce
    add(`agreed:${a.term}`, text, D.agreement.inForce, 'word', null, a.since)
  }
  if (info.kind === 'charter') {
    const ch = s.charters[partyOf(id).n]
    const now = pressures(s, ch.id)
    const crowding = Math.round(r.wear.crowding ?? 0)
    if (crowding > 0) add('crowding', now.crowdedAt ? `Your ground crowds ${now.crowdedAt.name}` : 'Your ground crowded theirs', -crowding, 'ground', null, s.turn)
    const undercut = Math.round(r.wear.undercut ?? 0)
    if (undercut > 0) add('undercut', now.undercut.length ? `Undercut their ${now.undercut[0]}` : 'Undercut their trade', -undercut, 'prices', null, s.turn)
    const raids = Math.round(D.suspicionAtTense * ch.suspicion / C.rivals.tenseAt) * (marked(s, id, 'suspicionDouble') ? D.answers.sableBlunt.factor : 1)
    if (raids > 0) add('raids', 'Raids on their ships, laid at your door', -raids, 'shipping', null, s.turn)
    const trespass = Math.round(r.wear.trespass ?? 0)
    if (trespass > 0) add('trespass', 'Your soldiers stand on their ground', -trespass, 'ground', null, s.turn)
    if (ch.relation === 'war') add('war', 'At war with you', D.warWeight, 'word', null, s.turn)
  } else if (info.kind === 'crew') {
    const p = s.predecessors[partyOf(id).n]
    const taken = p.gone ? 0 : groundTaken(s, p)
    if (taken > 0) add('ground', `Your people work or crowd ${taken === 1 ? 'a tile' : `${taken} tiles`} of their ground`, -Math.min(D.crewGround.groundMost, Math.ceil(taken / D.crewGround.tilesPerPoint)), 'ground', null, s.turn)
    if (p.agent) add('agent', 'Your agent lives with them', D.crewAgent, 'word', null, s.turn)
  } else {
    if (s.declaration?.declared) add('declared', 'You tore up its charter', D.company.declared, 'revenue', null, s.turn)
    if (s.company.payments.length && !s.declaration?.declared) add('consigning', 'Consignments on their way to it', D.company.consigning, 'revenue', null, s.turn)
    if (s.company.embargoed.length) add('embargo', `It struck ${s.company.embargoed.join(' and ')} from your charter`, D.company.embargo * s.company.embargoed.length, 'word', null, s.turn)
  }
  // good faith, with everyone who has met the player: half of it, rounded toward nought
  if (r.met !== null) add('faith', 'Your good faith', Math.trunc(diplomacyOf(s).goodFaith * D.goodFaith.share), 'faith', null, s.turn)
  // a break made good, by paying what their ultimatum asked or its worth at the table: the break
  // still counts, but it does not by itself bring them to war. While they would stand above their
  // declaring mark without it, this holds them just above it (src/sim/ultimatum.ts)
  if (info.kind === 'charter' && marked(s, id, 'settled')) {
    const sum = out.reduce((a, l) => a + l.weight, 0)
    const broken = out.filter(l => l.key.startsWith('broke:')).reduce((a, l) => a + l.weight, 0)
    if (sum <= D.rival.warAt && sum - broken > D.rival.warAt) out.push({ key: 'settled', text: 'You made good what you broke', weight: D.rival.warAt + D.ultimatum.above - sum, kind: 'word', until: r.marks['settled'] ?? null, since: s.turn, doubled: false })
  }
  return out
}

/** A party's standing with the player: the sum of its ledger. The meter shows it between its ends. */
export function standing(s: GameState, id: PartyId): number {
  let sum = 0
  for (const l of ledger(s, id)) sum += l.weight
  return sum
}

/** The word for a standing: the Crew's four (close, trusting, wary, hostile), or the meter's seven
 *  for a charter or the Company. */
export function standingWord(s: GameState, id: PartyId, value = standing(s, id)): string {
  if (partyOf(id).kind === 'crew') {
    const k = C.diplomacy.crew
    return value >= k.closeAt ? 'close' : value >= k.trustingAt ? 'trusting' : value <= k.hostileAt ? 'hostile' : 'wary'
  }
  let word = C.diplomacy.words[0][1]
  for (const [from, w] of C.diplomacy.words) if (value >= from) word = w
  return word
}

// ---- contact and first meetings ----------------------------------------------------------------

/** After every action and every turn: any party one of the player's units, ships or settlements has
 *  in sight for the first time is marked as sighted, and, once the first settlement stands and no
 *  meeting has opened this turn, the nearest one waiting opens its first meeting. A settlement is
 *  sighted on the turn it was last seen (so one passed on the way is not missed), a unit or a ship
 *  while it is in sight now; never a raider without colours, which nobody can put a name to. A game loaded from before diplomacy has nobody sighted, so each party
 *  already known is met at its next sighting. */
export function noteContact(s: GameState, mask: Uint8Array) {
  if (!C.flags.diplomacy) return
  const sight = (id: PartyId, tile: number | undefined) => {
    if (tile === undefined) return
    const r = record(s, id)
    r.sighted = s.turn
    r.at = tile
  }
  for (const ch of s.charters) {
    if (ch.player) continue
    const id = charterParty(ch.id)
    const r = recordOf(s, id)
    if (r.met !== null || r.sighted !== null) continue
    sight(id, s.settlements.find(x => x.owner === ch.id && x.seen?.turn === s.turn)?.tile ?? s.units.find(u => u.owner === ch.id && mask[u.tile] === 1 && !(u.kind === 'raider' && !u.flagged))?.tile)
  }
  for (const p of s.predecessors) {
    const id = crewParty(p.id)
    const r = recordOf(s, id)
    if (r.met !== null || r.sighted !== null) continue
    if (p.seenTurn === s.turn) sight(id, p.tile)
  }
  openMeeting(s)
}

/** Meetings wait until the first settlement stands, and come one a turn, nearest first. */
function openMeeting(s: GameState) {
  const d = diplomacyOf(s)
  if (d.meeting !== null || d.meetingTurn === s.turn) return
  // nor on the turn an old place has opened: never two such moments on one turn (decision 327)
  if (findOpenedThisTurn(s)) return
  const mine = s.settlements.filter(x => x.owner === 0)
  if (!mine.length) return
  // a neighbour sighted in the first few turns waits until the first building is chosen, so the
  // settlement comes first, unless one of theirs stands beside one of the player's (DECISIONS.md 290)
  const home = mine[0]
  const unsettled = C.flags.guide && mine.length === 1 && !home.building && !home.buildQueue.length && home.conditions['built'] === undefined && s.turn - home.founded < C.guide.meetingWaits
  // (theirs: a unit or a ship beside anything of the player's, or a settlement somebody of the player's has walked up to)
  const close = (a: number, b: number) => dist(s.world.width, a, b) <= 1
  const beside = (owner: number) => s.units.some(u => u.owner === owner && (s.units.some(m => m.owner === 0 && close(m.tile, u.tile)) || mine.some(m => close(m.tile, u.tile))))
    || s.settlements.some(x => x.owner === owner && s.units.some(m => m.owner === 0 && close(m.tile, x.tile)))
  let best: PartyId | null = null, near = 1e9
  for (const id of allParties(s)) {
    const r = recordOf(s, id)
    if (r.met !== null || r.sighted === null || r.at === null) continue
    if (unsettled && !(partyOf(id).kind === 'charter' && beside(partyOf(id).n))) continue
    const at = r.at
    const far = Math.min(...mine.map(m => dist(s.world.width, m.tile, at)))
    if (far < near) { near = far; best = id }
  }
  if (best === null) return
  const w = ensureDiplomacy(s)
  w.meeting = best
  w.meetingTurn = s.turn
}

// ---- gifts -----------------------------------------------------------------------------------------

export interface Gift { gold?: number; good?: GoodId; amount?: number; settlement?: number; unit?: number }

/** How much each further gift is worth of the one before: halved for every gift still remembered. */
function giftFactor(s: GameState, id: PartyId): number {
  const G = C.diplomacy.gift
  const recent = recordOf(s, id).gifts.filter(t => s.turn - t < G.turns).length
  return Math.pow(G.halving, recent)
}

/** What a gift is worth in gold to a party: gold as it is; goods at the Company's sell price, and
 *  more where they are among what the party wants. */
export function giftWorth(s: GameState, id: PartyId, g: Gift): number {
  if (g.gold) return g.gold
  if (!g.good || !g.amount) return 0
  const wanted = partyInfo(s, id)?.wants.includes(g.good) ?? false
  return g.amount * sellPrice(s, g.good) * (wanted ? C.diplomacy.gift.wanted : 1)
}

/** What a gift worth so much would be remembered as, now: whole points, each further gift within
 *  the time the last is remembered worth half the one before, and never more than the most. */
export function giftWeight(s: GameState, id: PartyId, worth: number): number {
  const G = C.diplomacy.gift
  return Math.min(G.most, Math.floor(worth / G.per * giftFactor(s, id) + 1e-9))
}

/** The worth in gold a gift must have, now, to be remembered as `weight`. */
export function giftNeeded(s: GameState, id: PartyId, weight: number): number {
  return Math.ceil(C.diplomacy.gift.per * weight / giftFactor(s, id))
}

/** Whether a party takes gifts at all, and if not, why. The Company takes its charge, not presents. */
export function giftProblem(s: GameState, id: PartyId): string | null {
  if (!C.flags.diplomacy) return 'Gifts are not in this build yet.'
  if (!partyInfo(s, id)) return 'There is no one there to give to.'
  if (!hasMet(s, id)) return 'You have not met them yet.'
  if (id === COMPANY) return 'The Company takes no gifts. It takes its charge.'
  return null
}

export function giveGift(s: GameState, id: PartyId, g: Gift, ctx: TurnContext) {
  const problem = giftProblem(s, id)
  if (problem) throw new Error(problem)
  const info = partyInfo(s, id)!
  const G = C.diplomacy.gift
  let from: Settlement | null = null, carrier: Unit | null = null, what = ''
  if (g.gold) {
    if (g.gold <= 0 || g.gold > s.charters[0].gold) throw new Error('There is not that much gold in the purse.')
    what = `${Math.round(g.gold)} gold`
  } else if (g.good && g.amount && g.amount > 0) {
    if (g.unit !== undefined) {
      carrier = s.units.find(u => u.id === g.unit && u.owner === 0) ?? null
      if (!carrier || (carrier.cargo[g.good] ?? 0) < g.amount) throw new Error(`There is not that much ${g.good} aboard.`)
    } else {
      from = s.settlements.find(x => x.id === g.settlement && x.owner === 0) ?? null
      if (!from || from.stock[g.good] < g.amount) throw new Error(`There is not that much ${g.good} in the store.`)
    }
    what = `${g.amount} ${g.good}`
  } else throw new Error('Nothing to give.')
  const worth = giftWorth(s, id, g)
  const weight = giftWeight(s, id, worth)
  if (weight < 1) throw new Error(`Too small a gift to be remembered. It would take ${giftNeeded(s, id, 1)} gold's worth now.`)
  if (g.gold) s.charters[0].gold -= g.gold
  else if (carrier) { carrier.cargo[g.good!] = (carrier.cargo[g.good!] ?? 0) - g.amount!; if ((carrier.cargo[g.good!] ?? 0) <= 0) delete carrier.cargo[g.good!] }
  else if (from) from.stock[g.good!] -= g.amount!
  // what the Crew are given, they have: gold to their purse, goods to the store they trade from
  if (info.kind === 'crew') {
    const p = s.predecessors[partyOf(id).n]
    if (g.gold) p.wealth = Math.min(C.predecessors.transactionCap, p.wealth + g.gold)
    else { if (!p.store) p.store = {}; p.store[g.good!] = Math.min(C.predecessors.storeCap, (p.store[g.good!] ?? 0) + g.amount!) }
    p.gifts++
  }
  const r = record(s, id)
  remember(s, id, `gift:${s.turn}:${r.gifts.length}`, `A gift of ${what}`, weight, G.turns, 'gift')
  r.gifts.push(s.turn)
  ctx.log({ kind: info.kind === 'crew' ? 'predecessor' : 'rival', text: `You sent ${info.kind === 'crew' ? `${info.speaker} of ${info.name}` : info.name} a gift of ${what}. It is remembered as +${weight} for ${G.turns} turns.`, why: `A gift worth ${G.per} gold is worth one point of standing. Each further gift within ${G.turns} turns counts half the one before.`, tile: info.place ?? undefined })
}

/** The smallest gift of gold the purse could pay that would lift a party's standing above a mark,
 *  or null where none would: for the warning card, whose fix must change something. */
export function giftToLift(s: GameState, id: PartyId, above: number): { gold: number; weight: number } | null {
  if (giftProblem(s, id)) return null
  const need = above + 1 - standing(s, id)
  if (need < 1 || need > C.diplomacy.gift.most) return null
  const gold = giftNeeded(s, id, need)
  if (gold > s.charters[0].gold || giftWeight(s, id, gold) < need) return null
  return { gold, weight: need }
}

/** Ask a Crew settlement what happened here, from its sheet: its part of the story, the first time;
 *  a further part where it holds more than one and has come to trust the player. */
export function askStory(s: GameState, crew: number, ctx: TurnContext) {
  const p = s.predecessors[crew]
  if (!p) throw new Error('There is no one there to ask.')
  const id = crewParty(p.id)
  if (!hasMet(s, id)) throw new Error('You have not met them yet.')
  if (storyLeft(s, p) === 0) throw new Error('They have told you what they have to tell.')
  if (!storyOpen(s, p, standing(s, id) >= C.diplomacy.crew.trustingAt)) throw new Error('They will tell more to someone they trust.')
  tellStory(s, p, ctx)
}

// ---- the turn --------------------------------------------------------------------------------------

/** A rival's worst lines, in words, for the dispatch's "why". */
function grievances(s: GameState, id: PartyId): string {
  const worst = ledger(s, id).filter(l => l.weight < 0).sort((a, b) => a.weight - b.weight).slice(0, 2)
  return worst.length ? worst.map(l => `${l.text} (${l.weight})`).join('. ') + '.' : 'Nothing they hold against you now.'
}

function rivalTurn(s: GameState, ch: Charter, ctx: TurnContext) {
  const D = C.diplomacy
  const id = charterParty(ch.id)
  const r = record(s, id)
  const now = pressures(s, ch.id)
  // what wears, wears while it goes on, and mends once it stops
  const wear = (name: string, on: number, rate: number, most: number, faster: string) => {
    const was = r.wear[name] ?? 0
    const next = on > 0 ? Math.min(most, was + rate * on * (marked(s, id, faster) ? D.wear.faster : 1)) : Math.max(0, was - D.wear.mend)
    if (next > 0) r.wear[name] = next
    else delete r.wear[name]
  }
  // crowding stops wearing while the player's people stay back where they were asked to
  wear('crowding', marked(s, id, 'pulledBack') ? 0 : now.crowded, D.wear.crowding, D.wear.crowdingMost, 'crowdingFaster')
  wear('undercut', now.undercut.length ? 1 : 0, D.wear.undercut, D.wear.undercutMost, 'undercutFaster')
  // soldiers on their ground without passage agreed (section 7, passage)
  if (C.flags.diplomacyTable) {
    const passage = agreementsWith(s, id).some(a => a.term === 'passage' && a.by !== 'you')
    const on = passage ? 0 : s.units.filter(u => u.owner === 0 && isArmed(u.kind) && !isHull(u.kind) && s.world.tiles[u.tile].owner === ch.id).length
    const was = r.wear.trespass ?? 0
    const next = on > 0 ? Math.min(D.table.trespass.most, was + D.table.trespass.rate * on) : Math.max(0, was - D.table.trespass.mend)
    if (next > 0) r.wear.trespass = next
    else delete r.wear.trespass
  }
  if (ch.relation === 'war') return
  // an ultimatum that waits for its answer holds everything else: the war, if there is to be one,
  // begins when it is refused or its time runs out (src/sim/ultimatum.ts)
  if (openUltimatum(s, id)) return
  const st = standing(s, id)
  const next = st <= D.rival.tenseAt ? 'tense' : 'peace'
  if (next !== ch.relation) {
    ch.relation = next
    // (and why, in the line itself: "Tense? Why?" somebody asked who had just made them a present)
    const worst = next === 'tense' ? ledger(s, id).filter(l => l.weight < 0).sort((a, b) => a.weight - b.weight)[0] : undefined
    ctx.log({ kind: 'rival', text: next === 'tense' ? `${ch.name} are tense toward you${worst ? `: ${worst.text.charAt(0).toLowerCase()}${worst.text.slice(1)}` : ''}.` : `${ch.name} are at peace with you again.`, why: next === 'tense' ? grievances(s, id) : 'What they held against you has faded or mended.' })
  }
  // war: declared at the worst standing, or when raids laid at the player's door become certainty,
  // with a turn's warning either way
  // (never under a truce: a truce is kept by them)
  const wants = !agreementsWith(s, id).some(a => a.term === 'truce') && (st <= D.rival.warAt || (ch.relation === 'tense' && ch.suspicion >= C.rivals.warAt))
  // no break starts a war by itself: where a broken agreement is what has brought them to it,
  // they send an ultimatum, with a price and a deadline, in place of the warning
  if (wants && ch.suspicion < C.rivals.warAt && hasMet(s, id)) {
    const broke = breakBehind(s, id)
    if (broke && sendUltimatum(s, ch, broke, ctx)) return
  }
  // a turn's warning, two with an agent of the player's living there
  // (the agent who sent word is then sent home, so the longer notice is remembered by itself)
  if (wants && r.warned === null && r.agent) mark(s, id, 'longNotice', D.rival.warningWithAgent + 2)
  const notice = marked(s, id, 'longNotice') ? D.rival.warningWithAgent : D.rival.warningTurns
  if (wants && r.warned === null) {
    r.warned = s.turn
    ctx.log({ kind: 'rival', text: `${ch.name} will be at war with you ${notice > 1 ? `in ${notice} turns` : 'next turn'} unless something changes.`, why: notice > 1 ? `${grievances(s, id)} Your agent there sent word a turn early.` : grievances(s, id) })
  } else if (wants && r.warned !== null && s.turn - r.warned >= notice) {
    ch.relation = 'war'
    r.warned = null
    ctx.log({ kind: 'war', text: `${ch.name} have declared war on you.`, why: grievances(s, id) })
  } else if (!wants && r.warned !== null) {
    r.warned = null
    ctx.log({ kind: 'rival', text: `${ch.name} have stepped back from war.`, why: 'Their standing with you rose above where they declare.' })
  }
}

export const diplomacySystem: System = {
  id: 'diplomacy',
  enabled: () => C.flags.diplomacy,
  resolve(s: GameState, ctx: TurnContext) {
    const d = ensureDiplomacy(s)
    // what was remembered for a time is forgotten on its turn
    for (const r of Object.values(d.parties)) {
      if (r.lines.some(l => l.until <= s.turn)) r.lines = r.lines.filter(l => l.until > s.turn)
      if (r.gifts.some(t => s.turn - t >= C.diplomacy.gift.turns)) r.gifts = r.gifts.filter(t => s.turn - t < C.diplomacy.gift.turns)
      for (const k of Object.keys(r.marks)) if (r.marks[k] <= s.turn) delete r.marks[k]
    }
    // an agreement that has run its length was kept
    for (const a of [...d.agreements]) {
      if (a.until > s.turn) continue
      const who = partyInfo(s, a.party)?.name ?? 'them'
      // a price kept up at their asking was a demand met, not a bargain: it ends, and nothing more
      if (a.term === 'floor') {
        d.agreements = d.agreements.filter(x => x.id !== a.id)
        ctx.log({ kind: 'rival', text: `The year you agreed to keep ${a.good} above ${a.price} for ${who} is up.`, why: 'Your orders sell it to the Company again from now.' })
        continue
      }
      const counted = keepAgreement(s, a)
      const name = agreementName(a)
      ctx.log({ kind: 'rival', text: `${name.charAt(0).toUpperCase()}${name.slice(1)} with ${who} has run its length, kept by both.`, why: counted ? 'An agreement you were bound by, kept to its end, adds one to your good faith, which every party you have met weighs.' : `It adds nothing to your good faith: either it bound only them, or one kept with them has counted in the last ${C.diplomacy.goodFaith.keptEvery} turns.` })
    }
    for (const ch of s.charters) {
      if (ch.player || ch.fell) continue
      if (!s.settlements.some(x => x.owner === ch.id)) continue
      rivalTurn(s, ch, ctx)
    }
    // a Crew settlement that has come to trust the player tells its part of the story unasked
    for (const p of s.predecessors) {
      const id = crewParty(p.id)
      const r = recordOf(s, id)
      if (r.met === null || r.told.length > 0 || storyLeft(s, p) === 0) continue
      if (standing(s, id) >= C.diplomacy.crew.trustingAt) tellStory(s, p, ctx)
    }
    // the Company is met at its first demand
    if (s.company.demand && !hasMet(s, COMPANY)) {
      const r = record(s, COMPANY)
      r.met = s.turn
      ctx.log({ kind: 'company', party: COMPANY, text: "The Company's assessor for this coast has made himself known. Who you know has his ledger.", why: 'The Company is met at its first demand.' })
    }
  },
  queueItems(s: GameState): QueueItem[] {
    const out: QueueItem[] = []
    const d = diplomacyOf(s)
    // a first meeting must be answered: it is the top card, with the same answers as its sheet
    if (d.meeting !== null) {
      const script = meetingScript(s, d.meeting)
      if (script) {
        out.push({
          key: `meeting:${d.meeting}`, group: 'firstMeeting', type: 1, title: `${script.speaker} wants a word`, short: 'A first meeting',
          body: `\u201c${script.words}\u201d`, party: d.meeting, tile: recordOf(s, d.meeting).at ?? undefined, magnitude: 50, since: d.meetingTurn,
          choices: script.answers.map((a, i) => ({ label: a.label, hint: a.effect, action: { t: 'answerMeeting', choice: i } })), opens: 'meeting',
        })
      }
    }
    // a rival's warning: one card, a turn's notice, and a gift where one would stop it
    for (const ch of s.charters) {
      if (ch.player || ch.fell || ch.relation === 'war') continue
      const id = charterParty(ch.id)
      const r = recordOf(s, id)
      if (r.warned === null) continue
      const lift = giftToLift(s, id, C.diplomacy.rival.warAt)
      const certain = ch.suspicion >= C.rivals.warAt
      const notice = (marked(s, id, 'longNotice') ? C.diplomacy.rival.warningWithAgent : C.diplomacy.rival.warningTurns) - (s.turn - r.warned)
      const when = notice > 1 ? `in ${notice} turns` : 'next turn'
      const table = C.flags.diplomacyTable && hasMet(s, id)
      out.push({
        key: `warning:${ch.id}`, group: 'warning', type: 2, title: `${ch.name} will be at war with you ${when}`, short: notice > 1 ? `War in ${notice} turns` : 'War next turn',
        body: `${grievances(s, id)} ${warOn() ? `They would go to war to ${aimWords(s, rivalAim(s, ch), 'them')}. ` : ''}${lift && !certain ? `A gift of ${lift.gold} gold would hold them back.` : certain ? 'They hold the raids on their ships to be yours, and nothing sent now will change that.' : table ? 'A deal at the table may still hold them back.' : hasMet(s, id) ? 'Their sheet says why, line by line.' : 'You have not met them, so there is no one to send word to.'}`,
        party: id, magnitude: 20, since: r.warned, opens: table && !certain ? 'table' : 'party',
        choices: lift && !certain ? [{ label: `Send ${lift.gold} gold`, action: { t: 'gift', party: id, gift: { gold: lift.gold } } }] : [],
      })
    }
    return out
  },
}

export { COMPANY, charterParty, crewParty, partyOf, hasMet, recordOf, diplomacyOf, agreementsWith }
