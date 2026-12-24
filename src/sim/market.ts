// The Company market. Remaining systems proposal section 3. Prices fall with cumulative volume and
// recover when supply stops (ratchet one). Three goods drift upward all game (ratchet two). A
// consignment is processed in lots so a large shipment walks its own price down.

import { C, difficultyOf } from './constants'
import type { GameState, GoodId, PriceTable, PriceEntry, Market, Settlement, TurnContext, QueueItem } from './state'
import { priceFloor } from './ledger'
import { GOODS } from './state'
import type { System } from './turn'
import { wordForValue } from './labour'
import { chance, int } from './rng'
import { isCoastalSettlement, storageCapacity, surplusRuleFor } from './settlement'
import { demandAnswered, COMPANY } from './ledger'
import { companyOn, points, demandLeft, demandTime, demandWords, demandChoices, goodsForDemand, goodsWords, riseInGoods, counterProblem, buyTime, type Counter } from './company'
import { isBlockaded } from './military'
import { overhead, spare } from './ship'

export function initMarket(charters: number): Market {
  const tables: PriceTable[] = []
  for (let i = 0; i < charters; i++) {
    const t = {} as PriceTable
    for (const g of GOODS) {
      const p = C.market.goods[g]
      t[g] = { price: p.open, baseline: p.open, pressure: 0, soldThisTurn: 0, autoPressure: 0 }
    }
    tables.push(t)
  }
  return { tables }
}

export function recompute(e: PriceEntry, g: GoodId): number {
  const p = C.market.goods[g]
  const raw = e.baseline - e.pressure / p.volumeToShift
  e.price = Math.max(p.floor, Math.min(p.ceiling, Math.round(raw)))
  return e.price
}

export function sellPrice(s: GameState, g: GoodId, charter = 0): number {
  return s.market.tables[charter][g].price
}

export function buyPrice(s: GameState, g: GoodId, charter = 0): number {
  let spread = C.market.goods[g].spread
  if (s.charters[0].signatories.includes(1)) spread = Math.max(1, Math.round(spread * 0.5))
  return s.market.tables[charter][g].price + spread
}

/** Whether the player has agreed with a rival to keep a good's price up, and the Company now pays
 *  that or less: nothing of it is consigned until the price mends. */
export function heldAbove(s: GameState, g: GoodId): boolean {
  const floor = priceFloor(s, g)
  return floor !== null && s.market.tables[0][g].price <= floor
}

/** The third soft pressure: freight distance to the water. Freight landers come down offshore of
 *  any coastal settlement the player owns, so a coastal settlement pays nothing and an inland one
 *  pays for the haul to the nearest coastal one. Setting brief section 7. */
export function freightLoss(s: GameState, st: Settlement): number {
  if (st.buildings.consignment > 0) return 0
  if (isCoastalSettlement(s, st)) return 0
  const w = s.world.width
  let d = Infinity
  for (const o of s.settlements) {
    if (o.owner !== 0 || !isCoastalSettlement(s, o)) continue
    const dd = Math.max(Math.abs(o.tile % w - st.tile % w), Math.abs(Math.floor(o.tile / w) - Math.floor(st.tile / w)))
    if (dd < d) d = dd
  }
  if (!isFinite(d)) return C.market.freightLossMax
  return Math.min(C.market.freightLossMax, d * C.market.freightLossPerTile)
}

/** Can this settlement consign at all? Coastal, or holding a consignment office. Inland settlements
 * without an office must haul to the coast. See DECISIONS.md. */
export function canConsign(s: GameState, st: Settlement): { ok: boolean; reason?: string } {
  if (isBlockaded(s, st)) return { ok: false, reason: 'Blockaded. A hostile armed ship lies off the settlement.' }
  if (st.buildings.consignment > 0) return { ok: true }
  if (isCoastalSettlement(s, st)) return { ok: true }
  // (said with what is done about it, where its orders send what it can spare to the coast: decision 338)
  const d = st.orders.surplus.destination, to = d.kind === 'ship' ? s.settlements[d.settlement] : undefined
  return { ok: false, reason: `Too far from the sea for freight to land. ${to && to.owner === 0 ? `What it can spare goes to ${to.name} by itself.` : 'Send its goods to a settlement on the coast, or build a consignment office.'}` }
}

