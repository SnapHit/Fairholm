// The one next step, and the ladder of goals it climbs. docs/builds/first-forty-turns.md section 5,
// DECISIONS.md 289 to 291.
//
// Somebody new, with nobody to ask, should know what to do on every turn. Until this file the goal
// at the top, the card at the foot and the orange button were worked out in three places and said
// three things: "Consign something" above "Nothing in the build order" beside End turn. Now one
// function decides, `nextStep`, and all three read it:
//
// - **The goals are a ladder worked out from the state.** Each rung says what it is in a few words,
//   why it is worth doing in one sentence, how far along it is where that helps, and whether it is
//   met. The goal the player is on is the first rung not yet met that the state leaves open and that
//   has something for the player to do now; with nothing to do on any, the first one under way, with
//   how far along it is. It is never stored. Only that a rung was met is kept (`state.goals`), so a
//   goal once met stays met and its line in the dispatch is written once
// - **The goal the player is on is a card**, the first in the queue after whatever is going wrong,
//   with its step as its first choice. So the top card is the goal, by construction
// - **The orange button is that card's step**, in words that say what will happen, while the opening
//   is being led (`led`). It never moves a unit: where the step is a move, the button shows where to
//   hold (`show`), as Show me always did for the lander
// - **One new thing at a time.** The cards a rung replaces, and the kinds of card that belong to a
//   later rung, are held back (`holdsBack`) until the rung before has been dealt with. Nothing about
//   something going wrong is ever held back
//
// A rung the ground makes impossible is not open, and is passed over rather than shown as stuck.
// Nothing here writes to the state but `noteGoals`, which `applyAction` calls.

import { C, difficultyOf } from './constants'
import type { GameState, Settlement, Unit, QueueItem, QueueChoice, DerivedQueue, GoodId, TileGood, BuildingLine, PartyId, TurnContext } from './state'
import type { System } from './turn'
import { landing, compass, sweepWay, settlerFrom, sendChoices, groundWords, markedReach, bestSites, woodedSite, bareWillDo, canLookFrom, homeScore, siteReport } from './autopilot'
import { foundingProblem, previewFlows, foodFlow } from './settlement'
import { goldPassageCost, passageCost, buildingWorkers, tileOffers, tileYield, workerOutput, workableTiles } from './labour'
import { canConsign, cargoGood, MADE_GOODS } from './market'
import { firstBuildChoices, betterChoices, isFirstChoice, foodFix, refineFix, toolingFix, meetingFix, settlementProblems, FIRST_BUILDING_WORDS } from './problems'
import { diplomacyOf, hasMet, charterParty, crewParty, lineCrossedAt } from './ledger'
import { partyInfo } from './diplomacy'
import { signatoryCost, nationalResolve, grievanceGathered } from './grievance'
import { dist } from './worldgen'
import { overhead, turnsLeft, wakeCard, wakeProblem, passageChoices, passageWords, fareOpen } from './ship'
import { findsOf, findsTold } from './finds'
import { nameOf, firstName } from './people'
import { consignPreview } from './market'
import { differs } from './autopilot'

export type GoalId = 'ashore' | 'fed' | 'building' | 'coast' | 'cargo' | 'look' | 'shop' | 'newcomer' | 'second' | 'made' | 'met' | 'agreement' | 'grow' | 'tooling' | 'demand' | 'signatory' | 'places' | 'dozen' | 'learn' | 'better' | 'two' | 'third' | 'resolve'

/** What the player can do about a rung now: the card's words and choices, and how the orange button
 *  puts it. */
interface StepSpec {
  /** The card's title: what to do, in a few words. */
  title: string
  /** One or two sentences under it. */
  body: string
  /** The words on the orange button. */
  label: string
  choices: QueueChoice[]
  show?: { unit: number; tile: number; say: string }
  choose?: boolean
  unit?: number
  tile?: number
  settlement?: number
  party?: PartyId
  opens?: QueueItem['opens']
}

interface Rung {
  id: GoalId
  /** The goal, in a few words, for the line at the top. */
  goal(s: GameState): string
  /** Why it is worth doing, in one sentence. */
  why(s: GameState): string
  /** How far along it is, where that helps: "flax 14 of 25". */
  progress?(s: GameState): string | null
  /** What brings it about, or why it stands still and what would move it, in a few words the goal
   *  line can carry: a goal always has a way to it (decision 314). */
  how?(s: GameState): string | null
  /** Whether it is met, from the state as it stands. */
  done(s: GameState): boolean
  /** Whether it can be worked toward at all now. A rung that is not is passed over. */
  open(s: GameState): boolean
  /** Whether it is only waiting its turn: not open yet, and going to be. The opening is still led
   *  while one of its rungs is, or the hand over would come in a quiet turn before it (decision 321). */
  soon?(s: GameState): boolean
  /** Whether the player has set it going themselves, and it is not done yet: past the opening that one is the
   *  goal, whatever else there is, and has the button while there is anything to do about it. */
  begun?(s: GameState): boolean
  /** What there is for the player to do about it now, or null while it is under way by itself. */
  step(s: GameState): StepSpec | null
  /** The line the dispatch gets when it is met. */
  met(s: GameState): string
}

const mine = (s: GameState) => s.settlements.filter(x => x.owner === 0)
const home = (s: GameState): Settlement | undefined => s.settlements.find(x => x.owner === 0)
const boat = (s: GameState): Unit | undefined => s.units.find(u => u.owner === 0 && u.kind === C.lander.boat)
const everyone = (s: GameState) => mine(s).reduce((n, st) => n + st.colonists.length, 0) + s.units.filter(u => u.owner === 0).reduce((n, u) => n + (u.colonist ? 1 : 0) + u.aboard.length, 0)
const cap = (t: string) => t ? t[0].toUpperCase() + t.slice(1) : t

/** The workshops that turn something grown into something made, by what they take. */
const MADE_FROM: Partial<Record<GoodId, BuildingLine>> = { flax: 'linenWorks', hemp: 'ropeWorks', madder: 'dyeWorks', bloom: 'still' }

/** The goods made from a crop, and the workshop each comes out of. */
const MADE_FROM_OUT: Partial<Record<GoodId, BuildingLine>> = { linen: 'linenWorks', cordage: 'ropeWorks', dye: 'dyeWorks', attar: 'still' }
const MADE = MADE_GOODS

/** The made good a settlement of the player's holds most of, where one is being made or held: what
 *  a cargo of something made would be. */
function madeCargo(s: GameState): { st: Settlement; good: GoodId } | null {
  let best: { st: Settlement; good: GoodId } | null = null
  for (const st of mine(s)) for (const g of MADE) {
    const line = MADE_FROM_OUT[g]!
    if (st.stock[g] <= 0 && !(st.buildings[line] > 0 && buildingWorkers(st, line) > 0)) continue
    if (!best || st.stock[g] > best.st.stock[best.good]) best = { st, good: g }
  }
  return best
}

/** Whether somebody of the player's works a workshop that makes a good from a crop, with the crop to work. */
function making(s: GameState): { st: Settlement; line: BuildingLine } | null {
  for (const st of mine(s)) for (const line of Object.values(MADE_FROM) as BuildingLine[]) {
    const input = C.buildings.lines[line].input!
    if (st.buildings[line] > 0 && buildingWorkers(st, line) > 0 && (st.stock[input] > 0 || st.colonists.some(c => c.job.kind === 'tile' && c.job.good === input))) return { st, line }
  }
  return null
}

/** The first of the player's colonists out on the land, who is walking to found: not one on the way to live
 *  at a place there is already. */
function settler(s: GameState): Unit | undefined {
  return s.units.find(u => u.owner === 0 && u.kind === 'colonist' && !!u.colonist && !(u.order?.kind === 'goto' && s.settlements.some(x => x.owner === 0 && x.tile === (u.order as { tile: number }).tile)))
}

/** Who is offered first to go and found the second settlement: the lesser of two hands in the
 *  carpenter's shop, where there are two, since what they make there is least missed; else whoever
 *  the settlement can best spare (`settlerFrom`). The one growing its only crop was the one sent
 *  until this was written, and the first cargo then took twenty turns. The player chooses (350). */
function whoGoes(s: GameState, st: Settlement): number {
  const hands = st.colonists.map((c, i) => ({ c, i })).filter(x => x.c.job.kind === 'building' && x.c.job.line === 'carpenter')
  if (hands.length >= 2 && st.colonists.length >= C.founding.fromPeople) return hands.sort((a, b) => workerOutput(a.c, 'carpenter') - workerOutput(b.c, 'carpenter'))[0].i
  return settlerFrom(s, st)
}

/** Whether a colonist stands on ground the game would stand behind founding on: legal, clear of any
 *  line agreed, and with forest in sight to build with. */
export function goodGroundHere(s: GameState, u: Unit): boolean {
  if (s.settlements.some(x => x.tile === u.tile) || foundingProblem(s, u.tile) !== null || lineCrossedAt(s, u.tile)) return false
  // ground they marked at an old place is what they came for, whatever else is round it (decision 350)
  if (markedReach(s, u.tile)) return true
  const here = siteReport(s, u.tile)
  if (here.forest > 0) {
    // forest is not enough by itself: "good ground here" stood over food for four, on the way to a
    // place marked three times as good (decision 336). It has food as well, or nothing better is known
    if (here.food >= C.guide.home.food) return true
    const best = woodedSite(s, u)
    return best === undefined || homeScore(s, best) <= homeScore(s, u.tile)
  }
  // bare ground only where nothing with forest can be walked to and they have looked for some, which
  // is when the map marks it (decision 335)
  return bareWillDo(s, u)
}


