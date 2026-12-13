// Naval. Military brief section 9 and rival charters brief section 5. Four hulls: lighter, trader,
// raider, cutter. Speed decides who can bring whom to action; ships degrade rather than sink; a
// beaten ship's cargo is captured in part. Rivals send unflagged raiders that nobody can pin on
// them until they are caught, which raises suspicion instead of relations.

import type { GameState, TurnContext, Settlement, HullKind, Unit, QueueItem, GoodId } from './state'
import type { System } from './turn'
import { C } from './constants'
import { makeUnit, isHull, maxMoves, findPath, advance } from './units'
import { chance, next, pick } from './rng'
import { neighbours8, dist, isOpenSea } from './worldgen'
import { isHostileTo, plainLabel } from './military'
import { unitLabel } from './queue'
import { sightMask } from './fog'
import { isCoastalSettlement } from './settlement'
import { inForce, charterParty } from './ledger'
import { isArmedShip } from './units'
import { warOn, moveMeter } from './war'

export function buildHull(s: GameState, st: Settlement, kind: HullKind, ctx: TurnContext) {
  const d = C.naval.hulls[kind]
  if (st.buildings.wharf < d.wharfTier) throw new Error(`needs a wharf of tier ${d.wharfTier}`)
  for (const [g, n] of Object.entries(d.cost) as [GoodId, number][]) if (n > 0 && st.stock[g] < n) throw new Error(`short of ${g}`)
  for (const [g, n] of Object.entries(d.cost) as [GoodId, number][]) if (n > 0) st.stock[g] -= n
  // the hull sits on the water beside the wharf
  const w = s.world.width, h = s.world.height
  const water = neighbours8(w, h, st.tile).find(n => s.world.tiles[n].terrain === 'water')
  const u = makeUnit(s, 0, kind, water ?? st.tile, null)
  s.units.push(u)
  s.charters[0].unlocked.naval = true
  ctx.log({ kind: 'build', text: `${st.name} launched a ${kind}. Speed ${d.speed}, ${d.guns} guns, holds ${d.capacity}.`, settlement: st.id })
}

export function hullGuns(u: Unit): number { return isHull(u.kind) ? Math.max(0, C.naval.hulls[u.kind as HullKind].guns - u.damage) : 0 }
export function hullSpeed(u: Unit): number { return isHull(u.kind) ? Math.max(1, C.naval.hulls[u.kind as HullKind].speed - u.damage) : 0 }

/** A naval engagement between two hulls. The faster chooses whether to fight; the slower cannot refuse. */
function engage(s: GameState, a: Unit, b: Unit, ctx: TurnContext) {
  const ga = hullGuns(a), gb = hullGuns(b)
  if (ga === 0 && gb === 0) return
  let wins = 0
  for (let i = 0; i < C.military.exchanges; i++) if (next(ctx.rngPlay) < (ga + 0.5) / (ga + gb + 1)) wins++
  const aWon = wins > C.military.exchanges / 2
  const loser = aWon ? b : a, victor = aWon ? a : b
  loser.damage += C.naval.damagePerLostRound
  // cargo changes hands in part
  let taken = ''
  for (const [g, n] of Object.entries(loser.cargo) as [GoodId, number][]) {
    const t = Math.floor(n * C.naval.raidCargoFraction)
    if (t <= 0) continue
    loser.cargo[g] = n - t
    victor.cargo[g] = (victor.cargo[g] ?? 0) + t
    taken += `${t} ${g}, `
  }
  // a raider caught in the act is flagged, and suspicion falls on its charter
  if (!loser.flagged && loser.owner > 0) { loser.flagged = true; s.charters[loser.owner].suspicion += C.rivals.suspicionPerRaid }
  if (!victor.flagged && victor.owner > 0 && !aWon) { /* the raider got away unseen */ }
  const sunk = loser.damage >= C.naval.hulls[loser.kind as HullKind].speed + 1
  if (sunk) s.units = s.units.filter(x => x !== loser)
  // at war with a charter, a ship lost either way moves the meter, and so does a raid of theirs
  // that comes off (build brief "diplomacy and conquest", section 8)
  if (warOn()) {
    const K = C.war.meter
    if (victor.owner === 0 && loser.owner > 0 && sunk) moveMeter(s, loser.owner, K.ship, `Their ${loser.kind} was sunk`)
    else if (loser.owner === 0 && victor.owner > 0) moveMeter(s, victor.owner, sunk ? -K.ship : -K.raid, sunk ? `Your ${loser.kind} was sunk` : `Their raid on your ${loser.kind}`)
  }
  if (a.owner === 0 || b.owner === 0) {
    ctx.log({ kind: 'war', text: `${a.owner === 0 ? 'Your' : ownerOf(s, a)} ${a.kind} met ${b.owner === 0 ? 'your' : ownerOf(s, b)} ${b.kind}: ${wins} exchanges of ${C.military.exchanges}. The ${loser.kind} ${sunk ? 'was lost' : 'was damaged'}${taken ? ` and gave up ${taken.replace(/, $/, '')}` : ''}.`, why: 'Guns decide the exchanges. Damage takes speed and capacity, and a ship with no speed left founders.', tile: a.tile })
  }
}