export function isEmbargoed(s: GameState, g: GoodId): boolean {
  return s.company.embargoed.includes(g)
}

export interface SaleResult { units: number; gold: number; word: number; first: number; last: number; due: number }

/** Consign goods from a settlement. Processed in lots; the price recalculates between lots. The
 * revenue is paid after the crossing, with Word. Smuggler's rate applies after the declaration. A
 * sale made by standing order (`automatic`) is remembered as such on the price, for the dumping card. */
export function consign(s: GameState, st: Settlement, g: GoodId, amount: number, ctx: TurnContext | null, viaOffice = false, automatic = false): SaleResult {
  const table = s.market.tables[0]
  const e = table[g]
  const p = C.market.goods[g]
  const result: SaleResult = { units: 0, gold: 0, word: 0, first: e.price, last: e.price, due: s.turn }
  // while the ship is overhead it is the ship's hold that takes it: food as well, which the Company
  // never buys, paid at the end of the turn, and pressing harder on the price (src/sim/ship.ts)
  const ship = overhead(s)
  if (!p.traded && !(ship && g === 'food')) return result
  if (isEmbargoed(s, g) && !viaOffice) return result
  // a price the player has agreed to keep up: nothing is sold at or under it (src/sim/word.ts)
  if (heldAbove(s, g)) return result
  amount = Math.min(amount, g === 'food' ? Math.floor(st.foodStore) : st.stock[g])
  if (amount <= 0) return result
  const smuggling = !!(s.declaration?.declared && !s.declaration.won)
  const rate = (1 - s.company.charge) * (1 - freightLoss(s, st)) * (smuggling ? C.market.smugglerRate : 1)
  let remaining = amount
  while (remaining > 0) {
    const lot = Math.min(C.market.lotSize, remaining)
    const value = e.price * lot
    result.gold += value * rate
    result.word += wordForValue(s, value)
    e.pressure += lot * (ship ? C.ship.holdWeight : 1)
    if (automatic) e.autoPressure = (e.autoPressure ?? 0) + lot * (ship ? C.ship.holdWeight : 1)
    e.soldThisTurn += lot
    result.last = e.price
    recompute(e, g)
    remaining -= lot
    result.units += lot
  }
  if (g === 'food') st.foodStore -= amount
  else st.stock[g] -= amount
  const cut = Math.round(result.gold / rate * (1 - freightLoss(s, st)) * (smuggling ? C.market.smugglerRate : 1) * s.company.charge)
  result.gold = Math.round(result.gold)
  result.word = Math.round(result.word * 10) / 10
  const due = s.turn + (ship ? C.ship.holdPays : C.market.crossingTurns[s.settings.crossing])
  result.due = due
  s.company.payments.push({ due, gold: result.gold, word: result.word, cut, ...(ship ? { hold: true } : {}) })
  if (ship) ship.sent = s.turn
  if (s.telemetry.firstConsignment === null) s.telemetry.firstConsignment = s.turn
  // the first cargo of something made from a crop is a goal of its own (src/sim/guide.ts)
  if (MADE_GOODS.includes(g)) s.charters[0].unlocked.soldMade = true
  if (ctx) {
    const fell = result.first - e.price
    // the lesson the economy rests on, in one plain sentence the first time a price is seen to fall
    const first = fell > 0 && C.flags.ship && !s.charters[0].explained['priceFell']
    if (first) s.charters[0].explained['priceFell'] = true
    const lesson = first ? ` The more of one thing is sent, the less each is worth, until the price mends: send different things, or make something dearer of it.` : ''
    ctx.log({
      kind: 'market',
      text: ship
        ? `${st.name} sent ${amount} ${g} up to the ship at ${result.first}${fell > 0 ? ` falling to ${e.price}` : ''}. ${result.gold} gold at the end of the turn.${lesson}`
        : `${st.name} consigned ${amount} ${g} at ${result.first}${fell > 0 ? ` falling to ${e.price}` : ''}. ${result.gold} gold due in ${due - s.turn} turns.${lesson}`,
      why: fell > 0 ? `${ship ? 'The ship' : 'The Company'} pays less the more of a good it has been sent. ${amount} units moved the price by ${fell}.` : 'Sold below the volume that moves the price.',
      settlement: st.id,
    })
  }
  return result
}

