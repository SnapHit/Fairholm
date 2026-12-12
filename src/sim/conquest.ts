// Conquest: declaring war with an aim, the turn of every war, the cards a war brings, and how a
// rival makes up its mind what it is fighting for and when it has had enough. Build brief
// "diplomacy and conquest" (docs/builds), section 8, with section 12's lines for the voice. Phase 3.
//
// The rules a war runs by, and what becomes of a settlement that falls, are in src/sim/war.ts. This
// file is the system round them: each turn it brings the wars on record up to date, runs every
// siege's hold down, ends an occupation nobody is standing in, counts a bitter settlement's turns
// without a garrison, adds what a blockade and an ally are worth to the meter, and sends word when a
// charter wants peace: on the player's terms, on its own, or a truce with each keeping what it holds.
//
// Every war can be ended. A rival names what it wants when it declares and asks for peace the
// moment it has it; it never storms the player's first settlement, which can only be besieged
// until it asks for terms, and then the terms are the rival's own aim and no more; and a war that
// has run long with nothing settled brings an offer of a truce.

import type { GameState, TurnContext, QueueItem, Charter, WarAim, Deal, Settlement, PartyId } from './state'
import type { System } from './turn'
import { C } from './constants'
import { dist } from './worldgen'
import { isArmed } from './units'
import { charterParty, partyOf, hasMet, hasCard, record, diplomacyOf, ensureDiplomacy, mark, marked, sendMessage, inForce, agreementsWith, agree } from './ledger'
import { ledger } from './diplomacy'
import { attackedParty, strike, purseOf } from './table'
import {
  warOn, warWith, beginWar, endWar, moveMeter, aimWords, aimMet, concedes, theyHaveWon, theyWantOut, onTheCoast, holderOf, holdOf, siegeRate,
  turnsToTerms, besiegerOf, asksTerms, soldiersAt, about, settlementFalls, settleOccupations, rises, keptPeople, freedTo, companyCutOf, goneIfLast,
} from './war'

const mine = (s: GameState) => s.settlements.filter(x => x.owner === 0)
const theirs = (s: GameState, id: number) => s.settlements.filter(x => x.owner === id)
const popOf = (s: GameState, id: number) => theirs(s, id).reduce((a, st) => a + st.abstractPop, 0)
const living = (s: GameState, ch: Charter) => !ch.player && !ch.fell && theirs(s, ch.id).length > 0

// ---- aims --------------------------------------------------------------------------------------------

/** The most a charter can be made to pay: so much for each of its abstract people, the price of a
 *  passage, in whole steps. */
export function payMost(s: GameState, id: number): number {
  const A = C.war.aims
  return Math.floor(popOf(s, id) * A.payPerPerson / A.payStep) * A.payStep
}

/** Why an aim cannot be named against a charter, or null where it can. */
export function aimProblem(s: GameState, id: number, aim: WarAim): string | null {
  switch (aim.kind) {
    case 'take': {
      const st = s.settlements[aim.settlement]
      if (!st || st.owner !== id) return 'That is not one of their settlements.'
      if (!st.seen && holderOf(st) !== 0) return 'Your people have never seen it.'
      return null
    }
    case 'coast': {
      const st = s.settlements[aim.settlement]
      if (!st || st.owner !== 0) return 'That is not one of your settlements.'
      if (!onTheCoast(s, id, aim.settlement).length) return `None of theirs stands within ${C.war.aims.coastRadius} tiles of it.`
      return null
    }
    case 'pay': {
      const most = payMost(s, id)
      if (!(aim.gold > 0)) return 'No sum named.'
      if (aim.gold > most) return `No more than ${most} gold: ${C.war.aims.payPerPerson} for each of their people.`
      return null
    }
    case 'raiding': return null
    case 'stand': return 'That is not an aim of yours.'
  }
}

/** The aims the player could name against a charter, each ready to declare with: every settlement
 *  of theirs that has been seen, every stretch of coast they crowd, a sum, and their raiding. */
export function aimChoices(s: GameState, id: number): WarAim[] {
  const out: WarAim[] = []
  for (const st of theirs(s, id)) if (st.seen || holderOf(st) === 0) out.push({ kind: 'take', settlement: st.id })
  for (const st of mine(s)) if (onTheCoast(s, id, st.id).length) out.push({ kind: 'coast', settlement: st.id })
  const most = payMost(s, id)
  if (most > 0) out.push({ kind: 'pay', gold: Math.max(C.war.aims.payStep, Math.floor(most / 2 / C.war.aims.payStep) * C.war.aims.payStep) })
  out.push({ kind: 'raiding' })
  return out.filter(a => aimProblem(s, id, a) === null)
}

