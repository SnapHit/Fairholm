// Rival charters. Rival charters brief throughout. Three charters at observable depth: real
// settlements and tiles on the map, abstract population and strength underneath. They sell into
// the same Company market, coupled to the player's prices by a fraction. Relations move by what
// happens (crowding, raiding, attack), never by a diplomacy screen. At hard and punitive they may
// declare against their own Company and win or fall.

import type { GameState, TurnContext, QueueItem, Settlement, GoodId } from './state'
import type { System } from './turn'
import { C, difficultyOf } from './constants'
import { foundSettlement, foundingProblem } from './settlement'
import { recompute } from './market'
import { chance, pick, next } from './rng'
import { neighbours8, isLand, dist } from './worldgen'
import { spawnHostile } from './military'
import { isArmed, isHull, findPath, advance, maxMoves } from './units'
import { bestLanding } from './autopilot'
import { canSee } from './fog'
import { inForce, charterParty, recordOf, record, priceFloor, livesBy, RIVAL_GOODS } from './ledger'


function rivalSettlements(s: GameState, id: number): Settlement[] { return s.settlements.filter(x => x.owner === id) }

export { livesBy }

/** What of the player's presses on a rival now: how many pairs of their settlements and the
 *  player's lie within the crowding radius, the nearest of theirs so crowded, and the goods it
 *  lives by that the player's own selling holds well below their baseline in the Company's book.
 *  Read by the old chance-driven drift and by the ledgers that replace it (src/sim/diplomacy.ts). */
export function pressures(s: GameState, id: number): { crowded: number; crowdedAt: Settlement | null; undercut: GoodId[] } {
  const w = s.world.width
  const mine = s.settlements.filter(x => x.owner === 0)
  const player = s.market.tables[0]
  let crowded = 0, crowdedAt: Settlement | null = null, near = 1e9
  for (const st of rivalSettlements(s, id)) for (const m of mine) {
    const d = dist(w, st.tile, m.tile)
    if (d > C.rivals.crowdingRadius) continue
    crowded++
    if (d < near) { near = d; crowdedAt = st }
  }
  const undercut = mine.length ? livesBy(id).filter(g => player[g] && (player[g].autoPressure ?? 0) + player[g].pressure > 0 && player[g].price < player[g].baseline * C.rivals.undercutBelow) : []
  return { crowded, crowdedAt, undercut }
}

/** The rivals' landers, down in fog at their own splashdowns, sail for the best coast within reach
 *  and found by the player's own rules: beside the shore, on legal ground, three tiles from anyone.
 *  Setting brief section 7. A rival's people are abstract, so its lander carries no one and its
 *  first settlement begins with three. The player learns of it only if it is in sight. */
export function rivalVoyages(s: GameState, ctx: TurnContext) {
  const w = s.world.width, h = s.world.height
  for (const ch of s.charters) {
    if (ch.player || ch.fell) continue
    const lander = s.units.find(u => u.owner === ch.id && u.kind === 'lander')
    if (!lander) continue
    // somewhere clear of the others, so a rival as fast as the player does not come ashore on top
    // of them: every other charter's settlements, and the player's lander by as far as the coast
    // it can sight in its first moves, which is the coast its splashdown was measured against.
    // Where that leaves nothing in reach, the lander by the same berth as a settlement; then
    // anywhere legal
    const settled = s.settlements.filter(x => x.owner !== ch.id).map(x => ({ tile: x.tile, clear: C.rivals.landingClearance }))
    const player = s.units.filter(u => u.owner === 0 && u.kind === 'lander').map(u => u.tile)
    const site = bestLanding(s, lander.tile, undefined, [...settled, ...player.map(tile => ({ tile, clear: C.rivals.playerLanderClearance }))])
      ?? bestLanding(s, lander.tile, undefined, [...settled, ...player.map(tile => ({ tile, clear: C.rivals.landingClearance }))])
      ?? bestLanding(s, lander.tile)
    if (!site) continue
    const found = () => {
      // named for the charter's own word: "The Sable Company" lands at Sable Landing, never at The
      // Landing, which is the player's
      const st = foundSettlement(s, site.tile, ch.id, [], `${ch.name.replace(/^The /, '').split(' ')[0]} Landing`)
      st.abstractPop = 3
      st.nameChosen = true
      ch.strength = 2
      ch.landing = st.tile
      s.units = s.units.filter(u => u !== lander)
      if (canSee(s, site.tile)) ctx.log({ kind: 'rival', text: `${ch.name} came ashore and founded ${st.name}.`, tile: site.tile })
    }
    if (neighbours8(w, h, lander.tile).includes(site.tile)) { found(); continue }
    lander.moves = maxMoves(lander)
    const path = findPath(s, lander, lander.tile, site.water)
    if (path && path.length) { lander.path = path; advance(s, lander) }
    // founding costs no movement, for a rival as for the player: arriving beside the site, it
    // beaches the same turn rather than a turn behind a player who did the same
    if (neighbours8(w, h, lander.tile).includes(site.tile) && foundingProblem(s, site.tile) === null) found()
  }
}