/** What consigning `amount` of a good would do to its price, worked lot by lot as `consign` works it
 *  but on a copy of the price: what the first lot fetches, what the last lot fetches, the price left
 *  standing after it, and what the lots fetch before the charge and the freight. Pure and read-only:
 *  nothing in the state changes. For the interface's preview of a consignment. */
export function consignPreview(s: GameState, g: GoodId, amount: number, charter = 0): { first: number; last: number; after: number; gross: number } {
  const e = { ...s.market.tables[charter][g] }
  const first = e.price
  let last = e.price, gross = 0, remaining = Math.max(0, Math.floor(amount))
  while (remaining > 0) {
    const lot = Math.min(C.market.lotSize, remaining)
    last = e.price
    gross += e.price * lot
    e.pressure += lot * (charter === 0 && overhead(s) ? C.ship.holdWeight : 1)
    recompute(e, g)
    remaining -= lot
  }
  return { first, last, after: e.price, gross }
}

/** The goods made from a crop: what a workshop turns flax, hemp, madder and Bloom into. */
export const MADE_GOODS: readonly GoodId[] = ['linen', 'cordage', 'dye', 'attar']

/** What a settlement would send as its first cargo (docs/builds/first-forty-turns.md section 5,
 *  DECISIONS.md 292): something it does not need. Never timber, tooling, arms, instruments or food,
 *  which it builds and lives on; never what a workshop here is being worked with; and of horses only
 *  what is past a herd to breed from. The one held most of. Null where it holds nothing of the kind. */
export function cargoGood(s: GameState, st: Settlement): { good: GoodId; held: number } | null {
  let best: { good: GoodId; held: number } | null = null
  for (const g of GOODS) {
    if (!C.market.goods[g].traded || isEmbargoed(s, g) || heldAbove(s, g)) continue
    if (g === 'food' || g === 'timber' || g === 'tooling' || g === 'arms' || g === 'instruments') continue
    const worked = (Object.keys(C.buildings.lines) as (keyof typeof C.buildings.lines)[]).some(line => {
      const l = C.buildings.lines[line]
      return (l.input === g || l.secondInput === g) && st.buildings[line] > 0 && st.colonists.some(c => c.job.kind === 'building' && c.job.line === line)
    })
    if (worked || inputSoon(st, g)) continue
    const made = st.colonists.some(c => c.job.kind === 'tile' && c.job.good === g)
    const held = g === 'horses' ? st.stock[g] - C.guide.cargoStud : st.stock[g]
    // grown here, or enough of it held to fill a hold: a handful that only came in, a little metal
    // carried home from an old place, was "metal 4 of 25" for good (decision 330)
    if (!made && held < C.ship.cargo) continue
    if (!best || held > best.held) best = { good: g, held: Math.max(0, held) }
  }
  // while the ship is overhead it takes food and timber too, what can be spared of them: so there is
  // always something to send, and a place with no crop has its first cargo as soon as one with a
  // crop does (decision 313). Whatever is worth most is what goes
  if (overhead(s)) {
    const worth = (c: { good: GoodId; held: number }) => c.held * s.market.tables[0][c.good].price
    for (const g of ['food', 'timber'] as const) {
      const c = { good: g as GoodId, held: spare(s, st, g) }
      if (c.held >= C.ship.cargo && (!best || best.held < C.ship.cargo || worth(c) > worth(best))) best = c
      else if (!best && c.held > 0) best = c
    }
  }
  return best
}