/** What a rival goes to war for, read from what it holds against the player: ground, and it means
 *  to take the settlement of the player's nearest its own, never the first; shipping, and it means
 *  to end the player's raiding; anything else, and it means to be paid. A charter brought in by a
 *  pact stands with its partner. */
export function rivalAim(s: GameState, ch: Charter): WarAim {
  const id = charterParty(ch.id)
  const d = diplomacyOf(s)
  const R = C.war.rival
  // brought in by a defence pact with a charter the player attacked
  const partner = d.between.filter(x => x.term === 'pact' && (x.a === ch.id || x.b === ch.id)).map(x => x.a === ch.id ? x.b : x.a).find(p => s.charters[p]?.relation === 'war')
  if (partner !== undefined && marked(s, id, 'joined')) return { kind: 'stand', with: partner }
  const worst = ledger(s, id).filter(l => l.weight < 0 && l.key !== 'war').sort((a, b) => a.weight - b.weight)[0]
  const people = mine(s).reduce((a, st) => a + st.colonists.length, 0)
  const pay: WarAim = { kind: 'pay', gold: Math.max(R.payPerPerson * 2, Math.min(R.payMost, Math.round(people * R.payPerPerson / 10) * 10)) }
  if (worst?.kind === 'shipping') return { kind: 'raiding' }
  if (worst?.kind === 'ground') {
    const own = theirs(s, ch.id)
    const w = s.world.width
    const near = (tile: number) => Math.min(...own.map(x => dist(w, x.tile, tile)))
    const st = mine(s).filter(x => x.tile !== s.charters[0].landing && !x.occupied).sort((a, b) => near(a.tile) - near(b.tile))[0]
    if (st && own.length) return { kind: 'take', settlement: st.id }
  }
  return pay
}

// ---- the terms a war ends on ------------------------------------------------------------------------

const truce = (): Deal => ({ give: [], ask: [], both: [{ kind: 'truce' }] })
const tens = (n: number) => Math.floor(n / 10) * 10

/** Peace on the player's terms: a truce, and what the player went to war for. With no aim named,
 *  what the player holds of theirs. */
export function yourTerms(s: GameState, id: number): Deal {
  const deal = truce()
  const aim = warWith(s, id)?.aim ?? null
  const ch = s.charters[id]
  const cede = (st: Settlement) => { if (st.owner === id && !deal.ask.some(t => t.kind === 'cede' && t.settlement === st.id)) deal.ask.push({ kind: 'cede', settlement: st.id }) }
  if (!aim) for (const st of theirs(s, id)) { if (st.occupied?.by === 0) cede(st) }
  else if (aim.kind === 'take') { const st = s.settlements[aim.settlement]; if (st) cede(st) }
  else if (aim.kind === 'coast') { const home = s.settlements[aim.settlement]; if (home) for (const st of theirs(s, id)) if (dist(s.world.width, st.tile, home.tile) <= C.war.aims.coastRadius && (st.occupied?.by === 0 || theirs(s, id).filter(x => holderOf(x) === id).length > 1)) cede(st) }
  else if (aim.kind === 'pay') { const gold = tens(Math.min(aim.gold, purseOf(s, ch))); if (gold > 0) deal.ask.push({ kind: 'gold', amount: gold }) }
  else if (aim.kind === 'raiding') { if (!agreementsWith(s, charterParty(id)).some(a => a.term === 'recall' && a.by !== 'you')) deal.ask.push({ kind: 'recall' }) }
  return deal
}

/** Peace on a charter's terms: a truce, and what it went to war for. What it holds of the player's
 *  for the peace comes back with it. */
export function theirTerms(s: GameState, id: number): Deal {
  const deal = truce()
  const aim = warWith(s, id)?.theirAim ?? null
  if (aim?.kind === 'pay') { const gold = tens(Math.min(aim.gold, s.charters[0].gold)); if (gold > 0) deal.give.push({ kind: 'gold', amount: gold }) }
  else if (aim?.kind === 'raiding') { if (!agreementsWith(s, charterParty(id)).some(a => a.term === 'recall' && a.by !== 'them')) deal.give.push({ kind: 'recall' }) }
  return deal
}

