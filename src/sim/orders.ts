// Standing orders. Turn queue brief section 3 and 11, interaction brief section 4. Automation never
// fights: it moves goods and units along routes the player set, stops when something is in the way,
// and says so in the queue. The consign rule is handled by the market system; this handles surplus
// shipped between settlements, improver tasks, and the orders units carry.

import type { GameState, TurnContext, QueueItem, Unit, Settlement, GoodId, Job } from './state'
import { GOODS } from './state'
import type { System } from './turn'
import { C } from './constants'
import { findPath, advance, maxMoves, cargoCapacity, isArmed, isHull, enterCost } from './units'
import { neighbours8, isLand, dist } from './worldgen'
import { isHostileTo } from './military'
import { surplusRuleFor, previewFlows, frameShort, buildingName } from './settlement'
import { settleIn, buildingWorkers } from './labour'
import { pick } from './rng'
import { unitLabel } from './queue'
import { bestSites, sweepWay, exploreWay, woodedSite, bareWillDo } from './autopilot'
import { exploreHeld } from './finds'

/** Goods in transit between settlements under a surplus rule. Abstract, arriving after a few turns. */
function transits(s: GameState) { if (!s.transits) s.transits = []; return s.transits }

export function hostileNear(s: GameState, tile: number, radius: number): boolean {
  const w = s.world.width
  return s.units.some(u => u.owner !== 0 && isArmed(u.kind) && !isHull(u.kind) && isHostileTo(s, u.owner, 0) && dist(w, u.tile, tile) <= radius)
}

/** Whether a ship rule can be followed now: 'gone' when the settlement it names is no longer the
 *  player's, 'blocked' while hostile units stand near either end, else 'ok'. The one test, for the
 *  turn and for the card that says so (src/sim/problems.ts). */
export function shipRuleState(s: GameState, st: Settlement, to: number): 'ok' | 'gone' | 'blocked' {
  const dest = s.settlements[to]
  if (!dest || dest.owner !== 0) return 'gone'
  if (hostileNear(s, st.tile, 3) || hostileNear(s, dest.tile, 3)) return 'blocked'
  return 'ok'
}

/** Whether a good ships under a ship rule at all: tooling, arms, horses and instruments only under a
 *  rule of their own, never under the settlement's. */
export function shipsUnder(g: GoodId, own: boolean): boolean {
  return own || !(g === 'tooling' || g === 'arms' || g === 'horses' || g === 'instruments')
}

/** The turns goods are on the road between two of the player's settlements: a road most of the way
 *  halves the time. */
export function roadTurns(s: GameState, a: Settlement, b: Settlement): number {
  const w = s.world.width
  const roaded = (st: Settlement) => neighbours8(w, s.world.height, st.tile).some(n => s.world.tiles[n].road)
  return Math.max(1, Math.ceil(dist(w, a.tile, b.tile) / (roaded(a) && roaded(b) ? 4 : 2)))
}

/** Whether frame for what is going up here is on its way: on the road, held by the settlement asked
 *  to make it, or being made there (decision 338). */
export function frameComing(s: GameState, st: Settlement): boolean {
  if (transits(s).some(t => t.good === 'frame' && t.to === st.id)) return true
  const from = st.building?.from !== undefined ? s.settlements[st.building.from] : undefined
  return !!from && from.owner === 0 && shipRuleState(s, from, st.id) === 'ok' && (Math.floor(from.frame) > 0 || (previewFlows(s, from).made.frame ?? 0) > 0)
}

/** Frame made at one settlement for what is going up at another, carried over as it is made: a lot at
 *  a time, or the last of it, or all there is where no more is being made (decision 338). */
function sendFrame(s: GameState, to: Settlement, ctx: TurnContext) {
  const b = to.building
  if (!b || b.from === undefined) return
  const from = s.settlements[b.from]
  if (!from || from.owner !== 0) { delete b.from; return }
  if (shipRuleState(s, from, to.id) !== 'ok') return
  const short = frameShort(s, to)
  const n = Math.min(short, Math.floor(from.frame))
  if (n <= 0 || (n < short && n < C.orders.frameLot && (previewFlows(s, from).made.frame ?? 0) > 0)) return
  from.frame -= n
  const turns = roadTurns(s, from, to)
  transits(s).push({ to: to.id, good: 'frame', amount: n, due: s.turn + turns })
  ctx.log({ kind: 'note', text: `${from.name} sent ${n} frame to ${to.name} for its ${buildingName(b.id).toLowerCase()}, ${turns} turn${turns === 1 ? '' : 's'} on the road.`, settlement: from.id })
}