export function buyFromCompany(s: GameState, st: Settlement, g: GoodId, amount: number): number {
  const price = buyPrice(s, g)
  const ch = s.charters[0]
  const affordable = Math.min(amount, Math.floor(ch.gold / price))
  if (affordable <= 0) return 0
  ch.gold -= affordable * price
  st.stock[g] += affordable
  return affordable
}

/** The goods the player's own standing orders have dumped: a fall below the baseline of at least
 *  `dumpingAlertDrop` of it, of which at least `dumpingAlertShare` is automatic selling. For the
 *  dumping card and for anyone else who needs to say so. */
export function dumpedGoods(s: GameState): { good: GoodId; price: number; below: number; autoShare: string }[] {
  const out: { good: GoodId; price: number; below: number; autoShare: string }[] = []
  const table = s.market.tables[0]
  for (const g of GOODS) {
    const p = C.market.goods[g]
    if (!p.traded) continue
    const e = table[g]
    const auto = e.autoPressure ?? 0
    if (e.pressure <= 0 || auto <= 0) continue
    const below = Math.round(e.baseline) - e.price
    // never under two points: a cheap raw good falls one point on any sale at all and sits at its
    // floor, which is the raw cap the design wants and not a lesson to nag about
    if (below < Math.max(C.market.dumpingAlertMinPoints, Math.round(e.baseline * C.market.dumpingAlertDrop))) continue
    const share = auto / e.pressure
    if (share < C.market.dumpingAlertShare) continue
    out.push({ good: g, price: e.price, below, autoShare: share >= 0.95 ? 'all' : share >= 0.75 ? 'most' : 'half' })
  }
  return out
}

/** Whether a building this settlement holds turns this good into something. */
export function isInputHere(st: Settlement, g: GoodId): boolean {
  for (const line of Object.keys(C.buildings.lines) as (keyof typeof C.buildings.lines)[]) {
    const l = C.buildings.lines[line]
    if ((l.input === g || l.secondInput === g) && st.buildings[line] > 0) return true
  }
  return false
}

/** Whether a workshop that works a good is going up here, or is in the build order, and none stands yet:
 *  what it will work is kept for it. The flax a tester had chosen not to sell, with the linen shop half
 *  up, was sold for them two turns later by the standing orders, and offered to them again by the orange
 *  button in between (decision 353). */
export function inputSoon(st: Settlement, g: GoodId): boolean {
  return [st.building?.id, ...st.buildQueue].some(id => {
    if (!id || id.imported || st.buildings[id.line] > 0) return false
    const l = C.buildings.lines[id.line]
    return l.input === g || l.secondInput === g
  })
}

/** How much of a good a settlement's standing orders would consign this turn with `stock` in store,
 *  good by good: a good's own rule where the player set one, else the settlement's; a hold holds,
 *  office or no office. The market step's own rule, so anything that looks ahead to it (the
 *  problems in src/sim/problems.ts) agrees with it. */
export function standingSale(s: GameState, st: Settlement, g: GoodId, stock: number): number {
  if (!ordersSell(s, st, g)) return 0
  const office = st.buildings.consignment > 0
  const rule = surplusRuleFor(s, st, g)
  const threshold = office ? Math.min(rule.threshold, C.market.consignmentOfficeThreshold) : rule.threshold
  // keep twice the threshold of an input a building here needs. Horses are both capability and
  // cargo: a stud is kept at twice the threshold and the rest are sold, or a settlement whose
  // ground is pasture earns nothing (DECISIONS.md 151)
  // and one a workshop going up here will work is all kept, but for what the store cannot hold
  const keep = inputSoon(st, g) ? Math.max(threshold, storageCapacity(st) - C.market.standingLot) : isInputHere(st, g) || g === 'horses' ? threshold * 2 : threshold
  const surplus = stock - keep
  // enough above the threshold to be worth sending, or whatever is above it when the store is full
  // and the rest would spoil
  if (surplus >= C.market.standingLot || (surplus >= C.market.fullStoreMinSale && stock >= storageCapacity(st))) return surplus
  return 0
}