/** How many are asleep in the ship or on their way down from it. */
function asleep(s: GameState): number {
  const ship = overhead(s)
  return ship ? ship.asleep.length + ship.coming.length : 0
}

/** Whether the ground the second settlement would be sent to is of another kind than the first's,
 *  so that the goal says "different ground" only where the map will mark some (decision 319). */
function secondDiffers(s: GameState): boolean {
  const st = home(s)
  if (!st) return true
  const u = settler(s)
  const from = u ?? st
  const site = woodedSite(s, from) ?? (bareWillDo(s, from) ? bestSites(s, { tile: from.tile }, 1, { walk: true, seen: true })[0] : undefined)
  return site === undefined || differs(s, st.tile, site)
}

/** How far what is going up at a settlement has got: "frame 12 of 30, 3 more a turn". Null where nothing is. */
function frameProgress(s: GameState, st: Settlement): string | null {
  const id = st.building?.id ?? st.buildQueue[0]
  if (!id || id.imported) return null
  const cost = C.buildings.costs[id.tier]!
  const made = previewFlows(s, st).made.frame ?? 0
  const has = Math.min(cost.frame, Math.floor((st.building?.frame ?? 0) + st.frame))
  // (a better building waits for tooling as often as for frame: whichever is the further off is said)
  if (cost.tooling > 0 && has >= cost.frame) return `tooling ${Math.min(cost.tooling, Math.floor((st.building?.tooling ?? 0) + st.stock.tooling))} of ${cost.tooling}`
  if (has >= cost.frame) return 'up next turn'
  return `frame ${has} of ${cost.frame}${made > 0 ? `, ${made} more a turn` : ''}`
}

/** The goods made from a crop that the player's settlements make now, each once. */
function madeKinds(s: GameState): GoodId[] {
  const out = new Set<GoodId>()
  for (const st of mine(s)) for (const [out1, line] of Object.entries(MADE_FROM_OUT) as [GoodId, BuildingLine][]) {
    const input = C.buildings.lines[line].input!
    if (st.buildings[line] > 0 && buildingWorkers(st, line) > 0 && (st.stock[input] > 0 || st.colonists.some(c => c.job.kind === 'tile' && c.job.good === input))) out.add(out1)
  }
  return [...out]
}

/** A second thing to make for sale: at whichever settlement of the player's could make one that none
 *  makes yet, by who could be put to it, the workshop to build, or somebody to send. */
function secondMade(s: GameState): StepSpec | null {
  const made = madeKinds(s)
  for (const st of mine(s)) {
    const f = refineFix(s, st)
    if (f && !made.includes(f.output)) {
      const pays = (g: GoodId) => s.market.tables[0][g].price
      return { title: `${cap(f.input)} becomes ${f.output}`, label: f.choice.label, settlement: st.id, opens: f.build ? 'build' : 'settlement', choices: [f.choice],
        body: `At ${st.name}. The Company pays ${pays(f.input)} for ${f.input} and ${pays(f.output)} for ${f.output}. ${f.build ? 'A workshop there would turn one into the other.' : `The workshop for it stands empty${f.who ? `, and ${f.who} can best be spared for it` : ''}.`}` }
    }
    const sent = settlementProblems(s, st).find(x => x.group === 'shopEmpty')
    if (sent && sent.choices.length) return { title: sent.title, body: sent.body, label: sent.step?.label ?? sent.choices[0].label, choose: sent.step?.choose, settlement: st.id, opens: 'settlement', choices: sent.choices }
  }
  return null
}

/** The nearest of the Crew's settlements the player knows that would still teach a crop. */
function teaches(s: GameState): { name: string; teaches: string } | null {
  const st = home(s)
  if (!st) return null
  return s.predecessors.filter(p => !p.gone && !p.taught && !p.closed && p.alarm <= C.predecessors.alarmRefuse && hasMet(s, crewParty(p.id)))
    .sort((a, b) => dist(s.world.width, st.tile, a.tile) - dist(s.world.width, st.tile, b.tile))[0] ?? null
}

/** Whether somebody is a master of a crop the Crew teach. */
function taughtByCrew(c: { standing: string; speciality?: unknown }): boolean {
  return c.standing === 'master' && C.labour.predecessorSkills.includes(c.speciality as TileGood)
}

/** The first of the player's settlements that grows a crop a workshop could work, or holds enough of one. */
function growing(s: GameState): Settlement | null {
  return mine(s).find(st => (Object.keys(MADE_FROM) as GoodId[]).some(g => st.stock[g] >= C.onboarding.refiningUnlockCrop || st.colonists.some(c => c.job.kind === 'tile' && c.job.good === g))) ?? null
}

/** Whether a settlement has ore to work: a tile of it in reach, or a smelter already. Not a little ore or
 *  metal held: a handful carried home from an old place is not a trade. */
function oreInReach(s: GameState, st: Settlement): boolean {
  if (st.buildings.smelter > 0) return true
  return workableTiles(s, st).some(i => { const t = s.world.tiles[i]; return t.explored && (tileOffers(t) as TileGood[]).includes('ore') && tileYield(s, i, 'ore', null) >= C.guide.oreWorth })
}

/** What there is to do now toward a new settlement, sent out from `st`: somebody chosen to go, the ring for
 *  them to walk to, or Found here once they stand on good ground. Null while they are on the way. */
function foundStep(s: GameState, st: Settlement): StepSpec | null {
  const w = s.world.width
  const u = settler(s)
  if (u) {
    if (u.path.length > 0 || u.order?.kind === 'goto') return null
    const bare = siteReport(s, u.tile).forest === 0
    const marked = markedReach(s, u.tile)
    if (goodGroundHere(s, u)) return {
      title: marked ? 'The place you marked is in reach' : bare ? 'The best ground there is near by' : 'Good ground for a settlement', label: 'Found here', unit: u.id, tile: u.tile,
      body: `Here there is ${siteReport(s, u.tile).words}. ${bare ? `${marked ? 'There is no forest round it' : 'Nowhere near by has forest'}, so ${st.name} would make the frame for what is built here, and carry it over.` : `Found here, and ${u.colonist?.name ? firstName(u.colonist) : 'this one'} becomes the first of a new settlement.`}`,
      choices: [{ label: 'Found here', action: { t: 'found', unit: u.id } }],
    }
    // ground with forest is walked to; where none has been seen they look for some while there is
    // anywhere near by to look; and only then is bare ground marked, for what it is
    const wooded = woodedSite(s, u)
    if (wooded === undefined && u.order?.kind === 'explore') return null
    if (wooded === undefined && !bareWillDo(s, u)) return {
      title: 'No good ground in sight', label: 'Look for ground', unit: u.id, tile: u.tile,
      body: `Nowhere seen within a walk, but round ${st.name}, has forest to build with. Sent looking, they stop when they see ground fit for a settlement.`,
      choices: [{ label: 'Look for ground', action: { t: 'setUnitOrder', unit: u.id, order: { kind: 'explore', until: 'site' } } }],
    }
    const site = wooded ?? bestSites(s, { tile: u.tile }, 1, { walk: true, seen: true })[0]
    if (site === undefined) return null
    const say = 'Press and hold the marked ground, then let go to walk there.'
    return { title: 'Walk them to new ground', label: 'Show me where', unit: u.id, tile: u.tile, show: { unit: u.id, tile: site, say }, choices: [],
      body: `${cap(groundWords(s, site))} is marked ${dist(w, u.tile, site)} tiles ${compass(w, u.tile, site)}. ${say}` }
  }
  const who = whoGoes(s, st)
  if (who < 0) return null
  // (bare ground is offered only where there is nowhere left near by to look for better)
  const site = woodedSite(s, st) ?? (bareWillDo(s, st) ? bestSites(s, st, 1, { walk: true, seen: true })[0] : undefined)
  if (site !== undefined) return {
    title: `${st.name} can found a new settlement`, label: 'Choose who goes', choose: true, settlement: st.id, opens: 'settlement',
    body: `Someone can be spared, and ${groundWords(s, site)} lies ${dist(w, st.tile, site)} tiles ${compass(w, st.tile, site)}. Whoever you send stands on the map with that ground marked, ready to walk there.`,
    choices: sendChoices(s, st, { first: who }),
  }
  return canLookFrom(s, st.tile) ? {
    title: `${st.name} could found a new settlement`, label: 'Choose who goes to look', choose: true, settlement: st.id, opens: 'settlement',
    body: `Someone can be spared, but no other ground with forest to build with has been seen within a walk of ${st.name}. Whoever you send looks by themselves, and stops when they see some.`,
    choices: sendChoices(s, st, { first: who, order: { kind: 'explore', until: 'site' } }),
  } : null
}

/** Somebody more brought out for gold, for the goals that ask for more people: what the purse is for. They
 *  said "by passage (75 gold), Word (52)" with six hundred in it and nothing to tap (decision 357). */
