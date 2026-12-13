// The Company and the declaration. Build brief "diplomacy and conquest" (docs/builds), section 10,
// with section 12's lines for the voice. Phase 5 of six.
//
// The Company has a face: its assessor for this coast, met at the first demand and the one who
// brings every demand after it. A demand can now be countered as well as accepted or refused: part
// of it paid in goods at the Company's price, or time bought. His is the face on the Company's cut
// of a conquest and on its bounty for the Crew's cores, each a line in the dispatch.
//
// And at the declaration, diplomacy pays out. A charter that pledged its ships sends them the day
// the charter is torn up; the pick by chance is the fallback, for a charter at peace when nobody
// pledged. A settlement of the Crew that joined fields its wardens as the player's units. A bitter
// settlement kept with no garrison opens its gates to the first wave that lands near it.
//
// This file keeps those rules. The demand itself, its schedule and what accepting and refusing do
// are in src/sim/market.ts; the waves are in src/sim/fleet.ts; what becomes of a settlement that
// changes hands is in src/sim/war.ts. Everything here that writes is called from inside applyAction.

import type { GameState, TurnContext, GoodId, Settlement, Charter, Unit, PartyId, QueueChoice } from './state'
import { GOODS } from './state'
import { C } from './constants'
import { neighbours8, dist } from './worldgen'
import { makeUnit, isArmed, isAfloat } from './units'
import { COMPANY, charterParty, crewParty, ensureDiplomacy, inForce, hasMet, promised, recordOf } from './ledger'

/** Whether the Company has its assessor's counter-offers and the declaration pays out what
 *  diplomacy earned: the diplomacy flag and its own. */
export function companyOn(): boolean { return C.flags.diplomacy && C.flags.diplomacyCompany }

/** A share of a hundred as points: whole where it is whole, and with its half where it is not. */
export function points(share: number): string {
  return String(Math.round(share * 1000) / 10)
}

const list = (parts: string[]) => parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`

// ---- the demand, and its two counter-offers ----------------------------------------------------------

/** How many turns after this one the demand that is open can still be answered on: at nought,
 *  this turn is the last, and silence when it ends is acceptance. */
export function demandLeft(s: GameState): number {
  const d = s.company.demand
  if (!d) return 0
  return d.turnOffered + C.market.demandDeadline + (d.extended ?? 0) - s.turn
}

/** The time left to answer, as the card and the sheet say it. */
export function demandTime(s: GameState): string {
  const left = demandLeft(s)
  return left <= 0 ? 'This is the last turn to answer' : left === 1 ? 'One more turn to answer' : `${left} more turns to answer`
}

/** Whether this is the first demand, at which the assessor is met. */
export function firstDemand(s: GameState): boolean {
  const d = s.company.demand
  const met = recordOf(s, COMPANY).met
  return !!d && (met === null || met >= d.turnOffered)
}

export interface GoodsPart { settlement: number; good: GoodId; amount: number; worth: number }

/** What the assessor would take in part payment: goods from the player's stores worth the sum at
 *  the Company's price. The good the demand is about first, then whatever is held most of by
 *  worth, from the fullest store. Never what a colony cannot spare, what the Company has struck
 *  from the charter, or what is promised to someone else under a standing purchase. Null where the
 *  stores do not hold that much. */
export function goodsForDemand(s: GameState): GoodsPart[] | null {
  const d = s.company.demand
  if (!d) return null
  const K = C.company
  const mine = s.settlements.filter(x => x.owner === 0 && !x.occupied)
  const price = (g: GoodId) => s.market.tables[0][g].price
  const held = (g: GoodId) => mine.reduce((a, st) => a + st.stock[g], 0)
  const takes = GOODS.filter(g => C.market.goods[g].traded && !K.keeps.includes(g) && !s.company.embargoed.includes(g) && promised(s, g) === 0 && price(g) > 0 && held(g) > 0)
  takes.sort((a, b) => Number(b === d.good) - Number(a === d.good) || held(b) * price(b) - held(a) * price(a) || GOODS.indexOf(a) - GOODS.indexOf(b))
  let need = K.goods.worth
  const parts: GoodsPart[] = []
  for (const g of takes) {
    for (const st of [...mine].sort((a, b) => b.stock[g] - a.stock[g] || a.id - b.id)) {
      if (need <= 0) break
      const amount = Math.min(st.stock[g], Math.ceil(need / price(g)))
      if (amount <= 0) continue
      parts.push({ settlement: st.id, good: g, amount, worth: amount * price(g) })
      need -= amount * price(g)
    }
    if (need <= 0) break
  }
  return need <= 0 ? parts : null
}

/** Goods to be handed over, in words: "40 linen and 12 dye from The Landing, and 8 dye from Carrick". */
export function goodsWords(s: GameState, parts: GoodsPart[]): string {
  const by = new Map<number, string[]>()
  for (const p of parts) by.set(p.settlement, [...(by.get(p.settlement) ?? []), `${p.amount} ${p.good}`])
  return list([...by.entries()].map(([id, goods]) => `${list(goods)} from ${s.settlements[id]?.name ?? 'your stores'}`))
}

/** What the charge rises by where part of a demand is paid in goods. */
export function riseInGoods(rise: number): number {
  return Math.round(rise * (1 - C.company.goods.share) * 1000) / 1000
}

export type Counter = 'goods' | 'time'

/** Why a counter-offer cannot be made to the demand that is open, or null where it can. */
export function counterProblem(s: GameState, how: Counter): string | null {
  const d = s.company.demand
  if (!d) return 'The Company is not asking for anything at present.'
  if (!companyOn()) return 'The assessor takes yes or no in this build.'
  if (how === 'goods') return goodsForDemand(s) ? null : `Your stores do not hold ${C.company.goods.worth} gold's worth of goods he would take.`
  if (d.extended) return 'He has given you time once already.'
  if (s.charters[0].gold < C.company.time.gold) return `It would take ${C.company.time.gold} gold.`
  return null
}