/** Whether a settlement's standing orders sell a good to the Company at all, however much is held:
 *  the rule `standingSale` applies before it looks at the stock. The dumping card reads it, so the
 *  card goes the moment nothing sells the good any more rather than when its price has mended
 *  (DECISIONS.md 194). Tooling, arms and instruments are capability, not cargo, and are kept. */
export function ordersSell(s: GameState, st: Settlement, g: GoodId): boolean {
  if (heldAbove(s, g)) return false
  const office = st.buildings.consignment > 0
  if (!office && !canConsign(s, st).ok) return false
  if (!C.market.goods[g].traded) return false
  if (g === 'tooling' || g === 'arms' || g === 'instruments') return false
  const rule = surplusRuleFor(s, st, g)
  if (rule.destination.kind !== 'consign' && !(office && !rule.own && rule.destination.kind !== 'hold')) return false
  if (!office && isEmbargoed(s, g)) return false
  return true
}

/** The good most consigned recently, for the Company's next demand. Falls back to the best price. */
function demandGood(s: GameState): GoodId {
  const table = s.market.tables[0]
  let best: GoodId = 'timber', bestP = -1
  for (const g of GOODS) {
    if (!C.market.goods[g].traded || isEmbargoed(s, g)) continue
    const score = table[g].pressure * 3 + table[g].price
    if (score > bestP) { bestP = score; best = g }
  }
  return best
}

export function answerDemand(s: GameState, accept: boolean, ctx: TurnContext | null, counter?: Counter) {
  const d = s.company.demand
  if (!d) return
  // the assessor's two counter-offers (src/sim/company.ts): time bought leaves the demand open
  if (counter === 'time') { if (ctx) buyTime(s, ctx); return }
  const face = companyOn() ? { party: COMPANY } : {}
  // part paid in goods: they leave the stores, and half the rise is taken off
  const parts = counter === 'goods' ? goodsForDemand(s) : null
  if (counter === 'goods') {
    const problem = counterProblem(s, 'goods')
    if (problem || !parts) throw new Error(problem ?? 'He will not take that.')
    for (const p of parts) s.settlements[p.settlement].stock[p.good] -= p.amount
    accept = true
  }
  s.company.demand = null
  const diff = difficultyOf(s.settings.difficulty)
  if (accept && parts) {
    const rise = riseInGoods(d.rise)
    s.company.charge = Math.min(0.8, s.company.charge + rise)
    s.company.demandsAccepted++
    ctx?.log({ kind: 'company', ...face, text: `You paid part of the Company's demand in goods: the assessor took ${goodsWords(s, parts)}. Its charge on consignments is now ${points(s.company.charge)} per cent, not ${points(Math.min(0.8, s.company.charge - rise + d.rise))}.`, why: `${C.company.goods.worth} gold's worth of goods at the Company's price takes half the rise off. What it does raise is raised for good.` })
  } else if (accept) {
    s.company.charge = Math.min(0.8, s.company.charge + d.rise)
    s.company.demandsAccepted++
    ctx?.log({ kind: 'company', ...face, text: `You accepted the Company's demand. Its charge on consignments is now ${points(s.company.charge)} per cent.`, why: 'Accepting a demand raises the charge permanently.' })
  } else {
    if (s.company.embargoShield > 0) {
      s.company.embargoShield--
      ctx?.log({ kind: 'company', ...face, text: `You refused the Company's demand. Your signatory blocked the embargo that would have followed.` })
    } else {
      if (!s.company.embargoed.includes(d.good)) s.company.embargoed.push(d.good)
      ctx?.log({ kind: 'company', ...face, text: `You refused the Company's demand. It struck ${d.good} from your charter: you can no longer consign it.`, why: 'Refusing a demand is a public act. The Company embargoes the good and grievance rises.' })
    }
    const burst = C.market.embargoGrievanceBurst
    s.charters[0].grievance += burst
    s.charters[0].grievanceTotal += burst
    for (const st of s.settlements) if (st.owner === 0) st.grievance += burst / Math.max(1, s.settlements.filter(x => x.owner === 0).length)
  }
  // the Company remembers the answer, and so do the Crew, who weigh the Company double
  demandAnswered(s, accept)
  const interval = Math.max(10, Math.round(diff.turnsBetweenDemands * Math.pow(C.market.demandAcceleration, s.company.demandsAccepted)))
  s.company.nextDemandTurn = s.turn + interval
}