/** A truce with each keeping what it holds: what either has occupied is handed over for good. */
export function truceAsHeld(s: GameState, id: number): Deal {
  const deal = truce()
  for (const st of s.settlements) {
    if (st.owner === id && st.occupied?.by === 0) deal.ask.push({ kind: 'cede', settlement: st.id })
    if (st.owner === 0 && st.occupied?.by === id) deal.give.push({ kind: 'cede', settlement: st.id })
  }
  return deal
}

/** What the peace would hand back that its terms do not name, in a sentence, or nothing. */
export function returnsWords(s: GameState, id: number, deal: Deal): string {
  if (!deal.both.some(t => t.kind === 'truce')) return ''
  const named = (side: 'give' | 'ask') => deal[side].filter(t => t.kind === 'cede').map(t => t.settlement)
  const back = s.settlements.filter(st => st.owner === 0 && st.occupied?.by === id && !named('give').includes(st.id)).map(st => st.name)
  const out = s.settlements.filter(st => st.owner === id && st.occupied?.by === 0 && !named('ask').includes(st.id)).map(st => st.name)
  const list = (xs: string[]) => xs.length <= 1 ? xs[0] : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`
  return [back.length ? `${list(back)} ${back.length === 1 ? 'comes' : 'come'} back to you.` : '', out.length ? `${list(out)} ${out.length === 1 ? 'goes' : 'go'} back to them.` : ''].filter(Boolean).join(' ')
}

// ---- actions -----------------------------------------------------------------------------------------

/** Why war cannot be declared on a party, or null where it can. */
export function declareProblem(s: GameState, id: PartyId): string | null {
  if (!warOn()) return 'Declaring war with an aim is not in this build yet.'
  const { kind, n } = partyOf(id)
  const ch = kind === 'charter' ? s.charters[n] : null
  if (!ch || ch.player) return 'War is declared on a charter.'
  if (!living(s, ch)) return 'There is no one there to go to war with.'
  if (!hasMet(s, id)) return 'You have not met them yet.'
  if (ch.relation === 'war') return 'You are at war with them already.'
  if (!mine(s).length) return 'You have nowhere to fight from yet.'
  return null
}

/** Declare war on a charter, naming what it is for. An action like any other: it can be undone
 *  within the turn. What was agreed with them is broken by it, as by an attack. */
export function declareWar(s: GameState, id: PartyId, aim: WarAim, ctx: TurnContext) {
  const problem = declareProblem(s, id)
  if (problem) throw new Error(problem)
  const ch = s.charters[partyOf(id).n]
  const why = aimProblem(s, ch.id, aim)
  if (why) throw new Error(why)
  ch.relation = 'war'
  record(s, id).warned = null
  beginWar(s, ch.id, 'you', aim, rivalAim(s, ch))
  ctx.log({
    kind: 'war', text: `You have declared war on ${ch.name}, to ${aimWords(s, aim, 'you')}.`,
    why: `They make peace on your terms when your aim is met or the war meter reaches ${C.war.meter.peaceAt}. They fight to ${aimWords(s, warWith(s, ch.id)!.theirAim!, 'them')}.`, tile: theirs(s, ch.id)[0]?.tile,
  })
  attackedParty(s, id, ctx)
  mark(s, id, 'attacked', C.diplomacy.table.forever)
  ensureDiplomacy(s).messages = diplomacyOf(s).messages.filter(m => m.party !== id)
}

/** Name an aim in a war that began without one: by an attack, a pact called on, or their doing. */
export function nameAim(s: GameState, id: PartyId, aim: WarAim, ctx: TurnContext) {
  const ch = s.charters[partyOf(id).n]
  const w = ch ? warWith(s, ch.id) : null
  if (!ch || !w) throw new Error('You are not at war with them.')
  if (w.aim) throw new Error('This war has its aim already.')
  const why = aimProblem(s, ch.id, aim)
  if (why) throw new Error(why)
  w.aim = aim
  ctx.log({ kind: 'war', text: `Your aim in the war with ${ch.name}: to ${aimWords(s, aim, 'you')}.`, why: `They make peace on your terms when it is met or the war meter reaches ${C.war.meter.peaceAt}.` })
}

/** Take a settlement that has asked for terms, as it stands, with no fight. */
export function takeSurrender(s: GameState, settlement: number, ctx: TurnContext) {
  const st = s.settlements[settlement]
  if (!st || asksTerms(s, st) !== 0) throw new Error('It has not asked for terms, or your siege no longer stands.')
  settlementFalls(s, st, 0, ctx, null, 'terms')
}

// ---- the turn ----------------------------------------------------------------------------------------

/** The Landing has asked a charter for terms: the war ends on that charter's terms, there and then,
 *  with what the purse has where it cannot pay them in full. The first settlement is never taken. */
function landingTerms(s: GameState, st: Settlement, id: number, ctx: TurnContext) {
  const ch = s.charters[id]
  const deal = theirTerms(s, id)
  ctx.log({ kind: 'war', text: `${st.name} could hold no longer and asked ${ch.name} for terms.`, why: 'Your first settlement is never taken: when its hold runs out under a siege, the war ends on their terms.', settlement: st.id, tile: st.tile })
  st.hold = 1
  try { strike(s, charterParty(id), deal, ctx, true) } catch { plainPeace(s, id, ctx) }
}

/** Peace with no table to sit at: with a charter the player has never met, or where the terms
 *  cannot be put. A truce, their soldiers home, and what was held handed back. */
function plainPeace(s: GameState, id: number, ctx: TurnContext) {
  const ch = s.charters[id]
  const party = charterParty(id)
  ch.relation = 'peace'
  record(s, party).warned = null
  delete record(s, party).marks['attacked']
  delete record(s, party).marks['joined']
  agree(s, party, 'truce', C.diplomacy.table.turns.truce)
  s.units = s.units.filter(u => !(u.owner === id && isArmed(u.kind)))
  settleOccupations(s, id, ctx)
  endWar(s, id)
  ctx.log({ kind: 'rival', text: `${ch.name} have made peace with you: a truce for ${C.diplomacy.table.turns.truce} turns.` })
}

function sieges(s: GameState, ctx: TurnContext) {
  for (const st of s.settlements) {
    const by = besiegerOf(s, st)
    if (by === null) {
      if (st.hold !== undefined) { st.hold = Math.min(1, st.hold + siegeRate(st)); if (st.hold >= 1) delete st.hold }
      continue
    }
    const was = holdOf(st)
    st.hold = Math.max(0, was - siegeRate(st))
    if (st.hold < 1e-9) st.hold = 0
    const holder = holderOf(st)
    if (by === 0) {
      if (st.hold === 0 && was > 0) ctx.log({ kind: 'war', text: `${st.name} asks for terms.`, why: 'Its hold has run out under your siege. Take it as it stands, with no fight, while the siege stands.', tile: st.tile })
      else if (was >= 1) ctx.log({ kind: 'war', text: `Your siege of ${st.name} has begun. It will ask for terms in ${turnsToTerms(st)} turns${st.buildings.works ? ', behind its works' : ''}.`, why: `Two armed units beside a settlement, or one and a flagged armed ship, besiege it. It loses a part of its hold each turn: four turns in the open, two more for each tier of works.`, tile: st.tile })
      continue
    }
    if (st.hold === 0) {
      if (holder === 0 && st.owner === 0 && st.tile === s.charters[0].landing) landingTerms(s, st, by, ctx)
      else settlementFalls(s, st, by, ctx, null, 'terms')
    } else if (was >= 1 && holder === 0) {
      ctx.log({ kind: 'war', text: `${s.charters[by].name} have laid siege to ${st.name}. It holds for ${turnsToTerms(st) === 1 ? 'one more turn' : `${turnsToTerms(st)} more turns`}.`, why: 'Two of their armed units stand beside it. Drive one off and the siege is broken, and the hold comes back.', tile: st.tile, settlement: st.owner === 0 ? st.id : undefined })
    }
  }
}

/** A settlement held for the peace is held by soldiers: with none of the occupier's in it, it is
 *  its owner's again. */
function occupations(s: GameState, ctx: TurnContext) {
  const d = ensureDiplomacy(s)
  for (const st of s.settlements) {
    if (!st.occupied) continue
    const by = st.occupied.by
    if (soldiersAt(s, by, st.tile).length > 0) continue
    delete st.occupied
    d.falls = d.falls.filter(f => f !== st.id)
    if (by === 0) {
      const w = warWith(s, st.owner)
      if (w) { w.lost = Math.max(0, w.lost - 1); moveMeter(s, st.owner, -C.war.meter.settlement, `${st.name} was left unheld`) }
      ctx.log({ kind: 'loss', text: `${st.name} is ${s.charters[st.owner].name}'s again. No armed unit of yours stood in it.`, why: 'A settlement held for the peace is held by soldiers. With none in it, it goes back.', tile: st.tile })
    } else {
      moveMeter(s, by, C.war.meter.settlement, `${st.name} was left unheld`)
      ctx.log({ kind: 'war', text: `${st.name} is yours again. ${s.charters[by].name}'s soldiers have left it.`, tile: st.tile, settlement: st.id })
    }
  }
}

