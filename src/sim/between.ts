// The rivals' dealings with each other: lines, pacts and wars between the charters, shown in who
// you know. Build brief "diplomacy and conquest" (docs/builds), section 7. Phase 2 of six.
//
// The rivals are abstract, so what passes between them is too: each pair has what wears on it
// (crowding, Sable's raiders, the biggest of them looming over the rest), each rival has a view of
// each other that is the sum of those, and every so often a pair sits down. A line or a pact is
// signed when it is worth it to both by the table's own worths, one paying the other where it is
// worth more to one of them. Nothing is rolled: the same world gives the same dealings.
//
// A player who takes too much finds the others signing a defence pact that names them. A rival at
// war with another may ask the player to join it. A rival bound by a pact joins the war when its
// partner is attacked.
//
// This file imports nothing of the table or of word, so both can read it.

import type { GameState, TurnContext, Charter, RivalDeal } from './state'
import { C } from './constants'
import { dist } from './worldgen'
import { charterParty, diplomacyOf, ensureDiplomacy, hasMet, inForce, marked, mark, sendMessage } from './ledger'
import { standing } from './diplomacy'
import { besidePoints } from './war'

const B = () => C.diplomacy.between

/** The rivals still on the map: not fallen, and holding somewhere. */
export function livingRivals(s: GameState): Charter[] {
  return s.charters.filter(c => !c.player && !c.fell && s.settlements.some(x => x.owner === c.id))
}
const temper = (ch: Charter) => (ch.id - 1) % C.rivals.count
const holds = (s: GameState, id: number) => s.settlements.filter(x => x.owner === id).length
const key = (a: number, b: number, what: string) => `${Math.min(a, b)}-${Math.max(a, b)}:${what}`
const same = (d: RivalDeal, a: number, b: number) => (d.a === a && d.b === b) || (d.a === b && d.b === a)

/** What two rivals have between them, of one kind or any. */
export function dealBetween(s: GameState, a: number, b: number, term: RivalDeal['term']): RivalDeal | undefined {
  return diplomacyOf(s).between.find(d => d.term === term && same(d, a, b))
}

/** The rivals bound to a rival by a defence pact. */
export function pactPartners(s: GameState, id: number): number[] {
  return diplomacyOf(s).between.filter(d => d.term === 'pact' && (d.a === id || d.b === id)).map(d => d.a === id ? d.b : d.a)
}

/** Whether the rivals have signed a pact that names the player. */
export function coalition(s: GameState): RivalDeal[] {
  return diplomacyOf(s).between.filter(d => d.term === 'pact' && d.againstYou)
}

export interface ViewLine { text: string; weight: number }

/** What one rival makes of another, as a ledger of its own: each line with its weight, as the one
 *  whose view it is weighs it. Harrow weighs ground double, as it does with the player. */
export function rivalView(s: GameState, a: number, b: number): { value: number; lines: ViewLine[] } {
  const d = diplomacyOf(s)
  const A = s.charters[a], Bc = s.charters[b]
  const lines: ViewLine[] = []
  const add = (text: string, weight: number) => { if (weight) lines.push({ text, weight }) }
  const ground = temper(A) === 0 ? C.diplomacy.moved : 1
  const crowding = Math.round(d.wears[key(a, b, 'crowding')] ?? 0)
  add(`${Bc.name} crowd their ground`, -crowding * ground)
  if (temper(Bc) === 2) add("Sable's raiders trouble their ships", -Math.round(d.wears[key(a, b, 'raiding')] ?? 0))
  const most = Math.max(...livingRivals(s).map(c => holds(s, c.id)))
  if (holds(s, b) === most && holds(s, b) > holds(s, a) && livingRivals(s).filter(c => holds(s, c.id) === most).length === 1) add(`${Bc.name} hold the most ground here`, B().bigger * ground)
  if (d.between.some(x => x.term !== 'war' && same(x, a, b))) add('An agreement in force between them', C.diplomacy.agreement.inForce)
  if (d.between.some(x => x.term === 'war' && same(x, a, b))) add('At war with each other', C.diplomacy.warWeight)
  if ((d.wears[`${b}:bluff`] ?? 0) > s.turn) add(`${Bc.name} accused you of raiding and could not prove it`, C.diplomacy.word.bluff.weight)
  if (A.relation === 'war' && Bc.relation === 'war') add('Both at war with you', C.diplomacy.agreement.inForce)
  return { value: lines.reduce((x, l) => x + l.weight, 0), lines }
}

