// The ledgers' own store: who has been met, what each party remembers, the agreements in force and
// good faith. Build brief "diplomacy and conquest", section 6. This file only keeps and fetches; what
// a ledger adds up to, who is met when and what a gift is worth are in src/sim/diplomacy.ts.
//
// It imports nothing but the state and the constants, so any system (the market, the rivals, the
// predecessors, the naval rules) can note something in a ledger without importing diplomacy and
// making a circle. The functions that write are called only from inside applyAction: by an action,
// or by a system in the turn.

import type { GameState, Diplomacy, PartyRecord, PartyId, LedgerLine, LedgerKind, Agreement, AgreementTerm, Charter, Message, GoodId } from './state'
import { C } from './constants'

export const COMPANY: PartyId = 'company'

/** The goods the rival charters trade in, and the third of them each lives by, by its place among
 *  the charters. Kept here, where anything can read it without a circle of imports. */
export const RIVAL_GOODS: GoodId[] = ['timber', 'ore', 'metal', 'linen', 'cordage', 'dye', 'attar', 'horses', 'flax', 'hemp', 'madder']
export function livesBy(id: number): GoodId[] {
  return RIVAL_GOODS.filter((_, i) => i % C.rivals.count === (id - 1) % C.rivals.count)
}
export const charterParty = (id: number): PartyId => `charter:${id}`
export const crewParty = (id: number): PartyId => `crew:${id}`

/** What a party id names: a rival charter by its index, a Crew settlement by its id, or the Company. */
export function partyOf(id: PartyId): { kind: 'charter' | 'crew' | 'company'; n: number } {
  if (id === COMPANY) return { kind: 'company', n: 0 }
  const [k, n] = id.split(':')
  return { kind: k === 'crew' ? 'crew' : 'charter', n: Number(n) }
}

export function emptyDiplomacy(): Diplomacy {
  return { parties: {}, goodFaith: 0, kept: 0, broken: 0, meeting: null, meetingTurn: 0, agreements: [], nextAgreement: 1, story: 0, messages: [], nextMessage: 1, between: [], wears: {}, captures: [], wars: {}, falls: [], owed: 0, bounty: null, struck: null }
}

function emptyRecord(): PartyRecord {
  return { sighted: null, at: null, met: null, answer: null, lines: [], wear: {}, marks: {}, gifts: [], warned: null, told: [], agent: null, raiderSeen: null, offers: 0, plan: null, maps: 0, pulled: null, gone: null }
}

/** The diplomacy block, made if the state has none and every field a later build added filled in:
 *  a save from before diplomacy, or from an earlier phase of it, loads with nobody met and nothing
 *  remembered, and meets each party at its next sighting. Writes; call it only where writing is
 *  allowed. */
export function ensureDiplomacy(s: GameState): Diplomacy {
  const d = s.diplomacy ?? (s.diplomacy = emptyDiplomacy())
  const blank = emptyDiplomacy()
  for (const k of Object.keys(blank) as (keyof Diplomacy)[]) if (d[k] === undefined) (d as unknown as Record<string, unknown>)[k] = blank[k]
  for (const id of Object.keys(d.parties)) {
    const r = d.parties[id], fresh = emptyRecord()
    for (const k of Object.keys(fresh) as (keyof PartyRecord)[]) if (r[k] === undefined) (r as unknown as Record<string, unknown>)[k] = fresh[k]
  }
  return d
}

const NOBODY: PartyRecord = Object.freeze(emptyRecord()) as PartyRecord
const NOTHING: Diplomacy = Object.freeze(emptyDiplomacy()) as Diplomacy

/** The diplomacy block for reading: the state's own, or an empty one that is never written to. */
export function diplomacyOf(s: GameState): Diplomacy {
  return s.diplomacy ?? NOTHING
}

/** A party's record for reading. Never written through: a party nothing is kept about has none. */
export function recordOf(s: GameState, id: PartyId): PartyRecord {
  return s.diplomacy?.parties[id] ?? NOBODY
}

/** A party's record for writing, made if there is none. */
export function record(s: GameState, id: PartyId): PartyRecord {
  const d = ensureDiplomacy(s)
  return d.parties[id] ?? (d.parties[id] = emptyRecord())
}

export function hasMet(s: GameState, id: PartyId): boolean {
  return recordOf(s, id).met !== null
}

/** Remember something about the player: a line with its weight, for so many turns. A line with the
 *  same key replaces the one before, so a memory is refreshed rather than stacked. */