/** What a settlement eats each turn past what it grows, as the turn will reckon it; none where it
 *  feeds itself. */
export function foodShort(s: GameState, st: Settlement): number {
  return Math.max(0, st.colonists.length * C.labour.eats - previewFlows(s, st).food)
}

/** The food on the road to a settlement, and the turns until the first of it gets there. */
export function foodComing(s: GameState, st: Settlement): { amount: number; turns: number } | null {
  const road = transits(s).filter(t => t.good === 'food' && t.to === st.id)
  return road.length ? { amount: road.reduce((n, t) => n + t.amount, 0), turns: Math.max(0, Math.min(...road.map(t => t.due)) - s.turn) } : null
}

/** What a settlement could send of its food now: its store, less some turns of whatever it is short of
 *  itself. */
function foodSpare(s: GameState, from: Settlement): number {
  return Math.max(0, Math.floor(from.foodStore - foodShort(s, from) * C.orders.foodKeeps))
}

/** Which of the player's settlements could feed one that grows less than it eats (decision 352): one that
 *  grows at least as much over what it eats, with some in store to begin on and a safe way between them,
 *  the nearest first. Null where none could. */
export function feederFor(s: GameState, st: Settlement): Settlement | null {
  const short = foodShort(s, st)
  if (short <= 0) return null
  return s.settlements
    .filter(x => x.owner === 0 && x !== st && !x.occupied && x.fedBy === undefined && shipRuleState(s, x, st.id) === 'ok'
      && previewFlows(s, x).food - x.colonists.length * C.labour.eats >= short && foodSpare(s, x) >= short)
    .sort((a, b) => roadTurns(s, a, st) - roadTurns(s, b, st) || b.foodStore - a.foodStore)[0] ?? null
}

/** Food sent on by the settlement asked to feed another, as it is wanted: enough to last some turns past
 *  the road, a load at a time. A settlement that has come to feed itself is sent nothing, and is again
 *  the turn it does not. */
export function sendFood(s: GameState, to: Settlement, ctx: TurnContext) {
  if (to.fedBy === undefined) return
  const from = s.settlements[to.fedBy]
  if (!from || from.owner !== 0 || from.occupied || to.owner !== 0) { delete to.fedBy; return }
  if (shipRuleState(s, from, to.id) !== 'ok') return
  const short = foodShort(s, to)
  if (short <= 0) return
  const turns = roadTurns(s, from, to)
  const coming = foodComing(s, to)?.amount ?? 0
  const has = Math.floor(to.foodStore) + coming
  const n = Math.min(Math.ceil(short * (turns + C.orders.foodAhead)) - has, foodSpare(s, from))
  if (n <= 0 || (n < C.orders.foodLot && has > short * (turns + 1))) return
  from.foodStore -= n
  transits(s).push({ to: to.id, good: 'food', amount: n, due: s.turn + turns })
  ctx.log({ kind: 'note', text: `${from.name} sent ${n} food to ${to.name}, ${turns} turn${turns === 1 ? '' : 's'} on the road.`, settlement: from.id })
}

/** Surplus shipped to a named settlement, good by good: a good's own rule where the player set one,
 *  else the settlement's. Tooling, arms and instruments ship only under a rule of their own. What
 *  cannot be shipped waits, and src/sim/problems.ts says so. */