function fareStep(s: GameState): StepSpec | null {
  const dest = fareOpen(s), fare = dest ? passageWords(s) : null
  return dest && fare ? {
    title: fare.title, label: fare.label, settlement: dest.id, choose: (s.applicants?.length ?? 0) > 1,
    body: `${fare.body} Word of your cargoes brings people too, one for every ${passageCost(s)} Word, for nothing.`,
    choices: passageChoices(s),
  } : null
}

const RUNGS: Rung[] = [
  {
    id: 'ashore',
    goal: () => 'Find a coast with food and forest, and go ashore',
    why: () => 'Where you go ashore is your first settlement, and its ground decides what it can be. Forest is what everything is built from.',
    done: s => mine(s).length > 0,
    open: () => true,
    met: s => `You are ashore. ${home(s)?.name ?? 'The settlement'} is founded.`,
    step(s) {
      const L = landing(s)
      if (!L || !L.lander.aboard.length) return null
      const w = s.world.width
      if (L.best !== null && !L.poor) {
        const r = siteReport(s, L.best)
        return {
          title: 'Good ground to go ashore on', label: 'Found here', unit: L.lander.id, tile: L.lander.tile,
          body: `The shore beside the lander has ${r.words}. Found here beaches the lander, and everyone aboard becomes your first settlement. Any other ring on the shore can be tapped to look at it first.`,
          choices: [{ label: 'Found here', action: { t: 'found', unit: L.lander.id, tile: L.best } }],
        }
      }
      if (L.hint !== null) {
        const say = 'Press and hold the ring on the water, then let go to sail there.'
        const where = L.toward !== null ? compass(w, L.lander.tile, L.toward) : null
        return L.poor
          ? { title: 'No forest on this shore', label: 'Show me', unit: L.lander.id, tile: L.lander.tile, show: { unit: L.lander.id, tile: L.hint, say }, choices: [],
              body: `Nothing could be built here without buying the timber.${where ? ` Better ground lies ${where}.` : ''} ${say}` }
          : { title: 'The lander is at sea', label: 'Show me', unit: L.lander.id, tile: L.lander.tile, show: { unit: L.lander.id, tile: L.hint, say }, choices: [],
              body: `${L.lander.aboard.length} aboard. ${say} It sails ${C.lander.moves} tiles a turn.` }
      }
      // bare ground, and nowhere better within reach: it can be founded on, and the game asks first
      if (L.best !== null && L.toward === null) return {
        title: 'Bare ground, and nothing better near', label: 'Found here', unit: L.lander.id, tile: L.lander.tile,
        body: 'No shore with forest lies within three moves. Found here, and timber will have to be bought, or sail on and look further.',
        choices: [{ label: 'Found here', action: { t: 'found', unit: L.lander.id, tile: L.best } }],
      }
      return null
    },
  },
  {
    id: 'fed',
    goal: s => `Feed ${home(s)?.name ?? 'the settlement'}, with food to spare`,
    why: () => 'Everyone eats one food a turn. What is left over is banked, and enough of it raises another pair of hands.',
    done: s => { const st = home(s); return !!st && foodFlow(s, st) >= C.guide.foodSpare },
    open: s => !!home(s),
    met: s => `${home(s)?.name ?? 'The settlement'} is fed, with food to spare.`,
    step(s) {
      const st = home(s)!
      const fix = foodFix(s, st)
      return fix ? { title: `${st.name} needs more food`, label: fix.label, settlement: st.id, opens: 'settlement', choices: [fix],
        body: `It grows ${foodFlow(s, st) + st.colonists.length * C.labour.eats} food a turn and eats ${st.colonists.length * C.labour.eats}. One more on food puts it ahead.` } : null
    },
  },
  {
    id: 'building',
    goal: () => 'Put up your first building',
    why: () => 'Everything a settlement becomes, it builds. A carpenter makes frame from timber, and every building is made of frame.',
    progress(s) {
      const st = home(s)
      return st ? frameProgress(s, st) : null
    },
    how(s) {
      const st = home(s)
      if (!st || !(st.building ?? st.buildQueue[0])) return null
      return (previewFlows(s, st).made.frame ?? 0) > 0 ? null : 'nobody is making frame'
    },
    done: s => { const st = home(s); return !!st && (st.conditions['built'] !== undefined || Object.values(st.buildings).reduce((n, t) => n + t, 0) > C.guide.foundedWith || mine(s).length > 1) },
    open: s => !!home(s),
    met: s => `${home(s)?.name ?? 'The settlement'} has put up its first building.`,
    step(s) {
      const st = home(s)!
      if (!isFirstChoice(s, st)) return null
      const options = firstBuildChoices(s, st)
      return options.length ? {
        title: `Choose ${st.name}'s first building`, label: 'Choose a building', settlement: st.id, opens: 'build', choose: true, body: FIRST_BUILDING_WORDS,
        choices: options.map(o => ({ label: `${o.name} · ${o.turns} turn${o.turns === 1 ? '' : 's'}`, hint: o.brings, action: o.action })),
      } : null
    },
  },
  {
    id: 'coast',
    goal: () => 'Send the boat to look along the coast',
    why: () => 'Nothing is known of this country but what you have seen. The boat can look along the coast by itself while the settlement works.',
    done: s => { const b = boat(s), st = home(s); return !!b && !!st && (b.order !== null || b.path.length > 0 || dist(s.world.width, b.tile, st.tile) > 1) },
    open: s => { const b = boat(s); return !!b && !!home(s) && sweepWay(s, b) !== null },
    met: () => 'The boat sets off along the coast when the turn ends.',
    step(s) {
      const b = boat(s)!, st = home(s)!
      return {
        title: 'Your boat is waiting', label: 'Send the boat exploring', unit: b.id, tile: b.tile,
        body: `The boat the lander carried is a lighter, afloat beside ${st.name}. Sent exploring, it follows the coast by itself and shows you what is there.`,
        choices: [{ label: 'Send the boat exploring', action: { t: 'setUnitOrder', unit: b.id, order: { kind: 'explore' } } }],
      }
    },
  },
  {
    // while the ship is overhead somebody new is somebody woken: the first lesson in how people come
    // (decision 312). With no ship, in a game from before it or after it has gone, it is a passage
    id: 'newcomer',
    goal: s => { const n = asleep(s); return n ? `Wake one of the ${n} asleep in the ship` : 'Bring out somebody new' },
    why: s => asleep(s)
      ? `The lander carried the first of you. The rest are asleep in the ship overhead, which leaves in ${turnsLeft(s)} turns. Food to spare lets one more come down, and whoever is still asleep when it goes, goes home with it.`
      : 'Every pair of hands is another job done. Word of your cargoes brings settlers out by itself, and gold buys a passage sooner.',
    progress: s => { const ship = overhead(s); return asleep(s) ? (ship!.coming.length ? `${nameOf(ship!.coming[0])} comes down next turn` : null) : `Word ${Math.floor(s.charters[0].word)} of ${passageCost(s)}` },
    how(s) {
      if (!asleep(s)) return `Word of your cargoes brings one, or ${goldPassageCost(s)} gold buys a passage`
      const p = wakeProblem(s)
      return p?.kind === 'wait' ? `the next can be woken in ${p.turns} turn${p.turns === 1 ? '' : 's'}` : p?.kind === 'food' ? 'food to spare lets one more come down: put one more on food' : null
    },
    done: s => (s.charters[0].passages > (s.ship?.woken ?? 0)) || everyone(s) > difficultyOf(s.settings.difficulty).startingColonists,
    open: s => { const st = home(s); return !!st && (asleep(s) ? s.turn >= st.founded + C.ship.firstWake : s.telemetry.firstConsignment !== null || s.charters[0].gold >= goldPassageCost(s)) },
    met: () => 'Somebody new has come ashore.',
    step(s) {
      const st = home(s)!
      if (asleep(s)) {
        const w = wakeCard(s)
        return w && w.step ? { title: w.title, body: w.body, label: w.step.label, choose: w.step.choose, choices: w.choices, settlement: w.settlement, tile: w.tile, opens: w.opens } : null
      }
      const cost = goldPassageCost(s)
      if (s.charters[0].gold < cost) return null
      const fare = passageWords(s)
      return fare ? {
        title: fare.title, label: fare.label, settlement: st.id, choose: (s.applicants?.length ?? 0) > 1,
        body: `${fare.body} Word of your cargoes brings people too, one for every ${passageCost(s)} Word, for nothing.`,
        choices: passageChoices(s),
      } : null
    },
  },
  {
    // the first cargo is what there is to send (decision 313): a hold of twenty five stood at "flax 10 of 25"
    // for turns on end, and on ground with no crop there was no cargo at all. While the ship is
    // overhead it takes food and timber too, and pays at the end of the turn
    id: 'cargo',
    goal: s => overhead(s) ? 'Send the ship something for its hold' : 'Send your first cargo to the Company',
    why: s => overhead(s)
      ? `The ship overhead is provisioning for the crossing home, and takes what you can spare: food and timber as well as crops. It pays at the end of the turn, and less the more of one thing it is sent.${asleep(s) ? ' Sending food keeps nobody asleep: that goes by what grows each turn, not by what is stored.' : ''}`
      : 'The Company pays for what you send home, and word of it brings settlers out. It pays less the more of one thing it is sent.',
    progress(s) {
      const st = home(s)
      const c = st ? cargoGood(s, st) : null
      return c && c.held < C.ship.cargo ? `${c.good} ${Math.floor(c.held)} of ${C.ship.cargo}` : null
    },
    how(s) {
      const st = home(s)
      const c = st ? cargoGood(s, st) : null
      if (!st || !c) return 'nothing here to spare yet: somebody on a crop would grow some'
      const made = (st.lastProduced[c.good] ?? 0)
      return c.held >= C.ship.cargo ? null : made > 0 ? `${st.name} makes about ${made} ${c.good} a turn` : `what ${st.name} can spare grows turn by turn`
    },
    done: s => s.telemetry.firstConsignment !== null,
    open: s => { const st = home(s); return !!st && canConsign(s, st).ok && cargoGood(s, st) !== null && (!overhead(s) || s.turn >= st.founded + C.ship.cargoAfter) },
    met: s => overhead(s) ? 'Your first cargo has gone up to the ship. It pays at the end of the turn.' : 'Your first cargo is on its way. The Company pays when it lands.',
    step(s) {
      const st = home(s)!
      const c = cargoGood(s, st)
      if (!c || c.held < C.ship.cargo) return null
      const n = Math.min(Math.floor(c.held), C.market.lotSize)
      const p = consignPreview(s, c.good, n)
      const falls = p.after < p.first ? ` It pays ${p.first} each now and ${p.after} after this much: the more of one thing is sent, the less each is worth.` : ` It pays ${p.first} each.`
      if (overhead(s)) return {
        title: 'Your first cargo', label: `Send ${n} ${c.good} to the ship`, settlement: st.id, opens: 'market',
        body: `${st.name} can spare ${n} ${c.good}, and the ship overhead will take it for its hold.${falls} The gold comes at the end of this turn.${c.good === 'food' && asleep(s) ? ' It keeps nobody asleep: that goes by what grows each turn.' : ''}`,
        choices: [{ label: `Send ${n} ${c.good} to the ship`, action: { t: 'consign', settlement: st.id, good: c.good, amount: n } }],
      }
      const turns = C.market.crossingTurns[s.settings.crossing]
      return {
        title: 'Your first cargo', label: 'Send your first cargo', settlement: st.id, opens: 'market',
        body: `${st.name} holds ${n} ${c.good} it does not need. Send it to the Company, who pay for it when it lands, ${turns} turns from now. That is a consignment.${falls}`,
        choices: [{ label: `Send ${n} ${c.good}`, action: { t: 'consign', settlement: st.id, good: c.good, amount: n } }],
      }
    },
  },
  {
    // the settlement's own screen, asked for once the first building is rising and there has been a
    // few turns' quiet: opened unasked straight after founding it was a wall of numbers (DECISIONS.md
    // 295), and nobody was ever told that a person can be carried to other work
    id: 'look',
    goal: s => `Look in on ${home(s)?.name ?? 'the settlement'}`,
    why: () => 'Everyone has one job. On the settlement\'s screen a person carried onto other ground, or into a building, takes up that work instead.',
    done: s => { const st = home(s); return !!s.charters[0].explained['settlementSeen'] || (!!st && s.turn - st.founded > C.guide.lookBy) },
    open: s => { const st = home(s); return !!st && s.turn - st.founded >= C.guide.lookAfter },
    soon: s => { const st = home(s); return !!st && s.turn - st.founded < C.guide.lookAfter },
    // (taken as seen after a while whatever was opened, and then nothing is said)
    met: s => s.charters[0].explained['settlementSeen'] ? `You have looked in on ${home(s)?.name ?? 'the settlement'}. A person carried to other ground or a building changes their work.` : '',
    step(s) {
      const st = home(s)!
      return {
        title: `See who does what at ${st.name}`, label: `Open ${st.name}`, settlement: st.id, opens: 'settlement', tile: st.tile,
        body: 'Its screen shows the ground around it, who works each piece and what it gives. Carry a person onto other ground, or into a building, to change their work.',
        choices: [{ label: `Open ${st.name}`, action: { t: 'markExplained', key: 'settlementSeen' } }],
      }
    },
  },
  {
    id: 'shop',
    goal: () => 'Make something from what you grow',
    why: () => 'Made goods pay far more than what they are made from, and their price falls more slowly.',
    done: s => making(s) !== null,
    // only where somebody grows a crop here, or enough of one is held to be worth a workshop: a
    // handful that came as a gift, on ground that grows none, is not a goal (it stood unmet for good).
    // And after the first cargo, where there can be one: the crop is sold as it grows once, and then the
    // player is shown what it is worth made up, which is the order the lesson is learned in
    open: s => { const st = home(s); return !!st && (s.telemetry.firstConsignment !== null || !canConsign(s, st).ok || cargoGood(s, st) === null) && growing(s) !== null },
    progress(s) {
      const st = growing(s)
      const b = st?.building
      if (!st || !b || !Object.values(MADE_FROM).includes(b.id.line)) return null
      return frameProgress(s, st)
    },
    // (what stands in the way, by name: "a workshop, somebody in it, and the crop" said what it takes and
    // not what was wanting, and stood for seven turns behind an academy nobody could finish, 336)
    how(s) {
      const st = growing(s)
      if (!st) return null
      const g = (Object.keys(MADE_FROM) as GoodId[]).find(x => st.colonists.some(c => c.job.kind === 'tile' && c.job.good === x)) ?? (Object.keys(MADE_FROM) as GoodId[]).find(x => st.stock[x] >= C.onboarding.refiningUnlockCrop)
      if (!g) return null
      const line = MADE_FROM[g]!
      // (by the name it has as it stands, which is what the card that built it called it)
      const shop = C.buildings.lines[line].names[Math.max(0, st.buildings[line] - 1)].toLowerCase()
      if (st.buildings[line] > 0) return `somebody is wanted in the ${shop} at ${st.name}`
      const under = st.building?.id ?? st.buildQueue[0]
      if (under && under.line === line) return `the ${shop} at ${st.name} is going up`
      return under ? `${st.name} has another building to finish before a ${shop}` : `${st.name} wants a ${shop}, and timber to build it`
    },
    met: s => { const m = making(s); return m ? `${m.st.name} is making ${C.buildings.lines[m.line].output}, which pays far more than ${C.buildings.lines[m.line].input}.` : 'You are making something from what you grow.' },
    step(s) {
      // (at whichever of the player's settlements it can be done: the crop is as often at the second)
      let st = home(s)!, fix = refineFix(s, st)
      if (!fix) for (const x of mine(s)) { const f = refineFix(s, x); if (f) { st = x; fix = f; break } }
      if (!fix) return null
      const pays = (g: GoodId) => s.market.tables[0][g].price
      return {
        title: `${cap(fix.input)} becomes ${fix.output}`, label: fix.choice.label, settlement: st.id, opens: fix.build ? 'build' : 'settlement', choices: [fix.choice],
        body: `The Company pays ${pays(fix.input)} for ${fix.input} and ${pays(fix.output)} for ${fix.output}. ${fix.build ? `A workshop here would turn one into the other.` : `The workshop for it stands empty here${fix.who ? `, and ${fix.who} can best be spared for it` : ''}.`}`,
      }
    },
  },
  {
    id: 'second',
    goal: s => secondDiffers(s) ? 'Found a second settlement on different ground' : 'Found a second settlement',
    why: s => secondDiffers(s) ? 'Ground of another kind grows what this one cannot, and two places can send each other what they lack.' : 'No ground of another kind has been seen within a walk. A second place still works ground the first cannot reach, and the boat may yet find better.',
    how(s) {
      const st = home(s)
      const u = settler(s)
      if (!st) return null
      const who = u?.colonist?.name ? firstName(u.colonist) : 'somebody'
      if (u) return u.order?.kind === 'explore' ? `${who} is out looking for ground` : u.path.length > 0 || u.order?.kind === 'goto' ? `${who} is on the way` : 'there is nowhere left to walk to: the boat could carry them over'
      if (s.turn - st.founded < C.guide.secondAfter) return asleep(s) > 0 ? 'once a few more of you are down' : 'in a turn or two'
      if (st.colonists.length < C.founding.fromPeople) return `${st.name} can spare somebody once it has ${C.founding.fromPeople} people`
      return woodedSite(s, st) === undefined && !canLookFrom(s, st.tile) && !bestSites(s, st, 1, { walk: true, seen: true }).length ? 'nowhere near by to walk to: the boat could carry somebody over' : null
    },
    done: s => mine(s).length > 1,
    open: s => { const st = home(s); return !!st && s.turn - st.founded >= C.guide.secondAfter && (st.conditions['built'] !== undefined || s.turn - st.founded >= C.guide.secondBy) && (settler(s) !== undefined || st.colonists.length >= C.founding.fromPeople) },
    soon: s => { const st = home(s); return !!st && s.turn - st.founded < C.guide.secondAfter },
    met: s => `${mine(s)[1]?.name ?? 'A second settlement'} is founded: your second settlement.`,
    step: s => foundStep(s, home(s)!),
  },
  {
    id: 'made',
    goal: () => 'Send a cargo of something made',
    why: () => 'See what the Company pays for it beside what it paid for the crop. Its price falls too, the more of it is sent.',
    progress(s) { const m = madeCargo(s); return m && m.st.stock[m.good] < C.ship.cargo ? `${m.good} ${Math.floor(m.st.stock[m.good])} of ${C.ship.cargo}` : null },
    how(s) {
      const m = madeCargo(s)
      if (!m || m.st.stock[m.good] >= C.ship.cargo) return m && !canConsign(s, m.st).ok ? `${m.st.name} is inland: its orders can ship what it makes to the coast` : null
      const line = MADE_FROM_OUT[m.good]!
      const raw = C.buildings.lines[line].input!
      const made = m.st.lastProduced[m.good] ?? 0
      return made > 0 ? `${m.st.name} makes ${made} a turn` : `the workshop wants ${raw} to work`
    },
    done: s => !!s.charters[0].unlocked.soldMade,
    open: s => madeCargo(s) !== null,
    met: () => 'A cargo of your own making is on its way to the Company.',
    step(s) {
      const m = madeCargo(s)
      if (!m || m.st.stock[m.good] < C.ship.cargo || !canConsign(s, m.st).ok) return null
      const raw = C.buildings.lines[MADE_FROM_OUT[m.good]!].input!
      const n = Math.min(Math.floor(m.st.stock[m.good]), C.market.lotSize)
      return {
        title: `A cargo of ${m.good}`, label: `Send ${n} ${m.good}`, settlement: m.st.id, opens: 'market',
        body: `${m.st.name} holds ${n} ${m.good}. The Company pays ${s.market.tables[0][m.good].price} for it, and ${s.market.tables[0][raw].price} for the ${raw} it is made from.`,
        choices: [{ label: `Send ${n} ${m.good}`, action: { t: 'consign', settlement: m.st.id, good: m.good, amount: n } }],
      }
    },
  },
  {
    id: 'met',
    goal: () => 'Find out who else is on this coast',
    why: () => 'Other charters came down when you did, and people were here before any of you. Whoever goes exploring finds them.',
    done: s => s.charters.some(c => !c.player && hasMet(s, charterParty(c.id))) || s.predecessors.some(p => hasMet(s, crewParty(p.id))),
    open: s => C.flags.diplomacy && !!home(s),
    how: s => { const b = boat(s); return b && (b.order !== null || b.path.length > 0) ? 'the boat is out looking' : 'whoever goes exploring finds them' },
    met: () => 'You have met a neighbour. Who you know, under the menu, keeps what each of them thinks of you.',
    step(s) {
      const b = boat(s)
      if (!b || b.order !== null || b.path.length > 0 || !sweepWay(s, b)) return null
      return { title: 'Your boat is waiting', label: 'Send the boat exploring', unit: b.id, tile: b.tile,
        body: 'Sent exploring, it follows the coast by itself. Somebody is out there.',
        choices: [{ label: 'Send the boat exploring', action: { t: 'setUnitOrder', unit: b.id, order: { kind: 'explore' } } }] }
    },
  },
  {
    id: 'agreement',
    goal: s => { const p = neighbour(s); return `Strike a deal with ${p ? p.name : 'a neighbour'}` },
    why: () => 'You are not alone on this coast. What is agreed is remembered, and a neighbour kept faith with is worth more than one fought.',
    done: s => { const d = diplomacyOf(s); return d.agreements.length > 0 || d.kept + d.broken > 0 || !!s.charters[0].unlocked.dealt },
    open: s => C.flags.diplomacy && C.flags.diplomacyTable && neighbour(s) !== null,
    how: () => 'their sheet, under Who you know, is where a deal is put to them',
    met: () => 'You have a deal with a neighbour. What you offer more of than they would have asked, they remember.',
    step(s) {
      const p = neighbour(s)
      return p ? { title: `${p.speaker} can be dealt with`, label: `Talk to ${p.speaker}`, party: p.id, opens: 'party', choices: [],
        body: `${p.name} are met. Their sheet says what they want and what they think of you, and the table is where a deal is put to them.` } : null
    },
  },
  {
    // the price of one thing falls the more of it is sent, and the ladder had nothing about it: a tester sold
    // the crop their second settlement was founded for raw, past the still it was given (decision 352)
    id: 'two',
    goal: () => 'Make a second thing to sell',
    why: () => 'The price of one thing falls the more of it is sent, and mends while another goes instead.',
    done: s => madeKinds(s).length > 1,
    open: s => madeKinds(s).length === 1 && (secondMade(s) !== null || mine(s).some(st => { const b = st.building?.id ?? st.buildQueue[0]; return !!b && b.tier === 1 && Object.values(MADE_FROM).includes(b.line) })),
    progress(s) { const st = mine(s).find(x => x.building && Object.values(MADE_FROM).includes(x.building.id.line)); return st ? frameProgress(s, st) : null },
    how(s) { const st = mine(s).find(x => x.building && Object.values(MADE_FROM).includes(x.building.id.line)); return st ? `the ${C.buildings.lines[st.building!.id.line].names[0].toLowerCase()} at ${st.name} is going up` : null },
    met: s => `You make ${madeKinds(s).join(' and ')} now. While one is sent, the price of the other mends.`,
    step: s => mine(s).some(x => x.building && Object.values(MADE_FROM).includes(x.building.id.line) && x.building.id.tier === 1) ? null : secondMade(s),
  },
  {
    id: 'grow',
    goal: s => `Grow ${home(s)?.name ?? 'the settlement'} to ${C.guide.growTo} people`,
    why: () => `A bigger place does more at once, and at ${C.buildings.popGate[2]} people it can put up better buildings.`,
    progress: s => `${Math.max(0, ...mine(s).map(st => st.colonists.length))} of ${C.guide.growTo}`,
    how(s) {
      if (asleep(s)) return 'wake those still asleep in the ship while it is here'
      const st = home(s)
      return `by passage (${goldPassageCost(s)} gold), Word (${passageCost(s)})${st ? ` or food banked (${C.labour.granaryThreshold})` : ''}`
    },
    done: s => mine(s).some(st => st.colonists.length >= C.guide.growTo),
    open: s => !!home(s),
    met: s => `${mine(s).find(st => st.colonists.length >= C.guide.growTo)?.name ?? 'A settlement'} has ${C.guide.growTo} people.`,
    step: fareStep,
  },
  {
    // what the gold is for: a purse of six hundred with nothing asking for it (decision 357)
    id: 'better',
    goal: s => `Put up a better building at ${home(s)?.name ?? 'the settlement'}`,
    why: () => 'A works makes twice what a shop does with the same hands. It takes tooling as well as frame, which is what the Company\'s gold buys.',
    progress(s) { const st = home(s); const b = st?.building ?? null; return st && b && b.id.tier > 1 ? frameProgress(s, st) : null },
    how(s) {
      const st = home(s)
      if (!st) return null
      const b = st.building?.id ?? st.buildQueue[0]
      if (!b) return null
      return b.tier > 1 ? `the ${C.buildings.lines[b.line].names[b.tier - 1].toLowerCase()} is going up` : `${st.name} has another building to finish first`
    },
    done: s => mine(s).some(st => Object.values(st.buildings).some(t => t > 1)),
    open: s => { const st = home(s); return !!st && (!!st.building && st.building.id.tier > 1 || betterChoices(s, st).length > 0) },
    met: s => { const st = mine(s).find(x => Object.values(x.buildings).some(t => t > 1)); return `${st?.name ?? 'A settlement'} has its first better building, and makes twice as much in it.` },
    step(s) {
      const st = home(s)!
      if (st.building || st.buildQueue.length) return null
      const options = betterChoices(s, st)
      return options.length ? {
        title: `${st.name} could build something better`, label: 'Choose a better building', settlement: st.id, opens: 'build', choose: true,
        body: 'The next of each kind makes twice as much with the same people in it. It is a longer job than the first ones, and takes tooling, which the Company sells.',
        choices: options.map(o => ({ label: `${o.name} · ${o.turns} turn${o.turns === 1 ? '' : 's'}`, hint: o.brings, action: o.action })),
      } : null
    },
  },
  {
    id: 'tooling',
    goal: () => 'Make your own tooling',
    why: () => 'The better buildings need tooling, and the Company charges what it likes for it. Ore becomes metal in a smelter, and metal becomes tooling in a toolworks.',
    progress: s => mine(s).some(st => st.buildings.toolworks > 0) ? 'the toolworks stands' : mine(s).some(st => st.buildings.smelter > 0) ? 'the smelter stands' : 'ore is in sight',
    how: s => mine(s).some(st => st.buildings.toolworks > 0) ? 'it wants metal, and somebody in the toolworks' : mine(s).some(st => st.buildings.smelter > 0) ? 'build a toolworks beside the smelter' : 'work the ore, and build a smelter',
    done: s => mine(s).some(st => (st.lastProduced.tooling ?? 0) > 0),
    // only where one of the player's own settlements has ore in reach, or some to work: seen anywhere on the
    // map was enough, and it stood in the line for ten turns with nothing to be done about it (337)
    open: s => mine(s).some(st => oreInReach(s, st)),
    met: () => 'You make your own tooling now.',
    step(s) {
      for (const st of mine(s)) {
        const fix = toolingFix(s, st)
        if (fix) return { title: fix.title, label: fix.choice.label, settlement: st.id, opens: fix.build ? 'build' : 'settlement', body: fix.body, choices: [fix.choice] }
      }
      return null
    },
  },
  {
    id: 'demand',
    goal: () => "Answer the Company's demand",
    why: () => 'The Company raises its charge on what you send, a little at a time. Accepting costs gold for good, and refusing costs a good and is remembered.',
    done: s => !!s.charters[0].unlocked.demands && s.company.demand === null,
    open: s => s.company.demand !== null,
    how: () => 'its card says what each answer costs',
    met: () => "You have answered the Company's first demand.",
    step: () => null,
  },
  // From here on are the goals of the second year, short ones, for the turns when nothing above can be
  // gone on with: somebody who had done all that was asked read "You owe the Company for your passage"
  // at the top, and nothing to do about it, for five turns (decision 336). The first name behind the cause
  // comes after them, since it is a goal for a year and not for turns
  {
    id: 'places',
    goal: () => 'Find out what happened here',
    why: () => 'People lived here before any of you, and left things. What they left tells their half of it, and the Crew tell the other.',
    progress: s => `${Math.min(C.guide.findPlaces, findsTold(s).length)} of ${C.guide.findPlaces} old places`,
    how: s => { const b = boat(s); return s.units.some(u => u.owner === 0 && u.order?.kind === 'explore') ? (b?.order?.kind === 'explore' ? 'the boat is out looking' : 'somebody is out looking') : 'whoever goes exploring finds them' },
    done: s => findsTold(s).length >= C.guide.findPlaces,
    open: s => C.flags.finds && !!home(s) && findsOf(s).some(f => !f.done),
    met: () => `${C.guide.findPlaces} old places have told what they had to. The rest of it is with the Crew, and in the places still to find.`,
    step(s) {
      const b = boat(s)
      return b && !b.order && !b.path.length && sweepWay(s, b) ? { title: 'Your boat is waiting', label: 'Send the boat exploring', unit: b.id, tile: b.tile,
        body: 'There is water near home nobody has seen, and what the first ship left is on shores as often as not. Sent exploring, it looks by itself.',
        choices: [{ label: 'Send the boat exploring', action: { t: 'setUnitOrder', unit: b.id, order: { kind: 'explore' } } }] } : null
    },
  },
  {
    id: 'third',
    goal: () => 'Found a third settlement',
    why: () => 'Each place works ground the others cannot reach, and more places, not one great one, is how a charter grows.',
    how(s) {
      const u = settler(s)
      if (!u) return null
      const who = u.colonist?.name ? firstName(u.colonist) : 'somebody'
      return u.order?.kind === 'explore' ? `${who} is out looking for ground` : `${who} is on the way`
    },
    done: s => mine(s).length > 2,
    // (somebody walking to where nothing can be founded, to learn from the Crew say, is about something else)
    begun(s) {
      const u = settler(s)
      if (!u) return false
      if (u.order?.kind === 'explore') return u.order.until === 'site'
      const at = u.order?.kind === 'goto' ? u.order.tile : u.tile
      return mine(s).some(st => st.tile === at) || (foundingProblem(s, at) === null && !s.predecessors.some(p => p.territory.includes(at)))
    },
    open: s => mine(s).length === 2 && (settler(s) !== undefined || sender(s) !== null),
    met: s => `${mine(s)[2]?.name ?? 'A third settlement'} is founded: three places now.`,
    step(s) { const st = settler(s) ? home(s)! : sender(s); return st ? foundStep(s, st) : null },
  },
  {
    id: 'dozen',
    goal: () => `Be ${C.guide.causePeople} strong`,
    why: () => `At ${C.guide.causePeople} people, across all your settlements, somebody of standing will think of putting their name to a break with the Company.`,
    progress: s => `${everyone(s)} of ${C.guide.causePeople} people`,
    how(s) {
      const st = home(s)
      return `by passage (${goldPassageCost(s)} gold), Word (${passageCost(s)})${st ? ` or food banked (${C.labour.granaryThreshold})` : ''}`
    },
    done: s => everyone(s) >= C.guide.causePeople,
    open: s => !!home(s),
    met: () => `There are ${C.guide.causePeople} of you now. People have begun to talk about the Company, and what it is owed.`,
    step: fareStep,
  },
  {
    // what only the Crew can teach: the quickest way to twice the crop, and a reason to go and see them
    id: 'learn',
    goal: s => { const p = teaches(s); return p ? `Learn ${p.teaches} from the Crew at ${p.name}` : 'Learn a crop from the Crew' },
    why: () => 'The first ship\'s people know what grows here and how. They will make a master of one colonist who comes to them, and a master grows twice as much.',
    how: () => 'somebody not in debt has to stand beside them',
    done: s => mine(s).some(st => st.colonists.some(taughtByCrew)) || s.units.some(u => u.owner === 0 && u.colonist !== null && taughtByCrew(u.colonist)),
    open: s => !!home(s) && teaches(s) !== null && mine(s).some(st => st.colonists.some(c => c.standing === 'contracted' || c.standing === 'free')),
    met: s => {
      const c = [...mine(s).flatMap(st => st.colonists), ...s.units.flatMap(u => u.owner === 0 && u.colonist ? [u.colonist] : [])].find(taughtByCrew)
      return `${c?.name ? firstName(c) : 'One of yours'} has learned from the Crew, and grows twice as much ${c?.speciality ?? ''} now.`.replace('  ', ' ')
    },
    step: () => null,
  },
  {
    // (it read "Get a first name behind the cause", which a tester took for filing, and the page behind it for
    // the best story in the game: so it says what it is, decision 357)
    id: 'signatory',
    goal: () => 'Win a first name for a break with the Company',
    why: () => 'One day you mean to tear up the charter. People of standing put their names to that one at a time, as grievance against the Company gathers in your meeting houses, and each brings something with them.',
    progress: s => `grievance ${Math.floor(s.charters[0].grievance)} of ${signatoryCost(s.charters[0].signatories.length)}`,
    how(s) {
      const gathers = mine(s).reduce((n, st) => n + grievanceGathered(s, st), 0)
      if (gathers <= 0) return 'somebody in a meeting house gathers it'
      const short = signatoryCost(s.charters[0].signatories.length) - s.charters[0].grievance
      return `${Math.round(gathers)} more a turn, so about ${Math.max(1, Math.ceil(short / gathers))} turns: a second hand in the meeting house, or a press, brings it sooner`
    },
    done: s => s.charters[0].signatories.length > 0,
    // (not in the first year, when the ship's sleepers make six people of the first five: the cause is
    // a goal once the charter is a dozen strong, or as soon as somebody is gathering grievance)
    open: s => C.flags.grievance && (everyone(s) >= C.guide.causePeople || mine(s).some(st => buildingWorkers(st, 'meeting') > 0)),
    met: () => 'The first name is signed against the Company. What each one brings is on the menu, under Signatories.',
    // (and what grievance is for is said here, where it is asked for: it read as something bad to have)
    step(s) {
      if (mine(s).some(st => buildingWorkers(st, 'meeting') > 0)) return null
      for (const st of mine(s)) {
        const fix = meetingFix(s, st)
        if (fix) return { title: 'Nobody speaks against the Company yet', label: fix.choice.label, settlement: st.id, opens: 'settlement',
          body: `Grievance is what your people hold against the Company. It gathers while somebody works in a meeting house, and at ${signatoryCost(s.charters[0].signatories.length)} the first name goes behind a break with it. ${fix.body}`, choices: [fix.choice] }
      }
      return null
    },
  },
  {
    // and what it is all for, once somebody has signed: the last of the ladder, for as long as it takes
    id: 'resolve',
    goal: () => 'Bring your people round to the break',
    why: () => `When ${Math.round(C.grievance.declarationGate * 100)} in a hundred of your people are resolved on it, the charter can be torn up. Resolve is grievance gathered where they live, and every settlement gathers its own.`,
    progress: s => `${Math.floor(nationalResolve(s) * 100)} of ${Math.round(C.grievance.declarationGate * 100)} per cent`,
    how: s => mine(s).some(st => buildingWorkers(st, 'meeting') === 0) ? 'every settlement with somebody in its meeting house gathers more' : 'it gathers each turn in your meeting houses',
    done: s => nationalResolve(s) >= C.grievance.declarationGate,
    open: s => C.flags.grievance && s.charters[0].signatories.length > 0,
    met: () => 'Enough of your people are resolved on it. The charter can be torn up when you are ready for what follows.',
    step: () => null,
  },
]