export function remember(s: GameState, id: PartyId, key: string, text: string, weight: number, turns: number, kind: LedgerKind = 'word') {
  const r = record(s, id)
  const line: LedgerLine = { key, text, weight, kind, since: s.turn, until: s.turn + turns }
  r.lines = [...r.lines.filter(l => l.key !== key), line]
}

/** An effect with an end, by name: the crowding that wears faster, the alarm that rises slower. */
export function mark(s: GameState, id: PartyId, name: string, turns: number) {
  record(s, id).marks[name] = s.turn + turns
}

/** Whether a named effect still runs with a party. */
export function marked(s: GameState, id: PartyId, name: string): boolean {
  const until = recordOf(s, id).marks[name]
  return until !== undefined && until > s.turn
}

/** The agreements in force with a party, or one of a kind. */
export function agreementsWith(s: GameState, id: PartyId): Agreement[] {
  return diplomacyOf(s).agreements.filter(a => a.party === id)
}
export function inForce(s: GameState, id: PartyId, term: AgreementTerm): Agreement | undefined {
  return diplomacyOf(s).agreements.find(a => a.party === id && a.term === term)
}

/** Put an agreement in force with a party. One of the same term, bound the same way and about the
 *  same good replaces the one before, so a term renewed is one agreement and not two. */
export function agree(s: GameState, id: PartyId, term: AgreementTerm, turns: number, more: Partial<Agreement> = {}): Agreement {
  const d = ensureDiplomacy(s)
  const a: Agreement = { id: d.nextAgreement++, party: id, term, since: s.turn, until: more.open ? C.diplomacy.table.forever : s.turn + turns, ...more }
  d.agreements = [...d.agreements.filter(x => !(x.party === id && x.term === term && (x.by ?? 'both') === (a.by ?? 'both') && x.good === a.good)), a]
  return a
}

/** Each kind of agreement in a couple of words. */
export const AGREED: Record<AgreementTerm, string> = {
  line: 'a line', recall: 'raiders kept home', passage: 'passage', purchase: 'a standing purchase', tribute: 'gold every turn',
  pact: 'a defence pact', jointWar: 'a war together', truce: 'a truce', agent: 'an agent', pledge: 'a pledge of ships', floor: 'a price kept up',
  protection: 'a warden posted', crewTribute: 'tribute under threat',
}

/** An agreement as a sentence names it: "the line", "the standing purchase of linen". */
export function agreementName(a: Agreement): string {
  return a.term === 'purchase' ? `the standing purchase of ${a.good}` : a.term === 'floor' ? `the price kept up on ${a.good}` : a.term === 'recall' ? 'the recall of raiders' : a.term === 'tribute' ? 'the gold paid every turn' : AGREED[a.term].replace(/^an? /, 'the ')
}

/** Whether a term binds the player: theirs to keep, and theirs to break. */
export function bindsYou(a: Agreement): boolean { return (a.by ?? 'both') !== 'them' }
/** Whether a term binds the party it was agreed with. */
export function bindsThem(a: Agreement): boolean { return (a.by ?? 'both') !== 'you' }

/** A tile the player agreed to leave alone when a rival asked: nobody works it until the time is up
 *  (a demand to pull back, build brief section 7). */
export function pulledBack(s: GameState, tile: number): boolean {
  const d = s.diplomacy
  if (!d) return false
  for (const r of Object.values(d.parties)) if (r.pulled && r.pulled.until > s.turn && r.pulled.tiles.includes(tile)) return true
  return false
}

/** The price the player has agreed to keep a good above, with anyone: nothing of it is consigned
 *  while the Company pays less. Null where no such agreement is in force. */
export function priceFloor(s: GameState, good: string): number | null {
  let floor: number | null = null
  for (const a of diplomacyOf(s).agreements) if (a.term === 'floor' && a.good === good && a.price !== undefined) floor = Math.max(floor ?? 0, a.price)
  return floor
}

/** How much of a good the player has promised to send each turn under standing purchases. */
export function promised(s: GameState, good: string): number {
  let n = 0
  for (const a of diplomacyOf(s).agreements) if (a.term === 'purchase' && a.by === 'you' && a.good === good) n += a.amount ?? 0
  return n
}

/** The charter whose line a settlement founded on a tile would cross: one with a line in force and
 *  a settlement of its own within the line's reach of the tile. Null where it would cross none. */
export function lineCrossedAt(s: GameState, tile: number): Charter | null {
  const w = s.world.width, x = tile % w, z = Math.floor(tile / w)
  for (const ch of s.charters) {
    if (ch.player || !inForce(s, charterParty(ch.id), 'line')) continue
    if (s.settlements.some(st => st.owner === ch.id && Math.max(Math.abs((st.tile % w) - x), Math.abs(Math.floor(st.tile / w) - z)) <= C.diplomacy.line.radius)) return ch
  }
  return null
}