/** Bitterness wears off, and a bitter settlement with no garrison counts its turns toward rising. */
function bitterness(s: GameState, ctx: TurnContext) {
  const F = C.war.fall
  for (const st of s.settlements) {
    if (!st.bitter) continue
    if (st.owner !== 0) { delete st.bitter; continue }
    if (s.turn >= st.bitter.until) {
      delete st.bitter
      ctx.log({ kind: 'growth', text: `The people of ${st.name} are bitter no longer. They make what anyone would, and need no garrison.`, why: `${F.bitterTurns} turns have gone by since they were kept.`, settlement: st.id, tile: st.tile })
      continue
    }
    if (soldiersAt(s, 0, st.tile).length >= F.garrison) { st.bitter.idle = 0; continue }
    st.bitter.idle++
    if (st.bitter.idle >= F.riseAfter) rises(s, st, ctx)
  }
}

/** The charters fighting beside the player against a charter: one in a joint war against it, or one
 *  bound to the player by a defence pact and at war with it. */
export function besideYou(s: GameState, foe: number): Charter[] {
  const d = diplomacyOf(s)
  return s.charters.filter(c => !c.player && c.id !== foe && living(s, c) && c.relation !== 'war' && (
    inForce(s, charterParty(c.id), 'jointWar')?.against === foe
    || (!!inForce(s, charterParty(c.id), 'pact') && d.between.some(x => x.term === 'war' && ((x.a === c.id && x.b === foe) || (x.b === c.id && x.a === foe))))))
}

