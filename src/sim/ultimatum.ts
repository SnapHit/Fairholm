// An ultimatum before war. Build brief "diplomacy and conquest" (docs/builds), section 7, "Keeping
// and breaking", settled by the owner on 13 December 2026 after phase 3 and built in phase 4.
//
// Phases 1 and 2 found that one broken agreement with the charter whose temperament weighs it
// double was war at once (DECISIONS.md 219, 228). No break starts a war by itself any more. Where a
// break would take a charter to war, it sends word with a deadline instead: an ultimatum, in its
// director's voice, that names a price in gold and what silence means, with six turns to answer.
// Pay, and the break still counts in the ledger and in good faith, but standing stops short of war
// and the matter is closed. Refuse, or let the deadline pass, and the war begins with its aim. The
// table can be opened from the card, to offer goods or terms of the same worth instead.
//
// An ultimatum is word like any other (src/sim/word.ts): a message in the state, and a card
// derived from it. This file is the rule: when one is sent, what it asks, and what each answer does.

import type { GameState, TurnContext, Charter, Message, PartyId, AgreementTerm, Colonist } from './state'
import { C } from './constants'
import { dist } from './worldgen'
import { syncWorkedTiles } from './settlement'
import { defaultJob } from './labour'
import { charterParty, partyOf, recordOf, record, ensureDiplomacy, diplomacyOf, remember, mark, marked, sendMessage, closeMessage, openMessage } from './ledger'
import { ledger, standing } from './diplomacy'
import { rivalAim } from './conquest'
import { warOn, beginWar, aimWords } from './war'
import { warEnds } from './table'

const U = () => C.diplomacy.ultimatum

/** Whether a break sends an ultimatum, not a war: the diplomacy flag, word with a deadline, and its own. */
export function ultimatumOn(): boolean { return C.flags.diplomacy && C.flags.diplomacyTable && C.flags.diplomacyUltimatum }

/** The ultimatum waiting from a party, if there is one. */
export function openUltimatum(s: GameState, id: PartyId): Message | null {
  const m = openMessage(s, id)
  return m && m.kind === 'ultimatum' ? m : null
}

/** The broken agreement that is taking a charter to war, if that is what is doing it: a break it
 *  still remembers, without which its standing would be above where it declares, and which has not
 *  been settled already. Null where it would be at war whatever had been broken, or where nothing was. */
export function breakBehind(s: GameState, id: PartyId): AgreementTerm | null {
  if (!ultimatumOn() || marked(s, id, 'settled')) return null
  const lines = ledger(s, id)
  const broken = lines.filter(l => l.key.startsWith('broke:'))
  if (!broken.length) return null
  const sum = lines.reduce((a, l) => a + l.weight, 0)
  const without = sum - broken.reduce((a, l) => a + l.weight, 0)
  if (sum > C.diplomacy.rival.warAt || without <= C.diplomacy.rival.warAt) return null
  const newest = broken.slice().sort((a, b) => b.since - a.since)[0]
  return newest.key.slice('broke:'.length) as AgreementTerm
}

/** What an ultimatum asks in gold: the sum a war to make the player pay would ask, so much for each
 *  of the player's people, in tens, between its least and its most. */
export function ultimatumPrice(s: GameState): number {
  const R = C.war.rival
  const people = s.settlements.filter(x => x.owner === 0).reduce((a, st) => a + st.colonists.length, 0)
  return Math.max(R.payPerPerson * 2, Math.min(R.payMost, Math.round(people * R.payPerPerson / 10) * 10))
}

/** Every tile the player's people work inside a line's reach of a charter's settlements: for a
 *  line crossed, the line kept is these left unworked. */
export function workedInsideLine(s: GameState, ch: Charter): number[] {
  const w = s.world.width
  const own = s.settlements.filter(x => x.owner === ch.id)
  if (!own.length) return []
  const out: number[] = []
  for (const st of s.settlements) {
    if (st.owner !== 0) continue
    for (const c of st.colonists) if (c.job.kind === 'tile' && own.some(x => dist(w, x.tile, (c.job as { tile: number }).tile) <= C.diplomacy.line.radius)) out.push(c.job.tile)
  }
  return out.sort((a, b) => a - b)
}

/** A charter sends its ultimatum. Whatever else it had waiting gives way: one card a party. */
export function sendUltimatum(s: GameState, ch: Charter, broke: AgreementTerm, ctx: TurnContext): Message | null {
  const id = charterParty(ch.id)
  const d = ensureDiplomacy(s)
  d.messages = d.messages.filter(m => m.party !== id)
  record(s, id).warned = null
  const gold = ultimatumPrice(s)
  const tiles = broke === 'line' ? workedInsideLine(s, ch) : []
  const m = sendMessage(s, id, { kind: 'ultimatum', what: 'ultimatum', gold, broke, tiles, until: s.turn + U().deadline })
  if (!m) return null
  ctx.log({
    kind: 'rival', text: `${ch.name} have sent an ultimatum: ${gold} gold within ${U().deadline} turns${tiles.length ? ', and your people off the ground inside their line' : ''}, or war.`,
    why: 'A broken agreement no longer starts a war by itself. Pay, and it stops short of war. Refuse or say nothing, and they go to war for it.', tile: s.settlements.find(x => x.owner === ch.id)?.tile,
  })
  return m
}