/** A ship as the batteries' line names it: the Company's own by its own name, "the Company landing
 *  craft", and any other with whose it is, which an unflagged raider does not say. */
function shipName(s: GameState, u: Unit): string { return u.owner === -1 ? `the ${plainLabel(u.kind)}` : `${ownerOf(s, u)} ${plainLabel(u.kind)}` }
function ownerOf(s: GameState, u: Unit): string { return u.owner === -1 ? "the Company's" : u.flagged ? `${s.charters[u.owner]?.name}'s` : 'an unflagged' }

/** Coastal batteries fire on adjacent hostile ships, military brief section 11. Every battery
 *  standing on one of the player's settlements fires once at each hostile armed ship on the water
 *  beside the settlement; a hit does a round's damage. A hull that has lost all its speed founders,
 *  and the Company's landing craft is driven off once it has taken enough. The shore fires first,
 *  before the ships' own engagements. Returns how many hits were made, for the tests. */
export function batteryFire(s: GameState, ctx: TurnContext): number {
  const w = s.world.width, h = s.world.height
  const B = C.naval.batteryFire
  let hits = 0
  for (const st of s.settlements) {
    if (st.owner !== 0) continue
    const guns = s.units.filter(u => u.owner === 0 && u.tile === st.tile && (u.kind === 'battery' || u.kind === 'damagedBattery'))
    if (!guns.length) continue
    const beside = neighbours8(w, h, st.tile)
    const ships = s.units.filter(u => u.owner !== 0 && isHostileTo(s, u.owner, 0) && isArmedShip(u) && (u.flagged || u.owner === -1) && beside.includes(u.tile) && s.world.tiles[u.tile].terrain === 'water')
    for (const ship of ships) {
      let hit = 0
      for (const g of guns) if (chance(ctx.rngPlay, g.kind === 'battery' ? B.hit : B.damagedHit)) hit++
      if (!hit) { ctx.log({ kind: 'war', text: `The batteries at ${st.name} fired on ${shipName(s, ship)} and missed.`, tile: ship.tile }); continue }
      hits += hit
      ship.damage += hit * C.naval.damagePerLostRound
      // a hull founders by the naval rule; the landing craft is driven off
      const gone = ship.kind === 'companyShip' ? ship.damage >= B.companyShipEndurance : ship.damage >= C.naval.hulls[ship.kind as HullKind].speed + 1
      if (gone) s.units = s.units.filter(x => x !== ship)
      if (gone && ship.owner > 0 && warOn()) moveMeter(s, ship.owner, C.war.meter.ship, `Their ${ship.kind} was sunk off ${st.name}`)
      // a raider hit from the shore is as good as caught
      if (!gone && !ship.flagged && ship.owner > 0) { ship.flagged = true; s.charters[ship.owner].suspicion += C.rivals.suspicionPerRaid }
      ctx.log({ kind: 'war', text: `The batteries at ${st.name} fired on ${shipName(s, ship)}: ${hit} ${hit === 1 ? 'hit' : 'hits'}. ${gone ? (ship.kind === 'companyShip' ? 'It was driven off.' : 'It foundered.') : 'It lies damaged off the shore.'}`, why: 'Batteries on a settlement fire on hostile ships beside it every turn. A ship with no speed left founders.', tile: ship.tile, settlement: st.id })
    }
  }
  return hits
}