/** Send word that a charter wants peace, where it does and has no other card open. */
function sue(s: GameState, ch: Charter) {
  const id = charterParty(ch.id)
  if (!hasMet(s, id) || hasCard(s, id) || marked(s, id, 'peaceAsked')) return
  // a settlement of theirs asking for terms is their card for now
  if (theirs(s, ch.id).some(st => asksTerms(s, st) === 0)) return
  const send = (what: 'peace' | 'truce', deal: Deal, terms?: 'yours' | 'theirs') => {
    if (sendMessage(s, id, { kind: 'offer', what, deal, terms })) mark(s, id, 'peaceAsked', C.war.rival.askEvery)
  }
  if (concedes(s, ch.id)) send('peace', yourTerms(s, ch.id), 'yours')
  else if (theyHaveWon(s, ch.id)) send('peace', theirTerms(s, ch.id), 'theirs')
  else if (theyWantOut(s, ch.id)) send('truce', truceAsHeld(s, ch.id))
}

export const conquestSystem: System = {
  id: 'conquest',
  enabled: () => warOn(),
  resolve(s: GameState, ctx: TurnContext) {
    const d = ensureDiplomacy(s)
    const M = C.war.meter
    // the wars on record, brought up to date with who is at war
    for (const ch of s.charters) {
      if (ch.player) continue
      const w = warWith(s, ch.id)
      if (ch.relation === 'war' && living(s, ch)) {
        if (!w) {
          const aim = rivalAim(s, ch)
          beginWar(s, ch.id, 'them', null, aim)
          ctx.log({ kind: 'war', text: `${ch.name} mean to ${aimWords(s, aim, 'them')}.`, why: aim.kind === 'stand' ? 'A defence pact brought them in. They make peace when their partner does.' : `They will ask for peace when they have it, and offer a truce at ${C.war.meter.truceAt} on the war meter, if the war turns on them, or after ${C.war.rival.weary} turns with nothing settled.` })
        } else if (!w.theirAim) w.theirAim = rivalAim(s, ch)
      } else if (w) {
        settleOccupations(s, ch.id, ctx)
        endWar(s, ch.id)
      }
    }
    // a charter that came in beside a partner goes home when its partner makes peace
    for (const ch of s.charters) {
      const w = ch.player ? null : warWith(s, ch.id)
      if (!w || w.theirAim?.kind !== 'stand') continue
      const partner = s.charters[w.theirAim.with]
      if (partner && partner.relation === 'war' && living(s, partner)) continue
      ctx.log({ kind: 'rival', text: `${ch.name} were at war beside ${partner?.name ?? 'a partner'}, and that war is over.` })
      plainPeace(s, ch.id, ctx)
    }
    sieges(s, ctx)
    occupations(s, ctx)
    bitterness(s, ctx)
    for (const ch of s.charters) {
      const w = ch.player ? null : warWith(s, ch.id)
      if (!w || !living(s, ch)) { if (w) goneIfLast(s, ch.id, ctx); continue }
      // each turn a blockade of theirs holds
      if (w.blockade < M.blockadeMost) {
        const st = theirs(s, ch.id).find(x => holderOf(x) === ch.id && about(s, x, 0).ship)
        if (st) { w.blockade += M.blockade; moveMeter(s, ch.id, M.blockade, `Your blockade of ${st.name}`) }
      }
      // a charter fighting beside the player
      const B = C.war.beside
      for (const ally of besideYou(s, ch.id)) {
        const most = Math.min(B.most, Math.max(1, Math.floor(ally.strength / C.diplomacy.table.strengthPerParty)))
        if (w.beside >= most) break
        w.beside += B.perTurn
        moveMeter(s, ch.id, B.perTurn, `${ally.name} fight beside you`)
      }
      sue(s, ch)
    }
    void d
  },
  queueItems(s: GameState): QueueItem[] {
    const out: QueueItem[] = []
    const d = diplomacyOf(s)
    const F = C.war.fall
    for (const st of s.settlements) {
      // a settlement that has fallen: what happens to its people is the player's to decide
      if (d.falls.includes(st.id) && st.occupied?.by === 0 && st.owner > 0) {
        const ch = s.charters[st.owner]
        const pop = Math.round(st.abstractPop)
        const kept = keptPeople(st)
        const to = freedTo(s, st)
        const cut = companyCutOf(s, st)
        out.push({
          key: `fall:${st.id}`, group: 'fall', type: 2, title: `${st.name} has fallen`, short: `${st.name} has fallen`,
          body: `${pop} of ${ch.name}'s people are inside. What happens to them is yours to decide.${cut ? ` The Company takes ${cut} gold of the store if you take it.` : ''}`,
          party: charterParty(ch.id), tile: st.tile, magnitude: 40, since: st.occupied.since, opens: 'fall',
          choices: [
            { label: 'Keep them', hint: `${kept === 1 ? 'One joins' : `${kept} join`} you, bitter for ${F.bitterTurns} turns: half output, and a garrison of one armed unit, or they rise.`, action: { t: 'fall', settlement: st.id, choice: 'keep' } },
            { label: 'Let them go', hint: `${to ? `They walk to ${to.name}.` : 'They go home with their charter.'} You keep the buildings and the store, and the others think better of you.`, action: { t: 'fall', settlement: st.id, choice: 'free' } },
            { label: 'Hold it for the peace', hint: 'Occupy it. It counts toward your aim and can be handed back in the terms.', action: { t: 'fall', settlement: st.id, choice: 'hold' } },
          ],
        })
        continue
      }
      // a settlement of theirs whose hold has run out under the player's siege
      if (st.owner > 0 && holderOf(st) === st.owner && asksTerms(s, st) === 0) {
        const ch = s.charters[st.owner]
        out.push({
          key: `surrender:${st.id}`, group: 'surrender', type: 2, title: `${st.name} asks for terms`, short: `${st.name} asks for terms`,
          body: `“We can't hold. Take it as it stands, and no one else gets hurt.” ${Math.round(st.abstractPop)} of ${ch.name}'s people are inside. It is yours without a fight while your siege stands.`,
          party: charterParty(ch.id), tile: st.tile, magnitude: 30, since: s.turn, opens: 'party',
          choices: [{ label: 'Take it as it stands', hint: 'No fight. Then you decide what happens to its people.', action: { t: 'takeSurrender', settlement: st.id } }],
        })
      }
    }
    return out
  },
}

export { warOn, warWith, aimWords, aimMet, concedes, turnsToTerms, besiegerOf, holdOf, asksTerms, holderOf }
