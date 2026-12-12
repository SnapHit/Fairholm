// War: what it is for, how it stands, and what becomes of a settlement that falls. Build brief
// "diplomacy and conquest" (docs/builds), section 8. Phase 3 of six.
//
// A war between the player and a charter is one record: who began it, what each wants out of it
// (an aim), and a meter from minus ten to ten that every fight, ship, blockade and settlement moves,
// with the last few things that moved it kept so the meter is a sum that can be read. A settlement
// is besieged while enough of the attacker's soldiers stand beside it, and its hold runs down turn
// by turn until it asks for terms; it can be stormed at any time. When one falls it is occupied,
// not yet taken, and the player chooses what happens to its people: keep them, let them go, or hold
// it for the peace. A rival takes a settlement of the player's under the same rules.
//
// This file keeps the state and the rules. The turn, the cards, the actions and how a rival makes
// up its mind are in src/sim/conquest.ts. Everything here that writes is called from inside
// applyAction: by an action, or by a system in the turn.

import type { GameState, TurnContext, Settlement, Unit, War, WarAim, Colonist } from './state'
import { C } from './constants'
import { isArmed, isAfloat, isArmedShip } from './units'
import { neighbours8, dist } from './worldgen'
import { sellPrice } from './market'
import { syncWorkedTiles } from './settlement'
import { defaultJob } from './labour'
import { ensureDiplomacy, diplomacyOf, charterParty, crewParty, COMPANY, hasMet, remember, record, livesBy, inForce } from './ledger'
import { crewWalkOut } from './crew'

/** Whether wars have aims, a meter, sieges and falls: the diplomacy flag and its own. */
export function warOn(): boolean { return C.flags.diplomacy && C.flags.diplomacyWar }

const M = () => C.war.meter
const F = () => C.war.fall

// ---- the record ------------------------------------------------------------------------------------

/** The war with a charter, or null where there is none on record. */
export function warWith(s: GameState, id: number): War | null {
  return diplomacyOf(s).wars[String(id)] ?? null
}

/** Put a war on record, or add to the one there what was not known: an aim named after it began. */
export function beginWar(s: GameState, id: number, by: 'you' | 'them', aim: WarAim | null = null, theirAim: WarAim | null = null): War {
  const d = ensureDiplomacy(s)
  const k = String(id)
  let w = d.wars[k]
  if (!w) w = d.wars[k] = { since: s.turn, by, aim: null, theirAim: null, meter: 0, blockade: 0, beside: 0, lost: 0, events: [] }
  if (aim && !w.aim) w.aim = aim
  if (theirAim && !w.theirAim) w.theirAim = theirAim
  return w
}

/** A war is over: its record goes. What was occupied is settled by whoever ends it. */
export function endWar(s: GameState, id: number) {
  const d = ensureDiplomacy(s)
  delete d.wars[String(id)]
}

/** Move a war's meter, and remember why. Does nothing where there is no war on record. */
export function moveMeter(s: GameState, id: number, by: number, text: string) {
  const w = warWith(s, id)
  if (!w || !by) return
  w.meter = Math.max(-M().most, Math.min(M().most, w.meter + by))
  w.events.push({ turn: s.turn, text, by })
  if (w.events.length > M().events) w.events.splice(0, w.events.length - M().events)
}

// ---- aims ------------------------------------------------------------------------------------------

/** An aim in a few words, after "to": "take Carrick", "make them pay 240 gold". `whose` says whose
 *  aim it is, since "them" is the other side either way. */
export function aimWords(s: GameState, aim: WarAim, whose: 'you' | 'them'): string {
  const name = (i: number) => s.settlements[i]?.name ?? 'a settlement'
  switch (aim.kind) {
    case 'take': return `take ${name(aim.settlement)}`
    case 'coast': return whose === 'you' ? `push them off the coast by ${name(aim.settlement)}` : `push you off the coast by ${name(aim.settlement)}`
    case 'pay': return whose === 'you' ? `make them pay ${aim.gold} gold` : `make you pay ${aim.gold} gold`
    case 'raiding': return whose === 'you' ? 'end their raiding' : 'end your raiding'
    case 'stand': return `stand with ${s.charters[aim.with]?.name ?? 'their ally'}`
  }
}