/** The biggest of the player's settlements that can spare somebody to found, once the last one founded has
 *  had a few turns to itself; null where none can. */
function sender(s: GameState): Settlement | null {
  if (mine(s).some(x => s.turn - x.founded < C.queue.reviewOrdersAfter)) return null
  return mine(s).filter(st => settlerFrom(s, st) >= 0 && (woodedSite(s, st) !== undefined || canLookFrom(s, st.tile))).sort((a, b) => b.colonists.length - a.colonists.length)[0] ?? null
}

/** The nearest charter the player has met, for the rung that asks for an agreement. */
function neighbour(s: GameState): { id: PartyId; name: string; speaker: string } | null {
  for (const ch of s.charters) {
    if (ch.player || ch.fell || ch.relation === 'war') continue
    const id = charterParty(ch.id)
    if (!hasMet(s, id)) continue
    const info = partyInfo(s, id)
    if (info) return { id, name: info.name, speaker: info.speaker }
  }
  return null
}

/** Every goal in the order it was added, by which a save remembers the one the player was on. New ones go
 *  at the end of this list, wherever they stand in the ladder. */
const MARKS: readonly GoalId[] = ['ashore', 'fed', 'building', 'coast', 'newcomer', 'cargo', 'look', 'shop', 'second', 'made', 'met', 'agreement', 'grow', 'tooling', 'demand', 'signatory', 'places', 'dozen', 'learn', 'better', 'two', 'third', 'resolve']

