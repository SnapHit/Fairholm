// Which sound belongs to which moment. Nothing here plays anything or touches the page: these are
// plain functions of the game's state, read the way the interface reads it, so the simulation knows
// nothing of sound and tests/sound.test.ts can check them headless.
//
// Two kinds of moment. Something the player did has one sound, at once (`soundFor`). What a turn
// brought is a small phrase (`turnPhrase`): the two or three things that matter most, in a fixed
// order, each begun after the one before has said what it is, never a pile. DECISIONS.md 304.

import { C } from '../sim/constants'
import type { Action } from '../sim/actions'
import type { DispatchEntry, GameState, GoodId } from '../sim/state'
import { sellPrice } from '../sim/market'
import type { SoundName } from './sound-voices'

const S = C.feel.sound

/** How a unit of this kind sounds going somewhere. Every hull is rowed for now: the game has no
 *  sound of sail yet, and the lighter is the only hull the first forty turns see (decision 305). */
function travel(kind: string): SoundName {
  if (kind === 'lander') return 'lander'
  if (kind === 'lighter' || kind === 'trader' || kind === 'raider' || kind === 'cutter' || kind === 'companyShip') return 'oars'
  return 'walk'
}

/** The sound of something the player has just done, read after the action was applied, or null
 *  where it has none. Most actions have none: a sound is for a thing that happens in the country,
 *  not for a button. */
export function soundFor(a: Action, s: GameState): SoundName | null {
  switch (a.t) {
    case 'moveUnit': {
      const u = s.units.find(x => x.id === a.unit)
      // a unit with no moves left is only given its way for next turn, and makes no sound yet
      if (!u || (u.path.length >= a.path.length && u.tile !== a.path[a.path.length - 1])) return null
      return travel(u.kind)
    }
    case 'disembark': case 'embark': return 'oars'
    case 'found': return 'found'
    case 'assignWorker': case 'swapWorkers': case 'autoAssign': case 'equip': return 'work'
    case 'setBuildOrder': return a.queue.length ? 'build' : null
    case 'improve': case 'buildHull': return 'build'
    case 'consign': case 'load': case 'unload': return 'cargo'
    case 'buy': case 'buyImported': case 'buyPassage': case 'educate': case 'makeGood': return 'coins'
    case 'gift': return a.gift.gold ? 'coins' : 'cargo'
    case 'attack': return 'shot'
    // the level being set is heard as it is set
    case 'setSound': return 'coins'
    default: return null
  }
}

/** What is noted before a turn ends, to tell afterwards what the turn brought. */
export interface TurnMark {
  gold: number
  /** How many people the player has: settled, walking and aboard. */
  people: number
  prices: Partial<Record<GoodId, number>>
  /** The dispatch's lines as they stood, by identity: the buffer is capped and turns over. */
  told: Set<DispatchEntry>
  /** Where each of the player's units stood. */
  stood: Map<number, number>
}

/** Counted, not read from the dispatch, whose words change: somebody more is somebody arriving,
 *  however they came. */
const peopleOf = (s: GameState) => s.settlements.filter(x => x.owner === 0).reduce((n, st) => n + st.colonists.length, 0)
  + s.units.filter(u => u.owner === 0).reduce((n, u) => n + (u.colonist ? 1 : 0) + u.aboard.length, 0)

export function markTurn(s: GameState): TurnMark {
  const prices: Partial<Record<GoodId, number>> = {}
  for (const g of Object.keys(s.market.tables[0] ?? {}) as GoodId[]) prices[g] = sellPrice(s, g)
  return {
    gold: s.charters[0]?.gold ?? 0,
    people: peopleOf(s),
    prices,
    told: new Set(s.dispatch),
    stood: new Map(s.units.filter(u => u.owner === 0).map(u => [u.id, u.tile])),
  }
}

/** The queue's groups that are somebody wanting a word: a first meeting, word that is waiting, the
 *  Company's demand, a warning, an ultimatum, a place asking for terms. */
const WORD_GROUPS = new Set(['firstMeeting', 'meeting', 'demand', 'warning', 'ultimatum', 'surrender', 'crewJoin'])