/** The word from a party that is waiting for an answer, if any. */
export function openMessage(s: GameState, id: PartyId): Message | undefined {
  return diplomacyOf(s).messages.find(m => m.party === id)
}

/** Whether a party already has a card open: word waiting, a warning given, or its first meeting.
 *  At most one a party (build brief section 3, rule 1). */
export function hasCard(s: GameState, id: PartyId): boolean {
  const d = diplomacyOf(s)
  if (d.meeting === id || recordOf(s, id).warned !== null || d.messages.some(m => m.party === id)) return true
  // a settlement of theirs that has fallen and waits for the player's choice is their card too
  const { kind, n } = partyOf(id)
  return kind === 'charter' && d.falls.some(f => s.settlements[f]?.owner === n)
}

/** Send word that waits for an answer, with its deadline. Null, and nothing sent, where the party
 *  already has a card open or has not been met: one card a party, and nobody unmet writes. */
export function sendMessage(s: GameState, id: PartyId, m: Pick<Message, 'kind' | 'what'> & Partial<Message>): Message | null {
  if (!hasMet(s, id) || hasCard(s, id)) return null
  const d = ensureDiplomacy(s)
  const msg: Message = { id: d.nextMessage++, party: id, since: s.turn, until: s.turn + C.diplomacy.word.deadline, ...m }
  d.messages = [...d.messages, msg]
  return msg
}

/** Take a message off the table, answered or run out. */
export function closeMessage(s: GameState, id: number) {
  const d = ensureDiplomacy(s)
  d.messages = d.messages.filter(m => m.id !== id)
}

function faith(s: GameState, by: number) {
  const d = ensureDiplomacy(s)
  d.goodFaith = Math.max(C.diplomacy.goodFaith.min, Math.min(C.diplomacy.goodFaith.max, d.goodFaith + by))
}

/** An agreement that has run its length, kept: it ends, and good faith is the better for it where
 *  it bound the player, and no more than once in a while with any one party, so good faith is made
 *  by keeping one's word over time and not by counting papers. Returns whether it counted. */
export function keepAgreement(s: GameState, a: Agreement): boolean {
  const d = ensureDiplomacy(s)
  d.agreements = d.agreements.filter(x => x.id !== a.id)
  if (!bindsYou(a) || marked(s, a.party, 'kept')) return false
  d.kept++
  faith(s, C.diplomacy.goodFaith.kept)
  mark(s, a.party, 'kept', C.diplomacy.goodFaith.keptEvery)
  return true
}

/** An agreement broken by the player: it ends, its party remembers, and so does everyone, through
 *  good faith. `text` is the line its party's ledger carries. */
export function breakAgreement(s: GameState, a: Agreement, text: string) {
  const d = ensureDiplomacy(s)
  d.agreements = d.agreements.filter(x => x.id !== a.id)
  d.broken++
  faith(s, C.diplomacy.goodFaith.broken)
  remember(s, a.party, `broke:${a.term}`, text, C.diplomacy.agreement.brokenWeight, C.diplomacy.agreement.brokenTurns, a.term === 'line' || a.term === 'passage' ? 'ground' : a.term === 'recall' ? 'shipping' : a.term === 'purchase' || a.term === 'floor' ? 'prices' : 'word')
}

/** The Company's demand answered: the Company remembers, and so does every Crew settlement that has
 *  met the player, who weigh anything to do with the Company double. */
export function demandAnswered(s: GameState, accepted: boolean) {
  if (!C.flags.diplomacy) return
  const k = C.diplomacy.company, c = C.diplomacy.crewCompany
  remember(s, COMPANY, 'demand', accepted ? 'Accepted its higher charge' : 'Refused its higher charge', accepted ? k.accepted : k.refused, k.turns, 'revenue')
  for (const p of s.predecessors) {
    if (!hasMet(s, crewParty(p.id))) continue
    remember(s, crewParty(p.id), 'company', accepted ? 'You paid the Company what it asked' : 'You refused the Company', accepted ? c.accepted : c.refused, c.turns, 'company')
  }
}

/** A trade with a Crew settlement, remembered for a while. */
export function tradedWithCrew(s: GameState, crew: number) {
  if (!C.flags.diplomacy || !hasMet(s, crewParty(crew))) return
  remember(s, crewParty(crew), 'trade', 'Traded with them', C.diplomacy.crewTrade.weight, C.diplomacy.crewTrade.turns, 'word')
}