function sendRaider(s: GameState, ctx: TurnContext) {
  // a rival that agreed to keep its raiders home keeps them home, unless it is at war
  const rivals = s.charters.filter(c => !c.player && !c.fell && (c.relation === 'war' || (c.relation === 'tense' && !inForce(s, charterParty(c.id), 'recall'))))
  if (!rivals.length) return
  const r = pick(ctx.rngPlay, rivals)
  // from open sea, out of sight of the player's settlements
  const w = s.world.width, h = s.world.height
  const mine = s.settlements.filter(x => x.owner === 0)
  const seas: number[] = []
  for (let i = 0; i < s.world.tiles.length; i++) if (isOpenSea(w, h, s.world.tiles, i) && mine.every(m => dist(w, i, m.tile) > 6)) seas.push(i)
  if (!seas.length) return
  const from = pick(ctx.rngPlay, seas)
  const u = makeUnit(s, r.id, 'raider', from, null)
  u.flagged = r.relation === 'war'
  s.units.push(u)
}

/** Whether a ship has anything aboard to take. */
export function laden(u: Unit): boolean {
  return Object.values(u.cargo).some(n => (n ?? 0) > 0)
}

export function raidTarget(s: GameState, u: Unit): number | null {
  // the nearest player hull with cargo, else the nearest coastal settlement of the player's. Cargo
  // is what a raid takes (rival charters brief section 8), so an empty hull is not prey: until 21
  // November 2026 every hull was, and a raider sat on an empty lighter's own tile for eighty turns,
  // too close to engage and too set on it to leave (DECISIONS.md 197)
  let best: number | null = null, bd = 1e9
  for (const x of s.units) {
    if (x.owner !== 0 || !isHull(x.kind) || !laden(x)) continue
    const d = dist(s.world.width, u.tile, x.tile)
    if (d < bd) { bd = d; best = x.tile }
  }
  if (best !== null) return best
  for (const st of s.settlements) {
    if (st.owner !== 0 || !isCoastalSettlement(s, st)) continue
    const d = dist(s.world.width, u.tile, st.tile)
    if (d < bd) { bd = d; best = st.tile }
  }
  return best
}