/** Leave tiles alone for a time, as a charter asked: nobody works them until it is up, and whoever
 *  did is put to other work. */
export function leaveTiles(s: GameState, id: PartyId, tiles: number[], turns: number) {
  record(s, id).pulled = { tiles, until: s.turn + turns }
  for (const st of s.settlements) {
    if (st.owner !== 0) continue
    const moved: Colonist[] = st.colonists.filter(c => c.job.kind === 'tile' && tiles.includes(c.job.tile))
    if (!moved.length) continue
    for (const c of moved) c.job = { kind: 'idle' }
    syncWorkedTiles(s)
    for (const c of moved) { c.job = defaultJob(s, st); syncWorkedTiles(s) }
  }
}

/** The matter is closed: the break still counts, in the ledger and in good faith, but the charter's
 *  standing is put just above where it declares and stays there on that account for as long as it
 *  remembers the break. For a line crossed, the ground inside it is left alone as well. */
function close(s: GameState, m: Message, text: string) {
  const id = m.party
  const r = recordOf(s, id)
  const left = Math.max(1, ...r.lines.filter(l => l.key.startsWith('broke:')).map(l => l.until - s.turn))
  const lift = Math.max(1, C.diplomacy.rival.warAt + U().above - standing(s, id))
  remember(s, id, 'settled', text, lift, left)
  mark(s, id, 'settled', left)
  if (m.tiles?.length) leaveTiles(s, id, m.tiles, U().lineTurns)
  record(s, id).warned = null
  closeMessage(s, m.id)
}

/** Pay what an ultimatum asks. */
export function payUltimatum(s: GameState, m: Message, ctx: TurnContext) {
  const ch = s.charters[partyOf(m.party).n]
  const gold = m.gold ?? 0
  const you = s.charters[0]
  if (gold > you.gold) throw new Error(`There is not ${gold} gold in the purse. The table may take goods for the rest.`)
  you.gold -= gold
  ch.gold += gold
  const tiles = m.tiles?.length ?? 0
  close(s, m, `You paid ${gold} gold for what you broke`)
  ctx.log({
    kind: 'rival', text: `You paid ${ch.name} the ${gold} gold they asked${tiles ? `, and pulled your people off ${tiles === 1 ? 'the tile' : `the ${tiles} tiles`} inside their line for ${U().lineTurns} turns` : ''}. It stops short of war.`,
    why: 'The break still counts with them and in your good faith. The matter is closed: they will not send another ultimatum over it.',
  })
}

/** An ultimatum met at the table: a deal worth as much more to them than it costs them as the gold
 *  they asked settles it in the gold's place. Called when a deal is struck with a charter whose
 *  ultimatum is waiting. Returns whether it was settled. */
export function settleAtTable(s: GameState, id: PartyId, gets: number, gives: number, ctx: TurnContext): boolean {
  const m = openUltimatum(s, id)
  if (!m || gets - gives < (m.gold ?? 0) - 1e-9) return false
  const ch = s.charters[partyOf(id).n]
  close(s, m, 'You made good what you broke, at the table')
  ctx.log({ kind: 'rival', text: `${ch.name} took what you put on the table in place of the gold they asked. It stops short of war.`, why: 'A deal worth as much to them as the gold their ultimatum named settles it. The break still counts with them and in your good faith.' })
  return true
}

/** How far a deal on the table is from settling an ultimatum: what it is worth to them over what
 *  it costs them, against the gold they asked. Null where none is waiting. */
export function tableSettles(s: GameState, id: PartyId, gets: number, gives: number): { asked: number; worth: number; ok: boolean } | null {
  const m = openUltimatum(s, id)
  if (!m) return null
  const asked = m.gold ?? 0, worth = Math.round(gets - gives)
  return { asked, worth, ok: gets - gives >= asked - 1e-9 }
}

/** An ultimatum refused, in words or by silence: the war begins, with its aim. */
export function refuseUltimatum(s: GameState, m: Message, ctx: TurnContext, silent: boolean) {
  const ch = s.charters[partyOf(m.party).n]
  const id = m.party
  closeMessage(s, m.id)
  const aim = rivalAim(s, ch)
  ch.relation = 'war'
  record(s, id).warned = null
  if (warOn()) beginWar(s, ch.id, 'them', null, aim)
  ctx.log({
    kind: 'war', text: `${silent ? `${ch.name} had no answer to their ultimatum` : `You refused ${ch.name}'s ultimatum`}. They have declared war on you, to ${aimWords(s, aim, 'them')}.`,
    why: 'An ultimatum refused, or left unanswered, is war. They ask for peace when they have what they went to war for, and the table can end it sooner.',
  })
  warEnds(s, id, ctx)
}

/** Whether a machine player pays an ultimatum: when the purse can, and the war would cost more.
 *  A war to take a settlement costs what the settlement is worth; a war to be paid costs the sum
 *  and whatever is held for the peace meanwhile, so the gold now is never the dearer. */
export function worthPaying(s: GameState, m: Message): boolean {
  const gold = m.gold ?? 0
  if (gold > s.charters[0].gold) return false
  const ch = s.charters[partyOf(m.party).n]
  const aim = rivalAim(s, ch)
  if (aim.kind === 'take') {
    const st = s.settlements[aim.settlement]
    return !st || st.colonists.length * C.diplomacy.table.worth.cedePerson >= gold
  }
  return true
}

export { diplomacyOf }