function viableSite(s: GameState, tile: number): boolean {
  const t = s.world.tiles[tile]
  if (!isLand(t) || t.terrain === 'mountain') return false
  const w = s.world.width
  // the same spacing as the player: three tiles from any centre, the predecessors' included
  if (foundingProblem(s, tile) !== null) return false
  let food = 0
  for (const n of neighbours8(w, s.world.height, tile)) { const nt = s.world.tiles[n]; if (nt.terrain === 'grassland' || nt.terrain === 'plains' || nt.terrain === 'water') food++ }
  return food >= 2
}

/** Where a rival would found next: ground three to six tiles from one of its settlements, clear of
 *  the player's by the usual berth, or by a line's reach where one is agreed. Null where there is
 *  none. */
function planSite(s: GameState, id: number, ctx: TurnContext): number | null {
  const w = s.world.width
  const own = rivalSettlements(s, id)
  if (!own.length) return null
  const from = pick(ctx.rngPlay, own)
  const cands: number[] = []
  for (let dz = -6; dz <= 6; dz++) for (let dx = -6; dx <= 6; dx++) {
    const x = (from.tile % w) + dx, z = Math.floor(from.tile / w) + dz
    if (x < 0 || z < 0 || x >= w || z >= s.world.height) continue
    const i = z * w + x
    const d = Math.max(Math.abs(dx), Math.abs(dz))
    if (d < 3 || d > 6) continue
    if (siteStands(s, id, i)) cands.push(i)
  }
  if (!cands.length) return null
  return pick(ctx.rngPlay, cands)
}

/** Whether a rival may still found on a tile: fit ground, and clear of the player's settlements. A
 *  line agreed with the player is kept: nothing founded within its reach of theirs. */
function siteStands(s: GameState, id: number, tile: number): boolean {
  const clear = inForce(s, charterParty(id), 'line') ? C.diplomacy.line.radius + 1 : 4
  return viableSite(s, tile) && !s.settlements.some(st => st.owner === 0 && dist(s.world.width, st.tile, tile) < clear)
}

function expand(s: GameState, id: number, ctx: TurnContext) {
  const own = rivalSettlements(s, id)
  if (!own.length) return
  // where it had made up its mind to found, if that still stands (an agent with them reports it);
  // otherwise wherever it can
  const planned = C.flags.diplomacy ? recordOf(s, charterParty(id)).plan : null
  if (planned !== null) record(s, charterParty(id)).plan = null
  const tile = planned !== null && siteStands(s, id, planned) ? planned : planSite(s, id, ctx)
  if (tile === null) return
  const ch = s.charters[id]
  // named for the charter's own word and the next of eight places, passing over a name still in use
  // (one of its settlements may have changed hands and kept its name)
  const places = ['Reach', 'Cross', 'Ford', 'Stand', 'Hollow', 'Rise', 'Bank', 'Gate']
  const word = ch.name.replace(/^The /, '').split(' ')[0]
  let place = places[own.length % 8]
  for (let k = 0; k < 8 && s.settlements.some(x => x.name === `${word} ${place}`); k++) place = places[(own.length + k + 1) % 8]
  const st = foundSettlement(s, tile, id, [], `${word} ${place}`)
  st.abstractPop = 2
  st.nameChosen = true
  // a founding out of sight is not news; the settlement shows itself when it is seen
  if (canSee(s, tile)) ctx.log({ kind: 'rival', text: `${ch.name} founded ${st.name}.`, tile })
}


/** Relations by chance, as they moved before the ledgers: what runs with diplomacy switched off.
 *  A rival lives by a third of the goods the rivals trade; the player's own selling standing one of
 *  those well below its baseline in the Company's book is undercutting, and wears on that rival
 *  turn by turn. */