/** Buy time: the deadline moves for a price, once a demand. The goods counter is answered in
 *  src/sim/market.ts, which keeps what accepting a demand does. */
export function buyTime(s: GameState, ctx: TurnContext) {
  const problem = counterProblem(s, 'time')
  if (problem) throw new Error(problem)
  const d = s.company.demand!
  const T = C.company.time
  s.charters[0].gold -= T.gold
  d.extended = T.turns
  ctx.log({ kind: 'company', party: COMPANY, text: `You paid the assessor ${T.gold} gold for time. The demand waits ${T.turns} turns more.`, why: 'Time is bought once a demand. When it runs out, silence is still acceptance.' })
}

/** What the assessor says when he brings a demand: his own introduction the first time. */
export function demandWords(s: GameState): string {
  const d = s.company.demand
  if (!d) return ''
  const rise = points(d.rise)
  const pts = rise === '1' ? 'point' : 'points'
  if (d.extended) return `You have had your time. Your charge is going up ${rise} ${pts}. I can still take part of it in goods.`
  if (firstDemand(s)) return `I'm the Company's assessor for this coast. Your charge is going up ${rise} ${pts}. I can take part of it in goods, or give you time, at a price.`
  return `The Company has looked at your account again. Your charge is going up ${rise} ${pts}. I can take part of it in goods, or give you time, at a price.`
}

/** The answers to the demand that is open, each with one line saying what it does: Accept, the two
 *  counter-offers where each can be made (a card never offers what would change nothing, decision
 *  194), and Refuse. With the Company's flag off, Accept and Refuse as they were. */
export function demandChoices(s: GameState): QueueChoice[] {
  const d = s.company.demand
  if (!d) return []
  const now = points(s.company.charge)
  const accept: QueueChoice = { label: 'Accept', hint: `The charge rises from ${now} to ${points(s.company.charge + d.rise)} per cent, for good.`, action: { t: 'answerDemand', accept: true } }
  const shielded = s.company.embargoShield > 0
  const refuse: QueueChoice = {
    label: companyOn() ? 'Refuse' : `Refuse, lose ${d.good}`,
    hint: shielded ? 'Your signatory blocks the embargo that would follow. Your people remember the refusal as grievance.' : `The Company strikes ${d.good} from your charter, and your people remember the refusal as grievance.`,
    action: { t: 'answerDemand', accept: false },
  }
  if (!companyOn()) return [accept, refuse]
  const out = [accept]
  const parts = goodsForDemand(s)
  if (parts) {
    const less = riseInGoods(d.rise)
    out.push({ label: 'Pay part in goods', hint: `He takes ${goodsWords(s, parts)}: ${C.company.goods.worth} gold's worth at the Company's price. The charge rises to ${points(s.company.charge + less)} per cent, not ${points(s.company.charge + d.rise)}.`, action: { t: 'answerDemand', accept: true, counter: 'goods' } })
  }
  if (counterProblem(s, 'time') === null) {
    const T = C.company.time
    out.push({ label: 'Buy time', hint: `${T.gold} gold, and the demand waits ${T.turns} turns more. Nothing else changes yet.`, action: { t: 'answerDemand', accept: true, counter: 'time' } })
  }
  out.push(refuse)
  return out
}

/** Why the counter-offers that are not among the answers are not, for the demand's sheet. */
export function countersMissing(s: GameState): string[] {
  if (!companyOn() || !s.company.demand) return []
  return (['goods', 'time'] as Counter[]).map(c => counterProblem(s, c)).filter((x): x is string => x !== null)
}