/** Whose a settlement is for now: the charter occupying it, or its owner. */
export function holderOf(st: Settlement): number { return st.occupied ? st.occupied.by : st.owner }

/** The settlements of a charter that stand within reach of a named settlement: what an aim to push
 *  them off a coast is about. Ones the other side already holds are not counted. */
export function onTheCoast(s: GameState, of: number, near: number): Settlement[] {
  const home = s.settlements[near]
  if (!home) return []
  return s.settlements.filter(x => x.owner === of && holderOf(x) === of && x.id !== near && dist(s.world.width, x.tile, home.tile) <= C.war.aims.coastRadius)
}

/** Whether an aim has been met on the ground. Taking is met by holding the place, kept or only
 *  occupied; a coast is met when none of theirs stands near; the rest are won on the meter alone. */
export function aimMet(s: GameState, id: number, side: 'you' | 'them'): boolean {
  const w = warWith(s, id)
  const aim = w ? (side === 'you' ? w.aim : w.theirAim) : null
  if (!aim) return false
  const mine = side === 'you' ? 0 : id, theirs = side === 'you' ? id : 0
  switch (aim.kind) {
    case 'take': { const st = s.settlements[aim.settlement]; return !!st && holderOf(st) === mine }
    case 'coast': return s.settlements[aim.settlement]?.owner === mine && onTheCoast(s, theirs, aim.settlement).length === 0
    default: return false
  }
}

/** Whether a charter makes peace on the player's terms: the player's aim is met, or the meter has
 *  reached the mark (section 8). */
export function concedes(s: GameState, id: number): boolean {
  const w = warWith(s, id)
  if (!w) return false
  return w.meter >= M().peaceAt || (w.aim !== null && aimMet(s, id, 'you'))
}

/** Whether a charter has what it went to war for and asks for peace on its own terms: its aim met
 *  on the ground, or, where it means to be paid or to end the player's raiding, a settlement of the
 *  player's in its hands to bargain with. */
export function theyHaveWon(s: GameState, id: number): boolean {
  const w = warWith(s, id)
  if (!w || !w.theirAim) return false
  if (aimMet(s, id, 'them')) return true
  return (w.theirAim.kind === 'pay' || w.theirAim.kind === 'raiding') && s.settlements.some(x => x.owner === 0 && x.occupied?.by === id)
}

/** Whether a charter offers a truce, each keeping what it holds (section 8): the meter is at the
 *  mark their way; it has lost two settlements; the war has run long with nothing settled; or it
 *  began the war and the meter has turned on it. */
export function theyWantOut(s: GameState, id: number): boolean {
  const w = warWith(s, id)
  if (!w) return false
  const R = C.war.rival
  return w.meter <= M().truceAt || w.lost >= M().lostSettlements || s.turn - w.since >= R.weary || (w.by === 'them' && w.meter >= R.turnedAt)
}

/** How many points of the war meter joining a war would add, which is what a joint war is worth at
 *  the table (section 7): a charter coming in beside the player adds a point for each war party it
 *  can field, to the most an ally adds; the player coming in beside a charter is reckoned at a
 *  point for each armed land unit the player fields. */
export function besidePoints(s: GameState, id: number, joining: 'you' | 'them'): number {
  const B = C.war.beside
  if (!warOn()) return C.diplomacy.table.worth.jointWarPoints
  if (joining === 'them') return Math.min(B.most, Math.max(1, Math.floor((s.charters[id]?.strength ?? 0) / C.diplomacy.table.strengthPerParty)))
  return Math.min(B.joinMost, Math.max(1, s.units.filter(u => u.owner === 0 && isArmed(u.kind) && !isAfloat(u.kind)).length))
}