function drift(s: GameState, id: number, ctx: TurnContext) {
  const ch = s.charters[id]
  const { crowded, undercut: under } = pressures(s, id)
  const undercut = under.length > 0
  // trade alone makes a rival tense and no more: war needs proof, a raider caught or an attack
  if (undercut && ch.suspicion < C.rivals.tenseAt) ch.suspicion = Math.min(C.rivals.tenseAt, ch.suspicion + C.rivals.suspicionPerUndercut)
  const before = ch.relation
  if (ch.relation === 'peace' && (crowded > 0 && chance(ctx.rngPlay, C.rivals.crowdingRelationPerTurn * crowded) || ch.suspicion >= C.rivals.tenseAt)) ch.relation = 'tense'
  else if (ch.relation === 'tense' && crowded === 0 && ch.suspicion < C.rivals.tenseAt && chance(ctx.rngPlay, 0.01)) ch.relation = 'peace'
  if (ch.relation === 'tense' && ch.suspicion >= C.rivals.warAt) ch.relation = 'war'
  if (before !== ch.relation) ctx.log({ kind: 'rival', text: `${ch.name} are now ${ch.relation} toward you.`, why: ch.relation === 'tense' ? (undercut && crowded === 0 ? `Your consignments have been undercutting their trade: ${under.join(', ')} stand well below what the Company paid before you came.` : 'Settlements within a few tiles of each other crowd, and crowding wears on relations.') : ch.relation === 'war' ? 'Suspicion became certainty.' : 'Distance and quiet mended it.' })
}