/** Turn loop step 7: consignment office sells, prices recover, secular drift applied, demands arrive. */
export const marketSystem: System = {
  id: 'market',
  enabled: c => c.flags.market,
  resolve(s: GameState, ctx: TurnContext) {
    const diff = difficultyOf(s.settings.difficulty)
    // consignment office and surplus orders, good by good: a good's own rule where the player set
    // one, else the settlement's. A hold holds, office or no office
    for (const st of s.settlements) {
      if (st.owner !== 0) continue
      const office = st.buildings.consignment > 0
      if (!office && !canConsign(s, st).ok) continue
      for (const g of GOODS) {
        const surplus = standingSale(s, st, g, st.stock[g])
        if (surplus > 0) {
          const r = consign(s, st, g, surplus, null, office, true)
          if (r.units > 0) {
            // the first time anything is sold unasked is when the player is told that it is (353)
            if (!s.charters[0].unlocked.soldItself) { s.charters[0].unlocked.soldItself = true; if (!s.settlements.some(x => x.owner === 0 && x.orders.reviewed)) st.conditions['reviewOrders'] = s.turn }
            // what the sale did to the price, and what it will pay: a machine that sells for the
            // player says exactly what a player's own consignment says, so the lesson is never missed
            const fell = r.first - r.last
            const e = s.market.tables[0][g]
            const below = Math.round(e.baseline) - e.price
            ctx.log({
              kind: 'market',
              text: `${st.name} ${office ? 'sold' : 'consigned'} ${r.units} ${g} by standing order at ${r.first}${fell > 0 ? `, falling to ${r.last}` : ''}. ${r.gold} gold due in ${r.due - s.turn} turn${r.due - s.turn === 1 ? '' : 's'}.`,
              why: `Surplus above the standing-order threshold is consigned automatically.${fell > 0 ? ` ${r.units} units moved the price by ${fell}.` : ''}${below > 0 ? ` ${g} now stands ${below} below where it would be with nothing sold.` : ''}`,
              settlement: st.id,
            })
          }
        }
      }
    }
    // recovery and drift, per charter table
    for (let ci = 0; ci < s.market.tables.length; ci++) {
      const table = s.market.tables[ci]
      for (const g of GOODS) {
        const e = table[g]
        const p = C.market.goods[g]
        const quiet = e.soldThisTurn < p.recovery * 2
        if (quiet && p.recovery > 0 && e.pressure > 0) {
          const before = e.pressure
          e.pressure = Math.max(0, e.pressure - p.recovery * diff.recoveryRate)
          // the automatic share recovers in step with the whole
          e.autoPressure = before > 0 ? Math.min(e.pressure, (e.autoPressure ?? 0) * (e.pressure / before)) : 0
        }
        if (p.drift > 0) e.baseline = Math.min(p.ceiling, e.baseline + p.drift)
        if (ci === 0 && chance(ctx.rngPlay, C.market.priceJitter)) e.baseline += int(ctx.rngPlay, -1, 1) * 0.5
        e.baseline = Math.max(p.floor, Math.min(p.ceiling, e.baseline))
        e.soldThisTurn = 0
        recompute(e, g)
      }
    }
    // the Company's demands
    if (!s.company.demand && s.turn >= s.company.nextDemandTurn && s.turn >= C.market.demandFirstTurn && !(s.declaration?.declared)) {
      s.company.demand = { turnOffered: s.turn, rise: diff.chargeRise, good: demandGood(s) }
      s.charters[0].unlocked.demands = true
      ctx.log({ kind: 'company', ...(companyOn() ? { party: COMPANY } : {}), text: `The Company demands a higher charge on consignments: ${points(diff.chargeRise)} points more.`, why: 'Demands arrive on a schedule set by the charter and accelerate as they are accepted.' })
    }
    if (s.company.demand && s.turn - s.company.demand.turnOffered > C.market.demandDeadline + (s.company.demand.extended ?? 0)) {
      ctx.log({ kind: 'company', ...(companyOn() ? { party: COMPANY } : {}), text: 'The Company took your silence as acceptance.' })
      answerDemand(s, true, ctx)
    }
    // onboarding: the market unlocks when there is something worth freighting
    if (!s.charters[0].unlocked.market) {
      const worth = s.settlements.filter(st => st.owner === 0).reduce((acc, st) => acc + GOODS.reduce((a, g) => a + (C.market.goods[g].traded ? st.stock[g] * s.market.tables[0][g].price : 0), 0), 0)
      if (worth >= C.onboarding.marketUnlockValue || s.turn >= C.onboarding.unlockBackstop.market) {
        s.charters[0].unlocked.market = true
        s.charters[0].unlocked.marketSince = true
        s.flags['marketUnlockedTurn'] = true
      }
    }
  },
  queueItems(s: GameState): QueueItem[] {
    const out: QueueItem[] = []
    // dumping by standing order is a problem like any other: src/sim/problems.ts
    if (s.company.demand) {
      const d = s.company.demand
      const left = demandLeft(s)
      const turns = `${left} turn${left === 1 ? '' : 's'} to answer`
      // with the assessor, the card is his: his face, his words, and each answer with what it does
      const face = companyOn()
      out.push({
        key: 'demand', group: 'demand', type: 2, title: `The Company demands ${points(d.rise)} points more on its charge`, short: "The Company's demand",
        body: face ? `\u201c${demandWords(s)}\u201d ${demandTime(s)}. Silence is acceptance.`
          : `Accept and the charge rises to ${points(s.company.charge + d.rise)} per cent for good. Refuse and ${d.good} is struck from your charter. ${turns}.`,
        magnitude: 10, since: d.turnOffered, opens: 'demand', ...(face ? { party: COMPANY } : {}),
        choices: demandChoices(s),
        explain: 'The Company raises its charge over time. Every refusal costs a good and produces grievance.',
      })
    }
    // first consignment opportunity
    const ch = s.charters[0]
    if (ch.unlocked.market && s.telemetry.firstConsignment === null) {
      // a lot of something the settlement does not need, as the card's one tap (decisions 197 and 292):
      // until 24 December 2026 it was whatever was held most, which was the timber the build needed
      const st = s.settlements.find(x => x.owner === 0 && canConsign(s, x).ok && (cargoGood(s, x)?.held ?? 0) >= 10)
      const g = st ? cargoGood(s, st)!.good : undefined
      const n = st && g ? Math.min(cargoGood(s, st)!.held, C.market.lotSize) : 0
      if (st) out.push({
        key: 'firstConsignment', group: 'firstConsignment', type: 5, title: 'Your first consignment',
        body: `${st.name} holds goods the Company will pay for.`, settlement: st.id, magnitude: 3, since: s.turn, opens: 'market',
        choices: g && n > 0 ? [{ label: `Consign ${n} ${g}`, action: { t: 'consign', settlement: st.id, good: g, amount: n } }] : [],
        explain: 'The Company pays for what you ship, and pays less the more of it you send.',
      })
    }
    return out
  },
}