// ---- sieges ----------------------------------------------------------------------------------------

/** How much longer a settlement holds, from one down to nought. */
export function holdOf(st: Settlement): number { return st.hold ?? 1 }

/** How much of its hold a settlement loses each turn it is besieged: one part in four, and two more
 *  parts for each tier of works. */
export function siegeRate(st: Settlement): number {
  return 1 / (C.war.siege.base + C.war.siege.perTier * st.buildings.works)
}

/** The turns a besieged settlement has left before it asks for terms. */
export function turnsToTerms(st: Settlement): number {
  return Math.max(0, Math.ceil(holdOf(st) / siegeRate(st) - 1e-9))
}

/** The armed land units of one owner on a tile: a garrison, or the soldiers who took a place. */
export function soldiersAt(s: GameState, owner: number, tile: number): Unit[] {
  return s.units.filter(u => u.owner === owner && u.tile === tile && isArmed(u.kind) && !isAfloat(u.kind))
}

function atWar(s: GameState, a: number, b: number): boolean {
  if (a === b || a < 0 || b < 0) return false
  const other = a === 0 ? b : b === 0 ? a : -1
  return other > 0 && s.charters[other]?.relation === 'war'
}

/** What one side has about a settlement: its armed land units on the tiles beside it, and whether
 *  a flagged armed ship of its own lies on the water there. */
export function about(s: GameState, st: Settlement, owner: number): { land: Unit[]; ship: boolean } {
  const beside = neighbours8(s.world.width, s.world.height, st.tile)
  const land = s.units.filter(u => u.owner === owner && isArmed(u.kind) && !isAfloat(u.kind) && beside.includes(u.tile))
  const ship = s.units.some(u => u.owner === owner && isArmedShip(u) && u.flagged && beside.includes(u.tile) && s.world.tiles[u.tile].terrain === 'water')
  return { land, ship }
}

/** Who is besieging a settlement, or null: two of an enemy's armed land units beside it, or one and
 *  a flagged armed ship blockading it. The enemy is whoever is at war with the one holding it. */
export function besiegerOf(s: GameState, st: Settlement): number | null {
  if (!warOn()) return null
  const holder = holderOf(st)
  if (holder < 0) return null
  const enemies = holder === 0 ? s.charters.filter(c => !c.player && c.relation === 'war').map(c => c.id) : atWar(s, 0, holder) ? [0] : []
  for (const e of enemies) {
    const a = about(s, st, e)
    if (a.land.length >= C.war.siege.units || (a.land.length >= 1 && a.ship)) return e
  }
  return null
}

/** Whether a settlement has asked for terms: its hold has run out, and the siege still stands. */
export function asksTerms(s: GameState, st: Settlement): number | null {
  if (holdOf(st) > 1e-9) return null
  return besiegerOf(s, st)
}

// ---- hands changing --------------------------------------------------------------------------------

function nearestOf(s: GameState, list: Settlement[], tile: number): Settlement | null {
  let best: Settlement | null = null
  for (const x of list) if (!best || dist(s.world.width, x.tile, tile) < dist(s.world.width, best.tile, tile)) best = x
  return best
}

/** The player's units standing in a place that is no longer theirs to stand in walk home. */
function walkHome(s: GameState, tile: number) {
  const home = nearestOf(s, s.settlements.filter(x => x.owner === 0 && !x.occupied && x.tile !== tile), tile)
  for (const u of s.units) if (u.owner === 0 && u.tile === tile && !isAfloat(u.kind)) { u.order = home ? { kind: 'goto', tile: home.tile } : null; u.path = [] }
}