export const rivalsSystem: System = {
  id: 'rivals',
  enabled: () => C.flags.rivals,
  resolve(s: GameState, ctx: TurnContext) {
    const diff = difficultyOf(s.settings.difficulty)
    const w = s.world.width
    const mine = s.settlements.filter(x => x.owner === 0)
    const player = s.market.tables[0]
    rivalVoyages(s, ctx)
    for (const ch of s.charters) {
      if (ch.player || ch.fell) continue
      const own = rivalSettlements(s, ch.id)
      if (!own.length) continue
      // growth and strength, abstract
      for (const st of own) {
        // one the player holds for the peace works for no one, and does not grow
        if (st.occupied) { next(ctx.rngPlay); continue }
        st.abstractPop += C.rivals.popGrowthPerTurn * (0.6 + next(ctx.rngPlay) * 0.8)
        if (st.abstractPop > 6 && st.buildings.works === 0 && chance(ctx.rngPlay, 0.02)) st.buildings.works = 1
        if (st.abstractPop > 12 && st.buildings.works === 1 && chance(ctx.rngPlay, 0.01)) st.buildings.works = 2
        if (st.abstractPop > 4 && st.buildings.smelter === 0 && chance(ctx.rngPlay, 0.02)) st.buildings.smelter = 1
        if (st.abstractPop > 8 && st.buildings.linenWorks === 0 && chance(ctx.rngPlay, 0.015)) st.buildings.linenWorks = 1
      }
      ch.strength += C.rivals.strengthPerTurn * diff.rivalExpansion
      // expansion: progress toward the next settlement runs against a drag that grows the way the
      // player's own does, with settlements held, with people to administer and with how far the
      // holdings have spread from the landing, so a rival with eight settlements feels what a player
      // with eight feels. The map's cap is a backstop only; the drag is what sets the number
      const pop = own.reduce((a, st) => a + st.abstractPop, 0)
      const spread = own.reduce((a, st) => a + dist(w, st.tile, ch.landing), 0) / own.length
      const drag = 1 + own.length * C.rivals.expansionPerSettlement + pop * C.rivals.expansionPerPop + spread * C.rivals.expansionPerTile
      const rivalTotal = s.settlements.filter(x => x.owner > 0).length
      const cap = C.rivals.settlementCap[s.settings.size]
      ch.expansion += C.rivals.expansionBase * diff.rivalExpansion * (0.7 + next(ctx.rngPlay) * 0.6) / drag
      // once it is well on the way, it makes up its mind where (an agent with them reports it)
      if (C.flags.diplomacy && ch.expansion >= C.diplomacy.planAt && rivalTotal < cap && recordOf(s, charterParty(ch.id)).plan === null) {
        const site = planSite(s, ch.id, ctx)
        if (site !== null) record(s, charterParty(ch.id)).plan = site
      }
      if (ch.expansion >= 1 && rivalTotal < cap) { ch.expansion = 0; expand(s, ch.id, ctx) }
      else if (ch.expansion >= 1) ch.expansion = 1
      // market footprint: they sell into their own table, and a fraction couples into the player's
      const table = s.market.tables[ch.id]
      for (let k = 0; k < 2; k++) {
        const g = pick(ctx.rngPlay, RIVAL_GOODS)
        const units = pop * C.rivals.marketFootprintPerPop * 0.5
        if (table && table[g]) { table[g].pressure += units; recompute(table[g], g) }
        // a price the player keeps up at a rival's asking, the rivals keep up too (src/sim/word.ts)
        if (player[g] && priceFloor(s, g) === null) { player[g].pressure += units * C.market.rivalCoupling; recompute(player[g], g) }
      }
      // relations. With diplomacy on, each rival's ledger decides (src/sim/diplomacy.ts, which runs
      // next): crowding and undercutting wear on it turn by turn, and nothing is left to chance.
      // With it off, the drift below is what it was: by chance from crowding, and by suspicion
      if (!C.flags.diplomacy) drift(s, ch.id, ctx)
      ch.suspicion = Math.max(0, ch.suspicion - 0.005)
      // war parties: at war, a rival sends a militia from its nearest settlement now and then
      if (ch.relation === 'war' && chance(ctx.rngPlay, 0.08) && mine.length) {
        // from one of its own that nobody else holds
        const free = own.filter(x => !x.occupied)
        const from = (free.length ? free : own).reduce((a, b) => dist(w, a.tile, mine[0].tile) < dist(w, b.tile, mine[0].tile) ? a : b)
        const fielded = s.units.filter(u => u.owner === ch.id && isArmed(u.kind) && !isHull(u.kind)).length
        if (free.length && fielded < Math.max(1, Math.floor(ch.strength / 4))) spawnHostile(s, ch.id, chance(ctx.rngPlay, 0.3) ? 'outrider' : 'militia', from.tile, ch.strength > 12 ? 'hardened' : 'raw')
      }
      // at hard and punitive a rival may tear up its own charter and either win or fall
      if (diff.rivalsMayDeclare && !ch.declared && pop > 20 && s.turn > 150 && chance(ctx.rngPlay, 0.004)) {
        ch.declared = true
        ctx.log({ kind: 'rival', text: `${ch.name} have torn up their charter. Their Company will send a fleet.`, why: 'Rival charters at hard terms can declare. If they win they are independent; if they fall their settlements revert to their Company.' })
      }
      if (ch.declared && !ch.independent && !ch.fell && chance(ctx.rngPlay, 0.02)) {
        if (next(ctx.rngPlay) < Math.min(0.8, ch.strength / 30)) { ch.independent = true; ctx.log({ kind: 'rival', text: `${ch.name} won their war and are independent.` }) }
        else { ch.fell = true; ctx.log({ kind: 'rival', text: `${ch.name} fell. Their settlements are Company holdings now.` }) }
      }
    }
    const anyNear = s.settlements.some(st => st.owner > 0 && mine.some(m => dist(w, st.tile, m.tile) <= 8))
    if (anyNear || s.turn >= C.onboarding.unlockBackstop.rivals) s.charters[0].unlocked.rivals = true
  },
  queueItems(s: GameState): QueueItem[] {
    const out: QueueItem[] = []
    // with diplomacy on, a rival close to war says so itself, with a turn's warning and a sheet to
    // answer it from (src/sim/diplomacy.ts); this card, with no one to talk to, is the old way
    if (!s.charters[0].unlocked.rivals || C.flags.diplomacy) return out
    for (const ch of s.charters) {
      if (ch.player || ch.fell) continue
      if (ch.relation === 'tense' && (ch.suspicion >= C.rivals.warAt * 0.7)) {
        out.push({ key: `tense:${ch.id}`, group: 'tense', type: 3, title: `${ch.name} are close to war`, body: 'Raiding laid at your door and crowding have worn relations thin. Distance and quiet mend them; there is no one to talk to.', explain: 'Relations with the other charters move by what happens, not by what is said.', magnitude: 1, since: s.turn, choices: [] })
      }
    }
    return out
  },
}