/** Every rung in order, for a sheet that lists them. */
export const GOALS: readonly GoalId[] = RUNGS.map(r => r.id)

function reached(s: GameState, id: GoalId): boolean {
  return s.goals?.[id] !== undefined
}

/** Whether the ladder speaks at all: the flag, and a game that has not come to its declaration, when
 *  the goal is the war's own. */
function ladderOn(s: GameState): boolean {
  return C.flags.guide && !s.declaration
}

/** Whether a rung is still to be met and the state leaves it open: its card will speak, or does. */
function pending(s: GameState, id: GoalId): boolean {
  const rung = RUNGS.find(r => r.id === id)!
  return !reached(s, id) && !rung.done(s) && rung.open(s)
}

/** The goal the player is on (see the head of this file): the rung, what there is to do about it now,
 *  and whether it is only under way. Null when every rung is met or passed over, and then the goal
 *  is the charter's own. */
function current(s: GameState): { rung: Rung; step: StepSpec | null } | null {
  if (!ladderOn(s)) return null
  // a goal past the opening that has been asked and let stand for long enough gives way to the next there
  // is something to do about, and comes back when there is no other: one stood at the top for twenty
  // seven turns, past everything else there was to try (decision 357)
  const tired = (r: Rung, i: number) => i >= C.guide.openingRungs && (s.opportunitiesShown[`goal:${r.id}`] ?? 0) >= C.guide.aimPatience
  return climb(s, tired) ?? climb(s)
}