/** A settlement becomes the player's, with so many colonists of free standing in it. */
export function becomeYours(s: GameState, st: Settlement, people: number) {
  const from = st.owner
  st.colonists = []
  for (let i = 0; i < people; i++) st.colonists.push({ id: s.nextId++, standing: 'free', speciality: null, job: { kind: 'idle' }, arrived: s.turn })
  st.abstractPop = 0
  st.seen = null
  st.orders.reviewed = false
  st.owner = 0
  delete st.occupied
  delete st.hold
  const d = ensureDiplomacy(s)
  d.falls = d.falls.filter(f => f !== st.id)
  for (const t of s.world.tiles) if (t.worked === st.id) t.owner = 0
  for (const n of neighbours8(s.world.width, s.world.height, st.tile)) if (s.world.tiles[n].owner === from) s.world.tiles[n].owner = 0
  s.world.tiles[st.tile].owner = 0
  s.world.tiles[st.tile].worked = st.id
  syncWorkedTiles(s)
  for (const c of st.colonists) { c.job = defaultJob(s, st); syncWorkedTiles(s) }
}

/** A settlement becomes a charter's: whoever lived there is its abstract people now, and anyone of
 *  the player's standing in it walks home. */
export function becomeTheirs(s: GameState, st: Settlement, to: number, people = Math.max(1, st.colonists.length)) {
  const from = st.owner
  st.abstractPop = Math.max(1, people)
  st.colonists = []
  st.buildQueue = []
  st.building = null
  st.education = null
  st.conditions = {}
  st.seen = { turn: s.turn, pop: st.abstractPop, buildings: { ...st.buildings } }
  delete st.occupied
  delete st.bitter
  delete st.hold
  const d = ensureDiplomacy(s)
  d.falls = d.falls.filter(f => f !== st.id)
  walkHome(s, st.tile)
  st.owner = to
  for (const t of s.world.tiles) if (t.worked === st.id) { t.owner = to; if (to !== 0) t.worked = null }
  for (const n of neighbours8(s.world.width, s.world.height, st.tile)) if (s.world.tiles[n].owner === from) s.world.tiles[n].owner = to
  s.world.tiles[st.tile].owner = to
  syncWorkedTiles(s)
  // a charter that had gone home is back on this coast
  if (to > 0) record(s, charterParty(to)).gone = null
}

/** What a rival's settlement holds when it falls. Its store is abstract until then: so much of each
 *  good its charter lives by for each of its people. Filled once, where the store stands empty. */
function fillStore(s: GameState, st: Settlement) {
  if (st.owner <= 0 || Object.values(st.stock).some(v => v > 0)) return
  // and never more than the store can hold, or it would spoil the turn it was taken
  const room = C.buildings.storage[st.buildings.storage] ?? C.buildings.storage[0]
  for (const g of livesBy(st.owner)) st.stock[g] += Math.min(room, Math.round(st.abstractPop * F().storePerPerson))
}

/** What a settlement's store is worth at the Company's price. */
export function storeWorth(s: GameState, st: Settlement): number {
  let v = 0
  for (const g of Object.keys(st.stock) as (keyof typeof st.stock)[]) if (C.market.goods[g].traded && g !== 'gold') v += st.stock[g] * sellPrice(s, g)
  return Math.round(v)
}

/** What the Company would take of a store, were it taken now. */
export function companyCutOf(s: GameState, st: Settlement): number {
  if (s.declaration?.declared) return 0
  return Math.round(storeWorth(s, st) * F().cut)
}

/** The Company takes its cut of a conquest: a share of the store's worth at its own price, paid at
 *  once, or charged against the next payment where the purse is short (section 8). */
export function companyCut(s: GameState, st: Settlement, ctx: TurnContext) {
  const cut = companyCutOf(s, st)
  if (cut <= 0) return
  const you = s.charters[0]
  const paid = Math.min(Math.floor(you.gold), cut)
  you.gold -= paid
  const d = ensureDiplomacy(s)
  d.owed += cut - paid
  ctx.log({
    kind: 'company', party: COMPANY, text: `The Company took its cut of ${st.name}: ${cut} gold, a quarter of what its store is worth${paid < cut ? `. The purse had ${paid}; the other ${cut - paid} comes out of your next payment` : ''}.`,
    why: 'By its books, whatever you take on this coast was taken with its money. The store is yours; a quarter of its worth at the Company\'s price is not.', settlement: st.id, tile: st.tile,
  })
}