// ---- at the declaration: pledged ships ----------------------------------------------------------------

/** The charters whose pledge of ships is in force and would be kept if the charter were torn up
 *  now: not at war with the player, and still on this coast. */
export function pledgers(s: GameState): Charter[] {
  return s.charters.filter(c => !c.player && !c.fell && c.relation !== 'war' && s.settlements.some(x => x.owner === c.id) && !!inForce(s, charterParty(c.id), 'pledge'))
}

/** How many of a fleet of so many units the next pledge kept would stop, where `came` have been
 *  kept already: a share for the first, and each further one counts half the one before. */
export function pledgeStops(fleet: number, came: number): number {
  const P = C.company.pledge
  return Math.floor(fleet * P.share * Math.pow(P.halving, came))
}

/** Water for a charter's ships to lie on off a settlement: beside it where the Company's own ship
 *  does not berth, or a tile further out. */
function roadstead(s: GameState, st: Settlement, n: number): number[] {
  const w = s.world.width, h = s.world.height
  const water = (t: number) => s.world.tiles[t].terrain === 'water'
  const open = (t: number) => neighbours8(w, h, t).filter(water).length
  const near = neighbours8(w, h, st.tile).filter(water)
  const ring = new Set<number>()
  for (const t of near) for (const m of neighbours8(w, h, t)) if (water(m) && !near.includes(m) && dist(w, m, st.tile) === 2) ring.add(m)
  // the outer ring first, the most open water first, so they stand off the shore; then beside it
  const out = [...ring].sort((a, b) => open(b) - open(a) || a - b)
  const all = [...out, ...near.sort((a, b) => open(b) - open(a) || a - b)]
  const taken = new Set(s.units.map(u => u.tile))
  const free = all.filter(t => !taken.has(t))
  return (free.length >= n ? free : all).slice(0, n)
}

/** Every charter with a pledge in force sends its ships: so many of the recall fleet's units never
 *  sail, the pledge is kept and ends, and its hulls come to lie off the Landing. Called when the
 *  charter is torn up, and each turn after for a pledge that was not kept then (a game saved by an
 *  earlier build). Returns how many came. */
export function pledgesCome(s: GameState, ctx: TurnContext): number {
  const d = s.declaration
  const pool = s.company.fleetPool
  if (!companyOn() || !d || !d.declared || d.won || d.lost || !pool) return 0
  const P = C.company.pledge
  const dip = ensureDiplomacy(s)
  let n = 0
  for (const ch of pledgers(s)) {
    const came = d.pledged ?? (d.pledged = [])
    const fleet = pool.length + came.reduce((a, c) => a + c.units, 0)
    const units = Math.min(pool.length, pledgeStops(fleet, came.length))
    pool.splice(pool.length - units, units)
    came.push({ charter: ch.id, units })
    if (d.intervened === null) d.intervened = ch.id
    const id = charterParty(ch.id)
    dip.agreements = dip.agreements.filter(a => !(a.party === id && a.term === 'pledge'))
    // its hulls lie off the Landing, or off whichever settlement of the player's is on the water
    const landing = s.settlements.find(x => x.owner === 0 && x.tile === s.charters[0].landing) ?? s.settlements.find(x => x.owner === 0)
    const berths = landing ? roadstead(s, landing, P.ships) : []
    for (const tile of berths) {
      const u = makeUnit(s, ch.id, 'cutter', tile, null)
      u.pledged = s.turn
      u.order = { kind: 'reserve' }
      s.units.push(u)
    }
    const k = (ch.id - 1) % C.rivals.count
    const who = C.diplomacy.directors[k]
    ctx.log({
      kind: 'war', party: id, tile: berths[0] ?? landing?.tile,
      text: `${who} kept the pledge. ${ch.name}'s ships have put out between you and the Company${landing && berths.length ? `, and ${berths.length === 1 ? 'one lies' : `${berths.length} lie`} off ${landing.name}` : ''}. ${units === 1 ? 'One of the recall fleet' : `${units} of the recall fleet`} will never sail: ${pool.length} still to come.`,
      why: `A pledge of ships is kept the day you declare. The first one kept stops ${Math.round(P.share * 100)} per cent of the fleet, and each one after it half as much as the one before.`,
    })
    n++
  }
  return n
}

/** A charter's hulls lying off the Landing under a pledge go home when the war is over, or when
 *  their charter is at war with the player or gone from this coast. */