/** One thing the queue holds, as much of it as this file reads. */
export interface Asked { key: string; group: string }

/** Everything the turn brought that has a sound, unordered. `fresh` is what the queue holds now that
 *  it did not when the turn was let go. `shown` is what a picture is carrying this turn
 *  (src/ui/moments.ts, MOMENT-8): the hammer with a building seen going up, boots with somebody
 *  seen walking up, the purse with the count. Those are left out here, since the picture plays them
 *  in its own time, and are here as ever on a turn whose picture is not played. */
export function turnBrought(mark: TurnMark, s: GameState, fresh: Asked[], shown: ReadonlySet<SoundName> = new Set()): Set<SoundName> {
  const got = new Set<SoundName>()
  for (const d of s.dispatch) {
    if (mark.told.has(d)) continue
    if (d.kind === 'build') got.add('finished')
    else if (d.kind === 'war' && /exchanges/.test(d.text)) got.add('shot')
  }
  if (peopleOf(s) > mark.people) got.add('arrive')
  if ((s.charters[0]?.gold ?? 0) - mark.gold >= S.coinsFrom) got.add('coins')
  for (const g of Object.keys(mark.prices) as GoodId[]) {
    const was = mark.prices[g] ?? 0
    if (was > 0 && (was - sellPrice(s, g)) / was >= S.fallFrom) { got.add('fall'); break }
  }
  if (fresh.some(it => it.key.startsWith('word:') || WORD_GROUPS.has(it.group))) got.add('word')
  for (const u of s.units) {
    if (u.owner !== 0) continue
    const was = mark.stood.get(u.id)
    if (was !== undefined && was !== u.tile) { got.add(travel(u.kind)); break }
  }
  for (const name of shown) got.delete(name)
  return got
}

/** Which matter most, the first most of all, when a turn brought more than a phrase can hold. */
const MATTERS: SoundName[] = ['shot', 'word', 'find', 'arrive', 'finished', 'fall', 'coins', 'lander', 'oars', 'walk']
/** The order a phrase is played in: the turn's own wave, then what went somewhere, what was made,
 *  who came, the money, and last whoever is now waiting for an answer, since their card is what the
 *  player is left looking at. */
export const ORDER: SoundName[] = ['turn', 'lander', 'oars', 'walk', 'finished', 'arrive', 'coins', 'fall', 'find', 'shot', 'word']

export interface Note { name: SoundName; atMs: number; db: number }

/** A turn's sounds as one phrase. `by` is who ended the turn. A turn the player ended begins with
 *  the wave, which answers their tap. A turn that ended itself has no wave unless it brought nothing
 *  and none has been heard for `runWaveEveryMs` (`sinceWaveMs` is how long ago the last was), and
 *  then a quieter one; and a unit still under way is heard at that pace too, not every turn.
 *  `carried` is how many sounds the turn's pictures are playing themselves: the phrase has that
 *  many fewer, so the two together are never a pile. */
export function turnPhrase(brought: Set<SoundName>, by: 'player' | 'runner', sinceWaveMs: number, carried = 0): Note[] {
  const P = S.phrase
  const going = (n: SoundName) => n === 'lander' || n === 'oars' || n === 'walk'
  let picked = MATTERS.filter(n => brought.has(n))
  const run = by === 'runner'
  const paced = sinceWaveMs >= S.runWaveEveryMs
  if (run) picked = picked.filter(n => !going(n) || paced)
  const lead: SoundName[] = run ? (picked.length === 0 && paced ? ['turn'] : []) : ['turn']
  picked = picked.slice(0, Math.max(0, P.most - lead.length - carried))
  for (;;) {
    const names = [...lead, ...picked].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
    const notes: Note[] = []
    let at = P.leadMs
    for (const name of names) {
      notes.push({ name, atMs: at, db: run && (name === 'turn' || going(name)) ? S.runWaveDb : 0 })
      at += S.saysMs[name] + P.gapMs
    }
    // all begun within the phrase's length, or the least of them is left out and it is laid again
    if (!notes.length || notes[notes.length - 1].atMs <= P.withinMs || !picked.length) return notes
    picked = picked.slice(0, -1)
  }
}