/** Everyone the player has met hears of a conquest, and thinks the less of them for it, but a
 *  party at war with the one conquered, who thinks the better. One line a settlement. */
function heard(s: GameState, from: number, st: Settlement) {
  const d = diplomacyOf(s)
  const tell = (id: string, foe: boolean) => {
    if (!hasMet(s, id)) return
    remember(s, id, `conquest:${st.id}`, foe ? `You took ${st.name} from their enemy` : `You took ${st.name} by force`, foe ? F().heardFoe : F().heard, F().heardTurns)
  }
  for (const ch of s.charters) {
    if (ch.player || ch.id === from || !s.settlements.some(x => x.owner === ch.id)) continue
    const foe = d.between.some(x => x.term === 'war' && ((x.a === ch.id && x.b === from) || (x.b === ch.id && x.a === from))) || inForce(s, charterParty(ch.id), 'jointWar')?.against === from
    tell(charterParty(ch.id), foe)
  }
  for (const p of s.predecessors) tell(crewParty(p.id), false)
  tell(COMPANY, false)
}

/** A settlement taken by force, by the player: what a pact against them counts. */
export function captured(s: GameState) {
  ensureDiplomacy(s).captures.push(s.turn)
}

/** A charter with no settlement left is finished here: its ships and units go home, what was agreed
 *  with it falls, and it shows in who you know as gone. Returns whether it went. */
export function goneIfLast(s: GameState, id: number, ctx: TurnContext): boolean {
  if (id <= 0 || s.settlements.some(x => x.owner === id)) return false
  const d = ensureDiplomacy(s)
  const ch = s.charters[id]
  record(s, charterParty(id)).gone = s.turn
  record(s, charterParty(id)).warned = null
  s.units = s.units.filter(u => u.owner !== id)
  d.agreements = d.agreements.filter(a => a.party !== charterParty(id) && a.against !== id)
  d.messages = d.messages.filter(m => m.party !== charterParty(id) && m.against !== id)
  d.between = d.between.filter(x => x.a !== id && x.b !== id)
  endWar(s, id)
  ch.relation = 'peace'
  ctx.log({ kind: 'rival', text: `${ch.name} has lost its last settlement here. Its ships and people are going home.`, why: 'A charter with nowhere left to stand on this coast is finished here.' })
  return true
}

/** A settlement falls: by storm, once its last defender and then its people are beaten, or on terms,
 *  once a siege has run its hold out. `by` is who it falls to; `unit` the one that stormed it.
 *  What happens depends on whose it was and who held it:
 *  - a charter's, to the player: occupied, and the player chooses what happens to its people
 *  - one of the player's that a charter held, to the player: freed
 *  - a charter's own that the player held, or one the player kept from it, back to that charter
 *  - one of the player's, to a charter that went to war to take it: taken, and its people let go
 *  - any other of the player's, to a charter: held for the peace */