function shipSurplus(s: GameState, st: Settlement, ctx: TurnContext) {
  for (const g of GOODS) {
    const rule = surplusRuleFor(s, st, g)
    if (rule.destination.kind !== 'ship') continue
    if (!shipsUnder(g, rule.own)) continue
    if (shipRuleState(s, st, rule.destination.settlement) !== 'ok') continue
    const to = s.settlements[rule.destination.settlement]
    const surplus = st.stock[g] - rule.threshold
    if (surplus < C.orders.surplusMinimum) continue
    const turns = roadTurns(s, st, to)
    st.stock[g] -= surplus
    transits(s).push({ to: to.id, good: g, amount: surplus, due: s.turn + turns })
    ctx.log({ kind: 'note', text: `${st.name} sent ${surplus} ${g} to ${to.name} under standing orders, ${turns} turns on the road.`, settlement: st.id })
  }
}

function runImprover(s: GameState, u: Unit, ctx: TurnContext) {
  if (!u.order || u.order.kind !== 'improve') return
  const task = u.order.tasks[0]
  if (!task) { u.order = null; return }
  if (u.tile !== task.tile) {
    const path = findPath(s, u, u.tile, task.tile)
    if (!path) { u.order = null; u.since['contact'] = s.turn; return }
    u.path = path; advance(s, u); return
  }
  const t = s.world.tiles[task.tile]
  const fast = s.charters[0].signatories.includes(3)
  const need = task.task === 'road' && fast ? 1 : C.terrain.improveTurns[task.task] * (fast ? 0.5 : 1)
  u.progress += 1
  if (u.progress < need) return
  u.progress = 0
  u.order.tasks.shift()
  if (task.task === 'road') t.road = true
  else if (task.task === 'clear' && t.forest) {
    t.terrain = C.terrain.forestClearsTo[t.forest]
    t.forest = null
    const home = s.settlements.filter(x => x.owner === 0).reduce<Settlement | null>((a, b) => !a || dist(s.world.width, b.tile, u.tile) < dist(s.world.width, a.tile, u.tile) ? b : a, null)
    if (home) home.stock.timber += C.terrain.clearingTimber
  } else if (task.task === 'plough') t.improved = true
  ctx.log({ kind: 'build', text: `An improver finished ${task.task === 'road' ? 'a road' : task.task === 'clear' ? 'clearing' : 'ploughing'}.`, tile: task.tile })
  if (!u.order.tasks.length) u.order = null
}

