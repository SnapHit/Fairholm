// Shared by the tests: a game played through its opening by the machine, so that a test about the
// market or the war begins ashore the way a player's game does, with the lander beached and the
// first settlement founded where the autopilot judged best.

import { createGame, applyAction } from '../src/sim/actions'
import { openingAction } from '../src/sim/autopilot'
import type { GameState, Settings } from '../src/sim/state'

/** Sail the player's lander to the best coast and found. Returns the turn the settlement was
 *  founded on, or -1 if the voyage ran out of turns. Nothing else is done with the turns. */
export function playOpening(s: GameState, maxTurns = 40): number {
  for (let i = 0; i < maxTurns; i++) {
    if (s.settlements.some(x => x.owner === 0)) return s.turn
    let guard = 0
    for (;;) {
      const a = openingAction(s)
      if (!a || guard++ > 4) break
      applyAction(s, a)
      if (a.t === 'found') break
    }
    if (s.settlements.some(x => x.owner === 0)) return s.turn
    applyAction(s, { t: 'endTurn' })
  }
  return -1
}

/** A new game, ashore. The play stream is left where the opening left it unless the caller sets it. */
export function arrived(seed: string, partial: Partial<Settings> = {}, now = 5): GameState {
  const s = createGame(seed, partial, now)
  const founded = playOpening(s)
  if (founded < 0) throw new Error(`the opening did not found within forty turns for seed ${seed}`)
  return s
}

// ---- diplomacy: a game ashore with the rivals founded, and ways to bring a party into sight ------

import { makeUnit } from '../src/sim/units'
import { makeColonist } from '../src/sim/labour'
import { dist, isLand } from '../src/sim/worldgen'
import { partyInfo } from '../src/sim/diplomacy'
import { diplomacyOf } from '../src/sim/ledger'
import type { PartyId } from '../src/sim/state'

/** A game ashore in which every rival has founded. */
export function ashore(seed: string, partial: Partial<Settings> = { size: 'small', difficulty: 'standard' }): GameState {
  const s = arrived(seed, partial, 5)
  for (let i = 0; i < 40 && s.charters.slice(1).some(c => !s.settlements.some(x => x.owner === c.id)); i++) applyAction(s, { t: 'endTurn' })
  return s
}

/** Put one of the player's colonists down where it sees a tile, as if it had walked there. */
export function scoutAt(s: GameState, tile: number) {
  const w = s.world.width
  const near = s.world.tiles.map((_, i) => i).filter(i => dist(w, i, tile) === 1 && isLand(s.world.tiles[i]))[0] ?? tile
  const u = makeUnit(s, 0, 'colonist', near, makeColonist(s, 'free'))
  u.order = { kind: 'reserve' }
  s.units.push(u)
  return u
}

/** Meet a party: bring it into sight, and answer its first meeting by the answer at `choice`. Any
 *  other meeting that opens first is answered by the answer `others` gives it, or its first. Does
 *  nothing where the party has been met already. */
export function meet(s: GameState, id: PartyId, choice = 0, others: Record<PartyId, number> = {}) {
  if (diplomacyOf(s).parties[id]?.met != null) return
  const info = partyInfo(s, id)!
  const place = info.kind === 'crew' ? info.place! : s.settlements.find(x => x.owner === Number(id.split(':')[1]))!.tile
  const u = scoutAt(s, place)
  applyAction(s, { t: 'setPace', pace: s.settings.pace })
  for (let i = 0; i < 40 && diplomacyOf(s).meeting !== id; i++) {
    const open = diplomacyOf(s).meeting
    if (open !== null) applyAction(s, { t: 'answerMeeting', choice: others[open] ?? 0 })
    else applyAction(s, { t: 'endTurn' })
  }
  if (diplomacyOf(s).meeting !== id) throw new Error(`the meeting with ${id} did not open`)
  applyAction(s, { t: 'answerMeeting', choice })
  s.units = s.units.filter(x => x !== u)
}

/** A game ashore with all three charters met, each by the answer given (the second of each by
 *  default: the blunt one, which agrees nothing, so a test starts with nothing in force). */
export function acquainted(seed: string, answers: [number, number, number] = [1, 1, 1], partial?: Partial<Settings>): GameState {
  const s = ashore(seed, partial)
  const all: Record<PartyId, number> = { 'charter:1': answers[0], 'charter:2': answers[1], 'charter:3': answers[2] }
  for (const k of [1, 2, 3]) meet(s, `charter:${k}`, answers[k - 1], all)
  return s
}