export function settlementFalls(s: GameState, st: Settlement, by: number, ctx: TurnContext, unit: Unit | null = null, how: 'storm' | 'terms' = 'storm') {
  const d = ensureDiplomacy(s)
  const holder = holderOf(st)
  const enemy = by === 0 ? (holder > 0 ? holder : st.owner) : by
  const ch = s.charters[enemy]
  const war = beginWar(s, enemy, by === 0 ? 'you' : 'them')
  const moveIn = (owner: number) => {
    const u = unit && unit.owner === owner && s.units.includes(unit) ? unit : about(s, st, owner).land.find(x => x.kind !== 'battery' && x.kind !== 'damagedBattery') ?? about(s, st, owner).land[0]
    if (!u) return
    u.tile = st.tile
    u.path = []
    u.order = owner === 0 ? { kind: 'reserve' } : null
  }
  st.hold = 1
  if (by === 0 && st.owner > 0) {
    // theirs, to the player: occupied until the player says what happens to its people
    const pop = Math.round(st.abstractPop)
    s.units = s.units.filter(u => !(u.owner === st.owner && u.tile === st.tile))
    fillStore(s, st)
    st.occupied = { by: 0, since: s.turn }
    st.seen = { turn: s.turn, pop: st.abstractPop, buildings: { ...st.buildings } }
    if (!d.falls.includes(st.id)) d.falls.push(st.id)
    war.lost++
    moveMeter(s, enemy, M().settlement, `${st.name} fell to you`)
    moveIn(0)
    heard(s, st.owner, st)
    ctx.log({ kind: 'war', text: `${st.name} has fallen. ${pop} of ${ch.name}'s people are inside. What happens to them is yours to decide.`, why: how === 'terms' ? 'Its hold ran out under your siege, and it asked for terms.' : 'Its last defender was beaten, and then its people.', tile: st.tile })
    return
  }
  if (by === 0) {
    // one of the player's own, freed from the charter that held it
    s.units = s.units.filter(u => !(u.owner === holder && u.tile === st.tile))
    delete st.occupied
    moveMeter(s, enemy, M().settlement, `You freed ${st.name}`)
    ctx.log({ kind: 'war', text: `${st.name} is yours again. ${ch.name}'s soldiers are out of it.`, tile: st.tile, settlement: st.id })
    return
  }
  if (st.owner === by) {
    // their own, which the player held for the peace: retaken
    walkHome(s, st.tile)
    delete st.occupied
    d.falls = d.falls.filter(f => f !== st.id)
    war.lost = Math.max(0, war.lost - 1)
    moveMeter(s, enemy, -M().settlement, `${ch.name} took ${st.name} back`)
    ctx.log({ kind: 'war', text: `${ch.name} took ${st.name} back. Your soldiers are out of it.`, why: 'A settlement held for the peace is theirs again the moment no one of yours stands in it.', tile: st.tile })
    return
  }
  // one of the player's
  const garrison = soldiersAt(s, 0, st.tile)
  const layDown = () => {
    // a garrison that gives the place up on terms lays down its arms and is its people again
    for (const u of garrison) {
      if (u.colonist) { u.colonist.job = { kind: 'idle' }; st.colonists.push(u.colonist) }
      s.units = s.units.filter(x => x !== u)
    }
  }
  if (st.bitter && st.bitter.from === by) {
    layDown()
    const people = st.colonists.length * F().peoplePer
    becomeTheirs(s, st, by, people)
    war.lost = Math.max(0, war.lost - 1)
    moveMeter(s, enemy, -M().settlement, `${ch.name} took ${st.name} back`)
    ctx.log({ kind: 'war', text: `${ch.name} took ${st.name} back. Its people opened the gates to them.`, why: 'They had not chosen you, and were still bitter.', tile: st.tile })
    return
  }
  const aim = war.theirAim
  if (aim && aim.kind === 'take' && aim.settlement === st.id) {
    // what they went to war for: taken, and its people let go to the player's nearest settlement
    layDown()
    const people: Colonist[] = st.colonists
    const to = nearestOf(s, s.settlements.filter(x => x.owner === 0 && x.id !== st.id && !x.occupied), st.tile)
    st.colonists = []
    becomeTheirs(s, st, by, 2)
    if (to) for (const c of people) { c.job = defaultJob(s, to); to.colonists.push(c); syncWorkedTiles(s) }
    moveIn(by)
    moveMeter(s, enemy, -M().settlement, `${st.name} fell to ${ch.name}`)
    ctx.log({ kind: 'war', text: `${st.name} has fallen to ${ch.name}. ${to ? `They let its ${people.length === 1 ? 'one person' : `${people.length} people`} go, and they have walked to ${to.name}.` : 'Its people have nowhere to go.'}`, why: `It is what ${ch.name} went to war for. They keep the buildings and the store.`, tile: st.tile })
    return
  }
  layDown()
  st.occupied = { by, since: s.turn }
  moveIn(by)
  moveMeter(s, enemy, -M().settlement, `${st.name} fell to ${ch.name}`)
  ctx.log({ kind: 'war', text: `${st.name} has fallen to ${ch.name}. They hold it for the peace: it is still yours, it works for no one, and it comes back in the terms or when you drive them out.`, why: how === 'terms' ? 'Its hold ran out under their siege.' : 'No one was left to defend it.', tile: st.tile, settlement: st.id })
}