/** The first rung open and unmet with something to do about it, else the first that is only under way,
 *  passing over any that `skip` says to. */
function climb(s: GameState, skip?: (r: Rung, i: number) => boolean): { rung: Rung; step: StepSpec | null } | null {
  let waiting: Rung | null = null
  // whether the one waiting is one of the opening's
  let early = false
  for (let i = 0; i < RUNGS.length; i++) {
    const rung = RUNGS[i]
    // what the player has set going themselves is the goal until it is done: somebody sent out to found stood
    // eleven turns on the ground they had been sent to, with the line at the top asking for other things
    if (i === C.guide.openingRungs && !early) {
      const on = RUNGS.slice(i).find(r => r.begun?.(s) && !reached(s, r.id) && !r.done(s) && r.open(s))
      if (on) return { rung: on, step: on.step(s) }
    }
    if (skip?.(rung, i)) continue
    // a goal past the opening is not reached for while one of the opening's is still under way. (One past
    // it that is only under way holds nothing back: "the boat is out looking" stood at the top for
    // eighteen turns over a third settlement there was the ground and the gold for, decision 357)
    if (early && i >= C.guide.openingRungs) break
    if (reached(s, rung.id) || rung.done(s)) continue
    // one of the opening's that is only waiting its turn is the goal where nothing else is under way,
    // and nothing past the opening is reached for before it
    // (but for looking in on the settlement, which as a goal for "in a turn or two" was only odd)
    if (!rung.open(s)) { if (i < C.guide.openingRungs && rung.id !== 'look' && rung.soon?.(s)) { waiting = waiting ?? rung; early = true }; continue }
    const step = rung.step(s)
    if (step) return { rung, step }
    waiting = waiting ?? rung
    if (i < C.guide.openingRungs) early = true
  }
  return waiting ? { rung: waiting, step: null } : null
}