const known = (s: GameState, ...ids: number[]) => ids.some(id => hasMet(s, charterParty(id)))
const names = (s: GameState, a: number, b: number) => `${s.charters[a].name} and ${s.charters[b].name}`

/** One rival goes to war with another. Whatever they had agreed falls; whoever is bound to the one
 *  attacked by a defence pact joins it; and where that is the player, the one attacked calls on
 *  the pact. */
export function goToWar(s: GameState, a: number, b: number, ctx: TurnContext, depth = 0) {
  if (a === b || dealBetween(s, a, b, 'war')) return
  const d = ensureDiplomacy(s)
  d.between = d.between.filter(x => !same(x, a, b))
  d.between.push({ a, b, term: 'war', since: s.turn, until: s.turn + B().warTurns })
  if (known(s, a, b)) ctx.log({ kind: 'rival', text: `${s.charters[a].name} have gone to war with ${s.charters[b].name}.`, why: rivalView(s, a, b).lines.filter(l => l.weight < 0).map(l => `${l.text} (${l.weight})`).join('. ') || 'A pact, or a war fought beside someone, brought them in.' })
  if (depth < 2) for (const c of pactPartners(s, b)) if (c !== a) goToWar(s, c, a, ctx, depth + 1)
  callOnPacts(s)
}

/** A defence pact with the player: a rival attacked by another calls on it, once a war, as soon as
 *  it has no other card open. `a` of a war is the one that went to war, `b` the one attacked. */
export function callOnPacts(s: GameState) {
  if (!C.flags.diplomacyTable) return
  for (const x of diplomacyOf(s).between) {
    if (x.term !== 'war') continue
    const id = charterParty(x.b)
    if (!inForce(s, id, 'pact') || s.charters[x.a].relation === 'war' || marked(s, id, `called:${x.a}`)) continue
    if (sendMessage(s, id, { kind: 'call', what: 'pact', against: x.a })) mark(s, id, `called:${x.a}`, B().warTurns)
  }
}

/** A settlement taken by force, by the player: what a pact against them counts. */
export function noteCapture(s: GameState) {
  if (!C.flags.diplomacy) return
  ensureDiplomacy(s).captures.push(s.turn)
}

/** Whether the player has taken enough for the others to band together: so many settlements in so
 *  many turns, or a share of every settlement on the map. */
export function takesTooMuch(s: GameState): boolean {
  const k = B().coalition
  const caps = diplomacyOf(s).captures
  const all = s.settlements.length + s.predecessors.length
  return caps.filter(t => s.turn - t < k.within).length >= k.taken || (caps.length > 0 && caps.length >= Math.ceil(all * k.share))
}

/** What a line or a pact is worth to each of a pair, by the table's worths: what each gets less
 *  what it gives times the factor its view of the other sets. */
function surplus(s: GameState, a: number, b: number, term: 'line' | 'pact'): number {
  const W = C.diplomacy.table.worth, T = C.diplomacy.table
  const turns = term === 'line' ? T.turns.line : T.turns.pact
  const factor = Math.max(T.factor.least, T.factor.base - T.factor.perStanding * rivalView(s, a, b).value)
  if (term === 'line') return (temper(s.charters[a]) === 0 ? W.lineHarrow : W.line) * turns - W.line * turns * factor
  return W.pact * turns * holds(s, b) - W.pact * turns * holds(s, a) * factor
}