/** The player's choice for a settlement that has fallen to them (section 8, mockup 5). */
export type FallChoice = 'keep' | 'free' | 'hold'

/** How many colonists a fallen settlement's people would be, kept. */
export function keptPeople(st: Settlement): number {
  return Math.max(1, Math.floor(Math.round(st.abstractPop) / F().peoplePer))
}

/** Where a fallen settlement's people would walk to, let go: the nearest other settlement of their
 *  own charter that the player does not hold. Null where they have none. */
export function freedTo(s: GameState, st: Settlement): Settlement | null {
  return nearestOf(s, s.settlements.filter(x => x.owner === st.owner && x.id !== st.id && holderOf(x) === st.owner), st.tile)
}

export function chooseFall(s: GameState, settlement: number, choice: FallChoice, ctx: TurnContext) {
  const d = ensureDiplomacy(s)
  const st = s.settlements[settlement]
  if (!st || !d.falls.includes(settlement) || st.occupied?.by !== 0 || st.owner <= 0) throw new Error('That settlement is not waiting on you.')
  const from = st.owner
  const ch = s.charters[from]
  const pop = Math.round(st.abstractPop)
  d.falls = d.falls.filter(f => f !== settlement)
  if (choice === 'hold') {
    ctx.log({ kind: 'war', text: `You hold ${st.name} for the peace. It is still ${ch.name}'s, and works for no one until the terms settle it.`, why: 'It counts toward your aim and the war meter, and can be kept or handed back in the terms. It is theirs again if no armed unit of yours stands in it.', tile: st.tile })
    return
  }
  if (choice === 'keep') {
    const people = keptPeople(st)
    becomeYours(s, st, people)
    st.bitter = { until: s.turn + F().bitterTurns, from, idle: 0 }
    ctx.log({ kind: 'war', text: `You kept ${st.name}. ${people === 1 ? 'One of its people has' : `${people} of its people have`} joined you, bitter for ${F().bitterTurns} turns.`, why: `They did not choose you. Until then they make half what they would, and ${F().riseAfter} turns with no armed unit in the settlement and it rises.`, settlement: st.id, tile: st.tile })
  } else {
    const to = freedTo(s, st)
    if (to) to.abstractPop += st.abstractPop
    becomeYours(s, st, 0)
    const tell = (id: string) => { if (hasMet(s, id)) remember(s, id, `freed:${st.id}`, `You let the people of ${st.name} go`, F().freed, F().freedTurns) }
    for (const c of s.charters) if (!c.player) tell(charterParty(c.id))
    for (const p of s.predecessors) tell(crewParty(p.id))
    tell(COMPANY)
    ctx.log({ kind: 'war', text: `You let the people of ${st.name} go. ${to ? `${pop} of them are walking to ${to.name}.` : `${pop} of them are going home with their charter.`} The buildings and the store are yours.`, why: `Everyone you have met thinks the better of you for it: +${F().freed} for ${F().freedTurns} turns.`, settlement: st.id, tile: st.tile })
  }
  captured(s)
  companyCut(s, st, ctx)
  goneIfLast(s, from, ctx)
}