/** The goal line: the words, why, and how far along. The charter's own when the ladder is done. */
export interface Goal {
  id: GoalId | 'charter'; words: string; why: string; progress: string | null; waiting: boolean
  /** What brings it about, or what would move it, where there is nothing to tap for it now. */
  how: string | null
  /** The ship's leaving, in its last few turns: said with the goal, whatever the goal is. */
  ship: string | null
}

export function goalOf(s: GameState): Goal {
  const c = current(s)
  const left = turnsLeft(s)
  // (said while anybody is still asleep in it: with everyone down it is news and not a warning, and
  // stood in warning orange over somebody who had just won the race)
  const ship = overhead(s) && left <= C.ship.warns && asleep(s) > 0 ? `The ship leaves in ${left} turn${left === 1 ? '' : 's'}` : null
  if (!c) return { id: 'charter', words: s.intent, why: 'The charter that paid your way is a debt. Grievance gathered against the Company, and the names behind it, are how it ends.', progress: null, waiting: false, how: null, ship }
  return { id: c.rung.id, words: c.rung.goal(s), why: c.rung.why(s), progress: c.rung.progress?.(s) ?? null, waiting: c.step === null, how: c.rung.how?.(s) ?? null, ship }
}

/** Every rung as a sheet would list it: met, the one the player is on, open and waiting its turn, or
 *  not yet possible. */
export function ladder(s: GameState): { id: GoalId; words: string; state: 'met' | 'now' | 'open' | 'later'; progress: string | null }[] {
  const now = current(s)?.rung.id
  return RUNGS.map(r => {
    const met = reached(s, r.id) || r.done(s)
    const open = !met && r.open(s)
    return { id: r.id, words: r.goal(s), state: met ? 'met' as const : r.id === now ? 'now' as const : open ? 'open' as const : 'later' as const, progress: open ? r.progress?.(s) ?? null : null }
  })
}

/** Whether the opening is still being led by the orange button (DECISIONS.md 291): until the player
 *  has met every goal of the opening that the ground leaves open, the first eight, which end with
 *  a second settlement. After that the bar is as it was, End turn orange and the top card beside
 *  it, and the goals go on in the line at the top. */
export function led(s: GameState): boolean {
  if (!ladderOn(s)) return false
  // and while anybody is still asleep in the ship: who to wake is the orange button's to offer until
  // the last of them is down or gone, or somebody who presses only that would leave them aboard (decision 321)
  if (asleep(s) > 0) return true
  return RUNGS.slice(0, C.guide.openingRungs).some(r => !reached(s, r.id) && !r.done(s) && (r.open(s) || !!r.soon?.(s)))
}

/** The card of the goal the player is on, where there is something to do about it: its step is its
 *  first choice. Before the first settlement it is the lander's own card, and stops turns running on
 *  as that did (DECISIONS.md 202). */
function goalCard(s: GameState): QueueItem[] {
  const c = current(s)
  if (!c || !c.step) return []
  const st = c.step
  const atSea = c.rung.id === 'ashore'
  const opening = RUNGS.indexOf(c.rung) < C.guide.openingRungs
  const lander = atSea ? s.units.find(u => u.owner === 0 && u.kind === 'lander') : undefined
  return [{
    // a goal of the opening stays in the queue until it is met; a later one is an opportunity like
    // any other, said twice and then left to the line at the top (turn queue brief section 8)
    key: `goal:${c.rung.id}`, group: atSea && lander && !lander.path.length ? 'lander' : opening ? 'goal' : 'aim', type: atSea ? 2 : 5,
    title: st.title, body: st.body, explain: c.rung.why(s),
    settlement: st.settlement, unit: st.unit, tile: st.tile, party: st.party, opens: st.opens,
    // above anything idle or merely possible, below anything lost or stuck (C.queue.typeWeight)
    // (and one past the opening above them too, so that what the line at the top asks for is what the
    // list begins with, 357)
    magnitude: atSea ? 1 : opening ? C.guide.cardRank : C.guide.aimRank, since: s.turn, choices: st.choices,
    step: { label: st.label, show: st.show, choose: st.choose },
  }]
}

/** The ladder as a system: nothing to resolve, one card at most. */
export const guideSystem: System = {
  id: 'guide',
  enabled: c => c.flags.guide,
  resolve: () => {},
  queueItems: s => goalCard(s),
}

/** One new thing at a time (docs/builds/first-forty-turns.md section 5): whether a card is held back
 *  for now. The cards a rung's own card replaces are held while that rung is unmet, and a card of a
 *  kind that belongs to a later rung waits for it. Never anything lost or stuck. */
export function holdsBack(s: GameState, it: QueueItem): boolean {
  if (!ladderOn(s) || it.key.startsWith('goal:')) return false
  const own = mine(s)
  // at sea the goal's card is the lander's
  if (!own.length) return it.key.startsWith('unitIdle:') && s.units.some(u => u.owner === 0 && u.kind === 'lander' && `unitIdle:${u.id}` === it.key)
  const st = own[0]
  // the first building is the goal's to ask
  if (it.key === `buildEmpty:${st.id}` && isFirstChoice(s, st)) return true
  // the boat waits its turn, and then the goal's card speaks for it: only while that goal is still
  // to come, so a boat with nothing to explore is never left without its own card
  const b = boat(s)
  if (b && it.key === `unitIdle:${b.id}` && pending(s, 'coast')) return true
  // the first cargo is the goal's, and never timber or food
  if (it.group === 'firstConsignment') return true
  // and the first workshop, which the goal of making something asks for
  if (it.group === 'shopEmpty' && pending(s, 'shop')) return true
  // a second settlement is the goal's until there is one: the card that offers it, and the one for
  // whoever is walking there
  if (own.length === 1 && it.group === 'canFound') return true
  if (it.group === 'unitIdle' && it.unit !== undefined && pending(s, 'second') && settler(s)?.id === it.unit) return true
  // somebody brought out for gold, while that is what the line at the top asks for
  if (it.group === 'passage') { const c = current(s); if (c?.step && (c.rung.id === 'grow' || c.rung.id === 'dozen')) return true }
  // and a third while the line at the top asks for one
  if (own.length === 2 && (it.group === 'canFound' || (it.group === 'unitIdle' && settler(s)?.id === it.unit)) && current(s)?.rung.id === 'third') return true
  return false
}

