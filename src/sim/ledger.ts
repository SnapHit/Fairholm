// The ledgers' own store: who has been met, what each party remembers, the agreements in force and
// good faith. Build brief "diplomacy and conquest", section 6. This file only keeps and fetches; what
// a ledger adds up to, who is met when and what a gift is worth are in src/sim/diplomacy.ts.
//
// It imports nothing but the state and the constants, so any system (the market, the rivals, the
// predecessors, the naval rules) can note something in a ledger without importing diplomacy and
// making a circle. The functions that write are called only from inside applyAction: by an action,
// or by a system in the turn.

import type { GameState, Diplomacy, PartyRecord, PartyId, LedgerLine, LedgerKind, Agreement, AgreementTerm, Charter } from './state'
import { C } from './constants'

export const COMPANY: PartyId = 'company'
export const charterParty = (id: number): PartyId => `charter:${id}`
export const crewParty = (id: number): PartyId => `crew:${id}`

/** What a party id names: a rival charter by its index, a Crew settlement by its id, or the Company. */
export function partyOf(id: PartyId): { kind: 'charter' | 'crew' | 'company'; n: number } {
  if (id === COMPANY) return { kind: 'company', n: 0 }
  const [k, n] = id.split(':')
  return { kind: k === 'crew' ? 'crew' : 'charter', n: Number(n) }
}

export function emptyDiplomacy(): Diplomacy {
  return { parties: {}, goodFaith: 0, kept: 0, broken: 0, meeting: null, meetingTurn: 0, agreements: [], nextAgreement: 1, story: 0 }
}

function emptyRecord(): PartyRecord {
  return { sighted: null, at: null, met: null, answer: null, lines: [], wear: {}, marks: {}, gifts: [], warned: null, told: [] }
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

export function agree(s: GameState, id: PartyId, term: AgreementTerm, turns: number): Agreement {
  const d = ensureDiplomacy(s)
  const a: Agreement = { id: d.nextAgreement++, party: id, term, since: s.turn, until: s.turn + turns }
  d.agreements = [...d.agreements.filter(x => !(x.party === id && x.term === term)), a]
  return a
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

function faith(s: GameState, by: number) {
  const d = ensureDiplomacy(s)
  d.goodFaith = Math.max(C.diplomacy.goodFaith.min, Math.min(C.diplomacy.goodFaith.max, d.goodFaith + by))
}

/** An agreement that has run its length, kept: it ends, and good faith is the better for it. */
export function keepAgreement(s: GameState, a: Agreement) {
  const d = ensureDiplomacy(s)
  d.agreements = d.agreements.filter(x => x.id !== a.id)
  d.kept++
  faith(s, C.diplomacy.goodFaith.kept)
}

/** An agreement broken by the player: it ends, its party remembers, and so does everyone, through
 *  good faith. `text` is the line its party's ledger carries. */
export function breakAgreement(s: GameState, a: Agreement, text: string) {
  const d = ensureDiplomacy(s)
  d.agreements = d.agreements.filter(x => x.id !== a.id)
  d.broken++
  faith(s, C.diplomacy.goodFaith.broken)
  remember(s, a.party, `broke:${a.term}`, text, C.diplomacy.agreement.brokenWeight, C.diplomacy.agreement.brokenTurns, a.term === 'line' ? 'ground' : a.term === 'recall' ? 'shipping' : 'word')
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