/** One turn of the rivals' dealings. */
export function betweenTurn(s: GameState, ctx: TurnContext) {
  const d = ensureDiplomacy(s)
  const w = s.world.width
  const rivals = livingRivals(s)
  // what has run its length is over
  for (const x of [...d.between]) {
    const gone = x.until <= s.turn || !rivals.some(c => c.id === x.a) || !rivals.some(c => c.id === x.b)
    if (!gone) continue
    d.between = d.between.filter(y => y !== x)
    if (x.term !== 'war' || gone && !(rivals.some(c => c.id === x.a) && rivals.some(c => c.id === x.b))) continue
    // peace between two of them is peace on terms: a line, and what had worn between them put down
    d.between.push({ a: x.a, b: x.b, term: 'line', since: s.turn, until: s.turn + C.diplomacy.table.turns.line })
    delete d.wears[key(x.a, x.b, 'crowding')]
    delete d.wears[key(x.a, x.b, 'raiding')]
    if (known(s, x.a, x.b)) ctx.log({ kind: 'rival', text: `${names(s, x.a, x.b)} have made peace, and agreed a line between them.`, why: 'A war between charters wears both down, and ends when neither can gain by it.' })
  }
  // what wears between each pair
  for (let i = 0; i < rivals.length; i++) for (let j = i + 1; j < rivals.length; j++) {
    const a = rivals[i].id, b = rivals[j].id
    const mineA = s.settlements.filter(x => x.owner === a), mineB = s.settlements.filter(x => x.owner === b)
    let pairs = 0
    for (const x of mineA) for (const y of mineB) if (dist(w, x.tile, y.tile) <= C.rivals.crowdingRadius) pairs++
    const wearOn = (what: string, on: number, rate: number, most: number) => {
      const k = key(a, b, what), was = d.wears[k] ?? 0
      const next = on > 0 ? Math.min(most, was + rate * on) : Math.max(0, was - C.diplomacy.wear.mend)
      if (next > 0) d.wears[k] = next
      else delete d.wears[k]
    }
    wearOn('crowding', dealBetween(s, a, b, 'line') ? 0 : pairs, C.diplomacy.wear.crowding, C.diplomacy.wear.crowdingMost)
    const sable = temper(rivals[i]) === 2 || temper(rivals[j]) === 2
    wearOn('raiding', sable && !dealBetween(s, a, b, 'pact') ? 1 : 0, B().raiding, B().raidingMost)
  }
  // a war between two of them wears both down
  for (const x of d.between) if (x.term === 'war') for (const id of [x.a, x.b]) s.charters[id].strength = Math.max(1, s.charters[id].strength - B().warDrain)
  // a rival bound by a pact joins the war when its partner is attacked by the player
  for (const x of [...d.between]) {
    if (x.term !== 'pact') continue
    for (const [att, other] of [[x.a, x.b], [x.b, x.a]]) {
      const A = s.charters[att], O = s.charters[other]
      if (A.relation !== 'war' || O.relation === 'war' || !marked(s, charterParty(att), 'attacked')) continue
      // a truce with the player is kept: its partner's war is not its own while it stands
      if (inForce(s, charterParty(other), 'truce')) continue
      O.relation = 'war'
      mark(s, charterParty(other), 'joined', C.diplomacy.table.forever)
      ctx.log({ kind: 'war', text: `${O.name} have joined the war against you.`, why: `Their defence pact with ${A.name}: each joins the war if the other is attacked.` })
    }
  }
  // one of them declares on another at its worst
  for (const A of rivals) for (const Bc of rivals) {
    if (A.id === Bc.id || dealBetween(s, A.id, Bc.id, 'war') || dealBetween(s, A.id, Bc.id, 'pact')) continue
    if (rivalView(s, A.id, Bc.id).value <= B().warAt && !marked(s, charterParty(A.id), `fought:${Bc.id}`)) {
      goToWar(s, A.id, Bc.id, ctx)
      // one war a pair in a long while: the peace that follows holds for as long again
      mark(s, charterParty(A.id), `fought:${Bc.id}`, B().warTurns * 2)
      mark(s, charterParty(Bc.id), `fought:${A.id}`, B().warTurns * 2)
    }
  }
  // each pair sits down now and then, and signs what is worth it to both
  for (let i = 0; i < rivals.length; i++) for (let j = i + 1; j < rivals.length; j++) {
    const a = rivals[i].id, b = rivals[j].id
    if ((s.turn + a * 5 + b * 3) % B().talkEvery !== 0) continue
    if (dealBetween(s, a, b, 'war')) continue
    if (rivalView(s, a, b).value <= B().tenseAt || rivalView(s, b, a).value <= B().tenseAt) continue
    if (!dealBetween(s, a, b, 'line') && (d.wears[key(a, b, 'crowding')] ?? 0) >= 0.5 && surplus(s, a, b, 'line') + surplus(s, b, a, 'line') >= 0) {
      d.between.push({ a, b, term: 'line', since: s.turn, until: s.turn + C.diplomacy.table.turns.line })
      const payer = surplus(s, a, b, 'line') > surplus(s, b, a, 'line') ? a : b
      const paid = Math.min(surplus(s, a, b, 'line'), surplus(s, b, a, 'line')) < 0
      if (known(s, a, b)) ctx.log({ kind: 'rival', text: `${names(s, a, b)} have agreed a line between them.`, why: paid ? `${s.charters[payer].name} paid for it: a line is worth more to one of them than the other.` : 'A line was worth it to both.' })
    } else if (!dealBetween(s, a, b, 'pact') && surplus(s, a, b, 'pact') >= 0 && surplus(s, b, a, 'pact') >= 0) {
      d.between.push({ a, b, term: 'pact', since: s.turn, until: s.turn + C.diplomacy.table.turns.pact })
      if (known(s, a, b)) ctx.log({ kind: 'rival', text: `${names(s, a, b)} have signed a defence pact.`, why: 'Each joins the war if the other is attacked.' })
    }
  }
  // a player who takes too much finds the others signing a pact that names them
  if (takesTooMuch(s) && !coalition(s).length) {
    for (let i = 0; i < rivals.length; i++) for (let j = i + 1; j < rivals.length; j++) {
      const a = rivals[i].id, b = rivals[j].id
      if (dealBetween(s, a, b, 'war')) continue
      d.between = d.between.filter(x => !(x.term === 'pact' && same(x, a, b)))
      d.between.push({ a, b, term: 'pact', since: s.turn, until: s.turn + B().coalition.turns, againstYou: true })
      ctx.log({ kind: 'rival', text: `${names(s, a, b)} have signed a defence pact. They name you as the reason.`, why: `You have taken ${diplomacyOf(s).captures.length === 1 ? 'a settlement' : `${diplomacyOf(s).captures.length} settlements`} by force. Attack either, and the other joins the war.` })
    }
  }
  callOnPacts(s)
  // a rival at war with another may ask the player to join it
  if (C.flags.diplomacyTable) for (const x of d.between) {
    if (x.term !== 'war') continue
    for (const [asker, foe] of [[x.a, x.b], [x.b, x.a]]) {
      const id = charterParty(asker)
      const A = s.charters[asker], F = s.charters[foe]
      if (A.relation !== 'peace' || F.relation === 'war' || !hasMet(s, id) || !hasMet(s, charterParty(foe))) continue
      if (marked(s, id, 'askedJoin') || inForce(s, id, 'jointWar') || inForce(s, charterParty(foe), 'pact')) continue
      if (standing(s, id) < C.diplomacy.word.offerAt) continue
      const gold = Math.min(Math.floor(A.gold), Math.floor(C.diplomacy.table.worth.jointWarPoint * besidePoints(s, asker, 'you') / C.diplomacy.table.factor.base / 10) * 10)
      const sent = sendMessage(s, id, { kind: 'offer', what: 'jointWar', against: foe, deal: { give: [], ask: gold > 0 ? [{ kind: 'gold', amount: gold }] : [], both: [{ kind: 'jointWar', against: foe }] } })
      // once a war: asked and answered
      if (sent) mark(s, id, 'askedJoin', B().warTurns)
    }
  }
}