/** A settlement the player kept rises: it goes back to the charter it was taken from. */
export function rises(s: GameState, st: Settlement, ctx: TurnContext) {
  // one that was a settlement of the Crew: its people walk out, to their own (src/sim/crew.ts)
  if (st.bitter?.crew !== undefined) { crewWalkOut(s, st, ctx); return }
  const from = st.bitter?.from ?? -1
  const ch = s.charters[from]
  if (!ch || ch.player) { delete st.bitter; return }
  const people = st.colonists.length * F().peoplePer
  becomeTheirs(s, st, from, people)
  const w = warWith(s, from)
  if (w) { w.lost = Math.max(0, w.lost - 1); moveMeter(s, from, -M().settlement, `${st.name} rose against you`) }
  ctx.log({ kind: 'loss', text: `${st.name} has risen. It is ${ch.name}'s again.`, why: `Its people were bitter, and went ${F().riseAfter} turns with no armed unit of yours in the settlement.`, tile: st.tile })
}

/** A bitter settlement kept with no garrison opens its gates to a wave of the Company's that has
 *  landed within reach of it (build brief section 10): the wave takes it without a fight. The
 *  Company does not hold ground. It throws down the works and takes its share of the store, as when
 *  it sacks a place, and gives the settlement back to the charter it was taken from, which still
 *  answers to it. One that was the Crew's has no charter to go back to: its people walk out to
 *  their own, as when they rise (DECISIONS.md 243), and the Company's soldiers have the empty place. */
export function opensGates(s: GameState, st: Settlement, ctx: TurnContext) {
  if (st.owner !== 0 || !st.bitter) return
  const name = st.name
  const crew = st.bitter.crew !== undefined
  const from = st.bitter.from
  const ch = s.charters[from]
  const works = st.buildings.works > 0
  const why = `Its people did not choose you, nobody under arms was inside, and a wave of the Company's came ashore within ${C.company.gates.reach} tiles. An armed unit standing in a kept settlement keeps its gates shut.`
  // taken without a fight, and treated as any place the Company takes
  st.buildings.works = 0
  for (const k of Object.keys(st.stock) as (keyof typeof st.stock)[]) st.stock[k] = Math.floor(st.stock[k] * C.military.sackFraction)
  st.conditions['sacked'] = s.turn
  if (crew) {
    ctx.log({ kind: 'loss', party: COMPANY, text: `${name} opened its gates to the Company's wave. The Company took it without a fight${works ? ', threw down its works' : ''} and carried off half the store.`, why, settlement: st.id, tile: st.tile })
    crewWalkOut(s, st, ctx)
    return
  }
  if (!ch || ch.player) { delete st.bitter; return }
  const people = st.colonists.length * F().peoplePer
  becomeTheirs(s, st, from, people)
  const w = warWith(s, from)
  if (w) { w.lost = Math.max(0, w.lost - 1); moveMeter(s, from, -M().settlement, `${name} opened its gates to the Company`) }
  ctx.log({ kind: 'loss', party: COMPANY, text: `${name} opened its gates to the Company's wave. The Company took it without a fight${works ? ', threw down its works' : ''} and has given it back to ${ch.name}.`, why, tile: st.tile })
}

/** At the peace: what was held and is not handed over in the terms goes back to whose it is. */
export function settleOccupations(s: GameState, id: number, ctx: TurnContext) {
  const d = ensureDiplomacy(s)
  for (const st of s.settlements) {
    if (!st.occupied) continue
    if (st.owner === id && st.occupied.by === 0) {
      walkHome(s, st.tile)
      delete st.occupied
      st.hold = 1
      d.falls = d.falls.filter(f => f !== st.id)
      ctx.log({ kind: 'rival', text: `${st.name} is handed back to ${s.charters[id].name} with the peace.`, tile: st.tile })
    } else if (st.owner === 0 && st.occupied.by === id) {
      s.units = s.units.filter(u => !(u.owner === id && u.tile === st.tile))
      delete st.occupied
      st.hold = 1
      ctx.log({ kind: 'rival', text: `${s.charters[id].name} hand ${st.name} back with the peace.`, tile: st.tile, settlement: st.id })
    }
  }
}