export const navalSystem: System = {
  id: 'naval',
  enabled: () => C.flags.naval,
  resolve(s: GameState, ctx: TurnContext) {
    const w = s.world.width, h = s.world.height
    // repairs at a wharf
    for (const u of s.units) {
      if (u.owner !== 0 || !isHull(u.kind) || u.damage <= 0) continue
      const port = neighbours8(w, h, u.tile).some(n => { const st = s.settlements.find(x => x.tile === n); return st && st.owner === 0 && st.buildings.wharf > 0 })
      if (port) u.damage = Math.max(0, u.damage - C.naval.repairPerTurn)
    }
    // rival raiders appear, move, and engage
    if (chance(ctx.rngPlay, C.naval.rivalRaidChancePerTurn)) sendRaider(s, ctx)
    for (const u of [...s.units]) {
      // a charter's hulls lying off the Landing under a pledge neither raid nor leave (src/sim/company.ts)
      if (u.owner <= 0 || !isHull(u.kind) || !s.units.includes(u) || u.pledged !== undefined) continue
      u.moves = maxMoves(u)
      const target = raidTarget(s, u)
      if (target === null) continue
      // engage a laden player hull beside it, or on its own tile
      const prey = s.units.find(x => x.owner === 0 && isHull(x.kind) && laden(x) && (x.tile === u.tile || neighbours8(w, h, u.tile).includes(x.tile)))
      if (prey) {
        delete u.since['loiter']
        if (hullSpeed(u) >= hullSpeed(prey) || chance(ctx.rngPlay, 0.5)) engage(s, u, prey, ctx)
        continue
      }
      // after a raid or enough damage, go home; and with nothing to hunt for long enough, go home too
      if (u.damage >= 2 || Object.keys(u.cargo).length) { s.units = s.units.filter(x => x !== u); continue }
      const hunting = s.units.some(x => x.owner === 0 && isHull(x.kind) && laden(x) && x.tile === target)
      if (hunting) delete u.since['loiter']
      else {
        u.since['loiter'] = u.since['loiter'] ?? s.turn
        if (s.turn - u.since['loiter'] >= C.naval.raiderLoiterTurns) { s.units = s.units.filter(x => x !== u); continue }
      }
      const path = findPath(s, u, u.tile, target)
      if (path) { u.path = path.slice(0, 6); advance(s, u) }
    }
    // a raider off the coast is a line in the dispatch, once, when it is first seen there; it is a
    // card only while a laden ship of the player's is within its reach (queueItems, decision 197)
    const mine = s.settlements.filter(x => x.owner === 0)
    if (mine.length) {
      const seen = sightMask(s)
      for (const u of s.units) {
        if (u.owner <= 0 || u.kind !== 'raider') continue
        const near = mine.reduce((a, b) => dist(w, u.tile, b.tile) < dist(w, u.tile, a.tile) ? b : a)
        const d = dist(w, u.tile, near.tile)
        if (seen[u.tile] && d <= C.naval.raiderSightedWithin) {
          if (u.since['sighted'] === undefined) {
            u.since['sighted'] = s.turn
            ctx.log({ kind: 'rival', text: `${u.flagged ? `A ${s.charters[u.owner]?.name} raider` : 'An unflagged raider'} was sighted ${d} tiles off ${near.name}. Ships with cargo are its prey.`, tile: u.tile })
          }
        } else delete u.since['sighted']
      }
    }
    // the shore fires first: coastal batteries on hostile ships beside their settlement
    batteryFire(s, ctx)
    // the player's hulls can be brought to action by the Company's blockade ships
    for (const u of s.units) {
      if (u.owner !== -1 || u.kind !== 'companyShip') continue
      const prey = s.units.find(x => x.owner === 0 && isHull(x.kind) && neighbours8(w, h, u.tile).includes(x.tile))
      if (prey) engage(s, u, prey, ctx)
    }
    if (s.turn >= C.onboarding.unlockBackstop.military) s.charters[0].unlocked.naval = true
  },
  queueItems(s: GameState): QueueItem[] {
    const out: QueueItem[] = []
    const w = s.world.width
    const mine = s.settlements.filter(x => x.owner === 0)
    if (!mine.length) return out
    const seen = sightMask(s)
    for (const u of s.units) {
      if (u.owner === 0 || !isHull(u.kind)) continue
      if (!(u.owner === -1 || u.kind === 'raider')) continue
      // a raider out of sight is not off the coast as far as anyone ashore knows
      if (u.owner !== -1 && !seen[u.tile]) continue
      const name = u.flagged ? (u.owner === -1 ? 'A Company ship' : `A ${s.charters[u.owner]?.name} raider`) : 'An unflagged raider'
      if (u.kind === 'raider') {
        // a card, and a stop to turns running on, only while a laden ship of the player's is within
        // its reach: the one nearest, which tapping the card chooses, so a hold can bring it in.
        // Otherwise the sighting is a line in the dispatch (decision 197)
        const reach = hullSpeed(u) * C.naval.raiderReachTurns
        const prey = s.units.filter(x => x.owner === 0 && isHull(x.kind) && laden(x) && dist(w, u.tile, x.tile) <= reach)
          .sort((a, b) => dist(w, u.tile, a.tile) - dist(w, u.tile, b.tile))[0]
        if (!prey) continue
        const d = dist(w, u.tile, prey.tile)
        const cargo = (Object.entries(prey.cargo) as [GoodId, number][]).filter(([, n]) => n > 0).map(([g, n]) => `${n} ${g}`).join(' and ')
        out.push({ key: `sail:${u.id}`, group: 'sail', type: 2, title: `${name} is near your ${unitLabel(prey.kind).replace(/^(A|An) /, '').toLowerCase()}`, body: `It is ${d} tiles from your ${unitLabel(prey.kind).replace(/^(A|An) /, '').toLowerCase()}, which carries ${cargo}${hullSpeed(u) > hullSpeed(prey) ? ', and it is faster' : ''}. Bring it in beside a settlement of yours: tap here, then hold the settlement and let go.`, explain: 'Speed decides who can catch whom. A faster ship chooses whether to fight.', unit: prey.id, tile: prey.tile, magnitude: 2, since: s.turn, choices: [], opens: 'unit' })
        continue
      }
      const near = mine.reduce((a, b) => dist(w, u.tile, b.tile) < dist(w, u.tile, a.tile) ? b : a)
      const d = dist(w, u.tile, near.tile)
      if (d <= 5 && isHostileTo(s, u.owner, 0)) {
        out.push({ key: `sail:${u.id}`, group: 'sail', type: 2, title: `${name} is off the coast`, body: `${d} tiles from ${near.name}. Ships with cargo are its prey; a cutter or an armed trader can bring it to action.`, explain: 'Speed decides who can catch whom. A faster ship chooses whether to fight.', tile: u.tile, magnitude: 2, since: s.turn, choices: [], opens: 'unit' })
      }
    }
    return out
  },
}

export { unitLabel }