export function pledgedShipsHome(s: GameState, ctx: TurnContext) {
  const d = s.declaration
  const over = !d || d.won || d.lost
  for (const ch of s.charters) {
    if (ch.player) continue
    const ships = s.units.filter(u => u.owner === ch.id && u.pledged !== undefined)
    if (!ships.length) continue
    const gone = ch.fell || ch.relation === 'war' || !s.settlements.some(x => x.owner === ch.id)
    if (!over && !gone) continue
    s.units = s.units.filter(u => !ships.includes(u))
    if (over && !gone) ctx.log({ kind: 'rival', party: charterParty(ch.id), text: `${ch.name}'s ships have gone home. The pledge was kept to the end.`, tile: ships[0].tile })
  }
}

/** Whether a unit is a charter's hull lying off the Landing under a pledge: it neither raids nor
 *  is hunted, and the naval turn leaves it where it lies. */
export function isPledgedShip(u: Unit): boolean { return u.pledged !== undefined }

// ---- at the declaration: the wardens of settlements that joined -----------------------------------

/** The settlements of the player's that joined from the Crew and have wardens still to field. */
export function wardensToField(s: GameState): { st: Settlement; n: number; mounted: boolean }[] {
  const out: { st: Settlement; n: number; mounted: boolean }[] = []
  for (const st of s.settlements) {
    const c = st.crewOf
    if (st.owner !== 0 || st.occupied || !c || c.how !== 'joined' || c.fielded !== undefined) continue
    const p = s.predecessors[c.crew]
    const n = c.wardens ?? C.crew.wardens.base
    if (n > 0) out.push({ st, n, mounted: c.mounted ?? (p?.teaches === 'madder' || n >= C.crew.wardens.mountedAt) })
  }
  return out
}

/** A settlement that joined fields its wardens as the player's units: they stand in it, of militia
 *  strength on foot and an outrider's mounted, and are the player's to move from then on. */
export function fieldWardens(s: GameState, ctx: TurnContext): number {
  if (!companyOn() || !s.declaration?.declared) return 0
  let fielded = 0
  for (const { st, n, mounted } of wardensToField(s)) {
    const c = st.crewOf!
    for (let i = 0; i < n; i++) {
      const u = makeUnit(s, 0, mounted ? 'mountedWarden' : 'warden', st.tile, null)
      if (c.hardened) u.quality = 'hardened'
      u.home = st.id
      u.order = { kind: 'garrison', settlement: st.id }
      s.units.push(u)
    }
    c.fielded = s.turn
    fielded += n
    const p = s.predecessors[c.crew]
    const names = C.diplomacy.speakers
    const who = p ? names[p.id % names.length] : 'Their speaker'
    const what = n === 1 ? (mounted ? 'One mounted warden stands' : 'One warden stands') : `${n} ${mounted ? 'mounted wardens' : 'wardens'} stand`
    ctx.log({
      kind: 'war', party: p ? crewParty(p.id) : undefined, settlement: st.id, tile: st.tile,
      text: `${who} of ${st.name} has sent the wardens to stand with you. ${what} in ${st.name}, yours to move.`,
      why: `A settlement of the Crew that joined you fields its wardens when you declare: ${mounted ? "of an outrider's strength, mounted" : 'of militia strength, on foot'}${c.hardened ? ', and hardened' : ''}. One beaten goes home.`,
    })
  }
  return fielded
}

// ---- at the declaration: bitter gates -------------------------------------------------------------

/** Whether a settlement of the player's is kept, still bitter, and has nobody under arms inside. */
export function bitterAndOpen(s: GameState, st: Settlement): boolean {
  if (st.owner !== 0 || !st.bitter || st.bitter.until <= s.turn) return false
  return s.units.filter(u => u.owner === 0 && u.tile === st.tile && isArmed(u.kind) && !isAfloat(u.kind)).length < C.war.fall.garrison
}

/** The settlements that would open their gates to a wave landing on a tile: kept, bitter, with no
 *  garrison, and within reach of it. */
export function gatesAt(s: GameState, tile: number): Settlement[] {
  if (!companyOn()) return []
  return s.settlements.filter(st => bitterAndOpen(s, st) && dist(s.world.width, st.tile, tile) <= C.company.gates.reach)
}

/** The settlements that would open their gates were a wave to land near them now, for the cards
 *  that warn of it: kept, bitter and ungarrisoned, once the charter is torn up. */
export function gatesAtRisk(s: GameState): Settlement[] {
  if (!companyOn() || !s.declaration?.declared || s.declaration.won || s.declaration.lost) return []
  return s.settlements.filter(st => bitterAndOpen(s, st))
}

/** Whose face a line of the dispatch is shown with, where a party is named and has been met. */
export function faceOf(s: GameState, party: PartyId | undefined): PartyId | null {
  return party !== undefined && C.flags.diplomacy && (party === COMPANY || hasMet(s, party)) ? party : null
}