function runExplore(s: GameState, u: Unit, ctx: TurnContext) {
  const w = s.world.width, h = s.world.height
  // an old place in sight is gone to first, and the explorer stops beside it (src/sim/finds.ts)
  if (exploreHeld(s, u)) return
  // a ship explores the water near home, the nearest unseen first, and stops when it is all seen
  // rather than sailing off one way (DECISIONS.md 200)
  if (isHull(u.kind)) {
    const way = sweepWay(s, u)
    if (way) { u.path = way; advance(s, u); return }
    u.order = null
    u.path = []
    ctx.log({ kind: 'event', text: `${unitLabel(u.kind)} has seen all the water near home and waits for orders.`, tile: u.tile })
    return
  }
  // a colonist looking for ground stops once good ground for a settlement has been seen within a
  // walk, and waits for the player to choose it there (DECISIONS.md 195). Good ground has forest to
  // build with. Bare ground will do only where there is nothing left near by to look at (335)
  if (u.order?.kind === 'explore' && u.order.until === 'site' && s.settlements.some(x => x.owner === 0)) {
    u.since['looking'] ??= s.turn
    const wooded = woodedSite(s, u) !== undefined
    if (wooded || (bareWillDo(s, u) && bestSites(s, { tile: u.tile }, 1, { walk: true, seen: true }).length)) {
      u.order = null
      u.path = []
      const who = u.colonist?.name ?? 'A colonist'
      ctx.log({ kind: 'event', text: wooded ? `${who} has seen good ground for a settlement within a walk, with forest to build with.` : `${who} has looked all round and seen no ground with forest. The best of what there is, is marked.`, tile: u.tile })
      return
    }
  }
  // head for the nearest unexplored land tile, else wander
  const way = exploreWay(s, u)
  let path = way ? way.path : null
  if (!way) {
    const cands = neighbours8(w, h, u.tile).filter(n => isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain')
    if (!cands.length) return
    path = findPath(s, u, u.tile, pick(ctx.rngPlay, cands), 120)
  }
  if (!path) { u.order = null; return }
  u.path = path
  advance(s, u)
}

/** An armed unit of the player's on the hauler's tile or beside it. */
function escorted(s: GameState, u: Unit): boolean {
  const near = [u.tile, ...neighbours8(s.world.width, s.world.height, u.tile)]
  return s.units.some(x => x.owner === 0 && x !== u && isArmed(x.kind) && !isHull(x.kind) && near.includes(x.tile))
}

function runHaul(s: GameState, u: Unit, ctx: TurnContext) {
  if (!u.order || u.order.kind !== 'haul') return
  const o = u.order
  if (!o.stops.length) { u.order = null; return }
  const stop = o.stops[o.next % o.stops.length]
  const to = s.settlements[stop.settlement]
  if (!to || to.owner !== 0) { u.order = null; u.since['contact'] = s.turn; return }
  // the risk posture, rival charters brief section 8, decided once for the route: avoid waits
  // while anything hostile is near; escort waits unless an armed unit of the player's stands with
  // it or beside it; run goes on regardless
  if (o.risk === 'avoid' && hostileNear(s, u.tile, C.orders.hostileRadius)) { u.since['contact'] = u.since['contact'] ?? s.turn; return }
  if (o.risk === 'escort' && hostileNear(s, u.tile, C.orders.hostileRadius) && !escorted(s, u)) { u.since['contact'] = u.since['contact'] ?? s.turn; return }
  if (u.tile !== to.tile) {
    const path = findPath(s, u, u.tile, to.tile)
    if (!path) { u.since['contact'] = s.turn; return }
    u.path = path; advance(s, u)
    if (u.tile !== to.tile) return
  }
  // at the stop: unload then load, counting the stops in a row where nothing moved either way, so a
  // circuit that carries nothing is said to (src/sim/problems.ts)
  let moved = 0
  for (const [g, n] of Object.entries(stop.unload) as [GoodId, number][]) {
    const have = u.cargo[g] ?? 0
    const take = Math.min(have, n)
    if (take > 0) { u.cargo[g] = have - take; to.stock[g] += take; moved += take; if (u.cargo[g]! <= 0) delete u.cargo[g] }
  }
  let held = Object.values(u.cargo).reduce((a, b) => a + (b ?? 0), 0)
  for (const [g, n] of Object.entries(stop.load) as [GoodId, number][]) {
    const room = cargoCapacity(u) - held
    const take = Math.max(0, Math.min(n, to.stock[g], room))
    if (take > 0) { to.stock[g] -= take; u.cargo[g] = (u.cargo[g] ?? 0) + take; held += take; moved += take }
  }
  o.empty = moved > 0 ? 0 : (o.empty ?? 0) + 1
  o.next = (o.next + 1) % o.stops.length
  delete u.since['contact']
}

/** Somebody sent on foot to one of the player's settlements joins it when they get there, as one
 *  walked there by hand does. Until 24 December 2026 one sent by a standing order, a child of age
 *  sent on under a growth rule or somebody sent away from a crowded place, stood outside it and
 *  waited for orders (decision 318). */
export function comeHome(s: GameState, u: Unit, ctx: TurnContext, job?: Job) {
  if (u.kind !== 'colonist' || !u.colonist) return
  const st = s.settlements.find(x => x.tile === u.tile && x.owner === 0 && !x.occupied)
  if (!st) return
  // sent there for a workshop, they go into it while it has a place free (decision 350); else they find
  // their place as anybody who has just come does
  const col = u.colonist
  let room = ''
  if (job?.kind === 'building' && st.buildings[job.line] > 0 && buildingWorkers(st, job.line) < C.labour.workersPerBuilding) { col.job = job; st.colonists.push(col) }
  else room = settleIn(s, st, col)
  s.units = s.units.filter(x => x !== u)
  const at = col.job
  ctx.log({ kind: 'growth', settlement: st.id, text: `${col.name ?? 'A settler'} has come to live at ${st.name}, and works ${at.kind === 'tile' ? `on ${at.good}` : at.kind === 'building' ? `in the ${C.buildings.lines[at.line].names[Math.max(0, st.buildings[at.line] - 1)].toLowerCase()}` : 'at nothing yet'}.${room}`, face: col.face })
}

export const ordersSystem: System = {
  id: 'orders',
  enabled: () => C.flags.orders,
  resolve(s: GameState, ctx: TurnContext) {
    // arrivals
    const tr = transits(s)
    for (let i = tr.length - 1; i >= 0; i--) {
      const t = tr[i]
      if (t.due > s.turn) continue
      const to = s.settlements[t.to]
      if (to && to.owner === 0) { if (t.good === 'frame') to.frame += t.amount; else if (t.good === 'food') to.foodStore += t.amount; else to.stock[t.good] += t.amount; ctx.log({ kind: 'note', text: `${t.amount} ${t.good} arrived at ${to.name}.`, settlement: to.id }) }
      tr.splice(i, 1)
    }
    for (const st of s.settlements) if (st.owner === 0) { sendFrame(s, st, ctx); sendFood(s, st, ctx); shipSurplus(s, st, ctx) }
    for (const u of [...s.units]) {
      if (u.owner !== 0 || !u.order) continue
      switch (u.order.kind) {
        case 'improve': runImprover(s, u, ctx); break
        case 'explore': runExplore(s, u, ctx); break
        case 'goto': {
          if (u.tile === u.order.tile) { const job = u.order.job; u.order = null; comeHome(s, u, ctx, job); break }
          if (!u.path.length) u.path = findPath(s, u, u.tile, u.order.tile) ?? []
          if (!u.path.length) { u.order = null; u.since['contact'] = s.turn; break }
          if (hostileNear(s, u.path[0], 1) && !isArmed(u.kind)) { u.since['contact'] = u.since['contact'] ?? s.turn; break }
          const plan = [...u.path]
          advance(s, u)
          if (u.tile === u.order.tile) { const job = u.order.job; u.order = null; comeHome(s, u, ctx, job); break }
          // a way planned through ground nobody had seen that turned out to be impassable: the unit
          // stops where it met it, for a lander the coast, and waits to be told where next rather
          // than finding its own way round (the same as a move made by hand)
          if (!u.path.length) {
            const next = plan[plan.indexOf(u.tile) + 1] ?? plan[0]
            if (next !== undefined && !isFinite(enterCost(s, u, next))) { u.order = null; u.since['contact'] = s.turn }
          }
          break
        }
        case 'haul': runHaul(s, u, ctx); break
        case 'patrol': {
          const o = u.order
          if (!o.tiles.length) { u.order = null; break }
          const target = o.tiles[o.next % o.tiles.length]
          if (u.tile === target) { o.next = (o.next + 1) % o.tiles.length; break }
          const path = findPath(s, u, u.tile, target)
          if (!path) { o.next = (o.next + 1) % o.tiles.length; break }
          u.path = path; advance(s, u)
          break
        }
        case 'garrison': case 'reserve': case 'screen': break
      }
    }
    // the orders unlock
    if (s.settlements.filter(x => x.owner === 0).length >= 2 || s.turn >= C.onboarding.unlockBackstop.orders) s.charters[0].unlocked.orders = true
    // haulers and improvers idle without an order are noted for the queue by unit items
    void maxMoves
  },
  queueItems(s: GameState): QueueItem[] {
    const out: QueueItem[] = []
    // a settlement's orders that cannot be followed are in src/sim/problems.ts, with everything else
    // that is not working
    for (const u of s.units) {
      if (u.owner !== 0 || !u.order) continue
      if (u.since['contact'] !== undefined && (u.order.kind === 'haul' || u.order.kind === 'goto')) {
        const posture = u.order.kind === 'haul' ? (u.order.risk === 'escort' ? 'Hostile units near and no escort with it, or no way through. It waits for an armed unit beside it, or for you.' : 'Hostile units near, or no way through. It waits for you.') : 'No way through to where it was sent.'
        out.push({ key: `haulStopped:${u.id}`, group: 'haulStopped', type: 3, title: `A ${unitLabel(u.kind)} stopped on its route`, body: posture, unit: u.id, tile: u.tile, magnitude: 1, since: u.since['contact'], choices: [{ label: 'Clear the order', action: { t: 'setUnitOrder', unit: u.id, order: null } }], opens: 'unit' })
      }
    }
    return out
  },
}