// ---- the next step -------------------------------------------------------------------------------

/** What the orange button does. It never moves a unit: `show` rings where to hold. */
export type StepDoes =
  | { kind: 'act'; action: unknown; said: string }
  | { kind: 'choose'; key: string }
  | { kind: 'show'; unit: number; tile: number; say: string }
  | { kind: 'meet'; party: PartyId }
  | { kind: 'card'; key: string }

export interface NextStep {
  /** The line at the top. */
  goal: Goal
  /** Whether the opening is being led: the orange button is the step while there is one. */
  led: boolean
  /** The card the bar leads with: the one the button acts on, else the top of the queue. */
  card: QueueItem | null
  /** The orange button, or null when nothing needs the player and End turn is the orange one. */
  button: { label: string; does: StepDoes } | null
}

/** The single most useful thing for the player to do now, from the state and its queue: the goal
 *  line, the card the bar leads with and the orange button, which therefore cannot disagree. The
 *  queue is already in the right order: what is being lost, a deadline, what is stuck, then the
 *  goal's own card, then what is idle or merely possible. The step is the first of those that offers
 *  something to do. */
export function nextStep(s: GameState, q: DerivedQueue): NextStep {
  const goal = goalOf(s)
  const top = q.shown[0]?.items[0] ?? null
  const isLed = led(s)
  if (!isLed) {
    // past the opening the orange button is still the goal's own step while its card leads the queue, for
    // the first few turns it is asked; then it is End turn, and the goal is in the line and its card in
    // the queue. It went straight from a button for everything to a button for nothing: "that's the helper
    // letting go of my hand", with the goal's card third in a list behind two chores (decision 357)
    // (a thing the player has set going keeps it for as long as it takes, over whatever is stuck or idle and over
    // goods going cheap: it is behind nothing but people or a place in danger, and the Company)
    const rung = current(s)?.rung
    const danger = top !== null && top.type <= 2 && top.group !== 'spoilage' && top.group !== 'dumping'
    const begun = rung?.begun?.(s) && !danger ? [...q.shown, ...q.folded].flatMap(g => g.items).find(it => it.key === `goal:${rung.id}`) ?? null : null
    if (begun) return { goal, led: false, card: begun, button: stepOf(begun) }
    const aim = q.shown[0]?.group === 'aim' ? top : null
    return { goal, led: false, card: top, button: aim && (s.opportunitiesShown[aim.key] ?? 0) < C.guide.aimAsks ? stepOf(aim) : null }
  }
  for (const g of q.shown) {
    const it = g.items[0]
    if (!it) continue
    // a goal past the opening is never the orange button's: it is read in the line at the top and
    // taken from its card, as it is once the opening is over
    if (g.group === 'aim') continue
    // nor is a card that is only to be read: the ship's leaving is in the line at the top and on the
    // bar, and "Understood" on the orange button said nothing about what was
    if (g.group === 'shipLeaving') continue
    // several of a kind are taken from their list, one at a time or all at once
    if (g.items.length > 1 && g.group !== 'firstMeeting' && g.group !== 'find') {
      if (g.items.some(x => x.choices.length > 0)) return { goal, led: true, card: it, button: { label: 'See what can be done', does: { kind: 'card', key: it.key } } }
      continue
    }
    const button = stepOf(it)
    if (button) return { goal, led: true, card: it, button }
  }
  return { goal, led: true, card: top, button: null }
}

/** What taking one card's step is: its words, and what it does. Null where the card has nothing to
 *  take. The orange button is this for the card it leads with, and a card opened from the queue is
 *  taken by the same thing, in the opening and after it: a button on a card used to take whatever the
 *  orange button would, which once the opening is over is the end of the turn (decision 349). */
export function stepOf(it: QueueItem): NextStep['button'] {
  if (it.group === 'firstMeeting' && it.party !== undefined) return { label: `Meet ${it.title.replace(/ wants a word$/, '')}`, does: { kind: 'meet', party: it.party } }
  // an old place is looked at on its own sheet, never answered from the bar (src/sim/finds.ts)
  if (it.group === 'find') return { label: it.step?.label ?? it.title, does: { kind: 'card', key: it.key } }
  if (it.step?.show) return { label: it.step.label, does: { kind: 'show', ...it.step.show } }
  if (it.step?.choose) return { label: it.step.label, does: { kind: 'choose', key: it.key } }
  const first = it.choices[0]
  // a card of the goal's that opens something, with nothing to tap on it
  if (!first) return it.step ? { label: it.step.label, does: { kind: 'card', key: it.key } } : null
  // the goal's own step is said in its own words and done in one tap
  if (it.step) return { label: it.step.label, does: { kind: 'act', action: first.action, said: first.label } }
  // a demand, word from a charter and the like are answered on their own sheets, never from the bar
  const answered = it.type === 2 || it.key.startsWith('word:') || it.group === 'fall' || it.group === 'surrender'
  if (answered || first.label.length > C.guide.buttonChars) return { label: answered ? 'Answer' : 'See what can be done', does: { kind: 'card', key: it.key } }
  return { label: first.label, does: { kind: 'act', action: first.action, said: first.label } }
}

/** The goals met since they were last looked at, written down once each with their line in the
 *  dispatch. Called by `applyAction` after every action. A game with no record yet (a new one, or
 *  one saved before the ladder) is given one silently, so nothing already done is announced. */
export function noteGoals(s: GameState, ctx: TurnContext | null, turnEnded = false) {
  if (!C.flags.guide) return
  const first = s.goals === undefined
  const goals = s.goals ?? (s.goals = {})
  // a goal that is set aside says so (decision 314): once a turn, the goal the line was on is looked at
  // again, and where it has given way unmet to an earlier one, or cannot be gone on with, one line
  // says which and what comes first. Until 24 December 2026 "Grow The Landing to 8 people" vanished
  // at four of eight and nothing said why
  if (turnEnded || first) {
    const now = current(s)
    const at = now ? RUNGS.indexOf(now.rung) : -1
    // (kept as the rung's place in `MARKS`, whose order never changes, so that a save made before a goal was
    // added or moved still says the one it was on)
    const was = RUNGS.findIndex(r => r.id === MARKS[(goals['on'] ?? 0) - 1])
    const old = was >= 0 && was !== at ? RUNGS[was] : undefined
    if (old && !first && ctx && goals[old.id] === undefined && !old.done(s) && (!old.open(s) || (at >= 0 && at < was && was >= C.guide.openingRungs))) {
      ctx.log({ kind: 'note', text: `Set aside for now: ${old.goal(s)}${old.progress?.(s) ? ` (${old.progress(s)})` : ''}. ${at >= 0 ? `First: ${RUNGS[at].goal(s)}.` : 'It comes back when it can be gone on with.'}`, why: 'One goal is asked of you at a time. One set aside comes back by itself when the one before it is met.' })
    }
    goals['on'] = now ? MARKS.indexOf(now.rung.id) + 1 : 0
  }
  for (const rung of RUNGS) {
    if (goals[rung.id] !== undefined || !rung.done(s)) continue
    goals[rung.id] = s.turn
    const text = rung.met(s)
    if (!first && ctx && text) ctx.log({ kind: 'goal', text, why: rung.why(s) })
  }
  // the hand over, said once (DECISIONS.md 291): the orange button has been the next step, and from
  // here it is End turn, so the player is told where what needs them is said now
  if (goals['opening'] === undefined && goals['ashore'] !== undefined && !led(s)) {
    goals['opening'] = s.turn
    // (not as an ending: "You have the run of the place now" read as the last page, and the one who read it
    // so would have closed the game there, 357)
    if (!first && ctx) ctx.log({ kind: 'goal', text: 'You have a footing here now. From here a turn with nothing in it ends by itself, and stops when something needs you. What you are after next is always in the line at the top.', why: 'While the first goals were being met the orange button was the next step. From now on it is that only when there is something new to aim for, and End turn the rest of the time.' })
  }
}

/** What pressing the orange button comes to, for a machine that plays by it and for the tests
 *  (scripts/first-forty.ts, tests/guide.test.ts): the step, taken through `apply`, which is
 *  `applyAction` on the same state. Where the button only shows where to hold, the hold it shows is
 *  made; where it puts choices up, the first is taken; a meeting is answered by its first answer.
 *  Returns the button's words, or null when the orange button is End turn. */
export function takeStep(s: GameState, q: DerivedQueue, apply: (a: unknown) => void): string | null {
  const step = nextStep(s, q)
  if (!step.button) return null
  const does = step.button.does
  const first = () => { const c = step.card?.choices[0]; if (c) apply(c.action) }
  switch (does.kind) {
    case 'act': apply(does.action); break
    case 'choose': case 'card': first(); break
    case 'meet': apply({ t: 'answerMeeting', choice: 0 }); break
    case 'show': apply({ t: 'moveUnit', unit: does.unit, path: [does.tile] }); break
  }
  return step.button.label
}
