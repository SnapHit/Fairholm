// The one next step and the ladder of goals (src/sim/guide.ts, docs/builds/first-forty-turns.md
// section 5, DECISIONS.md 289 to 298). The phase 1 gates of the build brief are pinned here over
// fewer worlds than scripts/first-forty.ts measures, so they cannot slip later; then the promises
// the step makes: the goal, the card and the button agree, nothing going wrong is ever held back,
// cards do not undo each other, a goal met is said once and stays met, and a game saved before the
// ladder loads and plays on.

import { describe, it, expect } from 'vitest'
import oldSave from './fixtures/save-schema2-main-d7ffd8f.json'
import { createGame, applyAction, type Action } from '../src/sim/actions'
import { deriveQueue } from '../src/sim/queue'
import { SYSTEMS } from '../src/sim/systems'
import { C } from '../src/sim/constants'
import { nextStep, takeStep, goalOf, ladder, holdsBack, led, GOALS } from '../src/sim/guide'
import { landing, siteReport, bestSites, homeShore } from '../src/sim/autopilot'
import { overhead } from '../src/sim/ship'
import { collectQueueItems } from '../src/sim/turn'
import { fromSave, toSave } from '../src/io/save'
import { diplomacyOf } from '../src/sim/ledger'
import { measure } from '../scripts/first-forty'
import type { GameState, QueueItem } from '../src/sim/state'
import { arrived } from './helpers'

const queue = (s: GameState) => deriveQueue(s, SYSTEMS)
const mine = (s: GameState) => s.settlements.filter(x => x.owner === 0)
const tried = (s: GameState, a: Action): boolean => { try { applyAction(s, a); return true } catch { return false } }
const at = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))]

/** Press the orange button until it is End turn, then end the turn: one turn of somebody who does
 *  nothing else. `each` is called before every press. */
function orangeTurn(s: GameState, each: (s: GameState) => void = () => {}) {
  for (let k = 0; k < 8; k++) {
    each(s)
    const before = JSON.stringify([s.settlements, s.units, s.charters[0].gold, diplomacyOf(s).meeting, s.goals, s.finds, s.diplomacy?.parties])
    if (takeStep(s, queue(s), a => { tried(s, a as Action) }) === null) break
    if (JSON.stringify([s.settlements, s.units, s.charters[0].gold, diplomacyOf(s).meeting, s.goals, s.finds, s.diplomacy?.parties]) === before) break
  }
  applyAction(s, { t: 'endTurn' })
}

describe('the gates of phase 1, over twenty worlds', () => {
  const WORLDS = 20, TURNS = 40
  const m = measure(WORLDS, TURNS, 'gate')

  it('every world is measured', () => {
    expect(m.rows.length).toBe(WORLDS)
    expect(m.orange.length).toBe(WORLDS)
  })

  it('the ring leads to ground with forest: bare ground in 3 worlds of 100 at the most', () => {
    expect(m.rows.filter(r => r.poor).length).toBeLessThanOrEqual(1)
  })

  it('nobody starts with half or more of the people on a cash crop', () => {
    expect(m.rows.filter(r => r.crops * 2 >= r.start).length).toBe(0)
  })

  it('no card sells a good another card bought within five turns', () => {
    expect(m.rows.filter(r => r.crossed).length).toBe(0)
  })

  // three and four until phase 2 (DECISIONS.md 321): the ship adds two things to the first turns by
  // design, who to wake and what to send up, so that turns 2 to 9 hold decisions. One new kind a turn
  // at the most is what is held now: the building, the boat, who to wake, the first cargo, and what
  // to build next, with a neighbour met or a workshop on top in some worlds. And one more since phase
  // 3 (decision 329): the old place the boat comes on in its first few turns
  it('seven kinds of card by turn five at the most, and eight at the ninetieth world, the old place one of them', () => {
    const kinds = m.rows.map(r => r.kindsBy5)
    expect(at(kinds, 0.5)).toBeLessThanOrEqual(7)
    expect(at(kinds, 0.9)).toBeLessThanOrEqual(8)
    expect(at(m.rows.map(r => r.kindsBy5 - (r.first.find < 5 ? 1 : 0)), 0.9)).toBeLessThanOrEqual(7)
  })

  it('goals are still arriving at turn forty', () => {
    // (in a world or two of twenty every goal the ground leaves open is met by turn forty, now that
    // people come in the first year: 95 of 100 over the hundred worlds)
    expect(m.rows.filter(r => r.goalsLeft).length).toBeGreaterThanOrEqual(WORLDS - 3)
    expect(at(m.rows.map(r => r.lastGoal), 0.5)).toBeGreaterThanOrEqual(20)
  })

  it('the first building is finished by turn twelve in the middle world', () => {
    expect(at(m.rows.map(r => r.first.building), 0.5)).toBeLessThanOrEqual(12)
  })

  it('only the orange button pressed: something is built in every world but one in twenty, and four in five found a second settlement', () => {
    expect(m.orange.filter(r => !r.built).length).toBeLessThanOrEqual(1)
    expect(m.orange.filter(r => r.second).length).toBeGreaterThanOrEqual(WORLDS * 0.8)
  })

  // the game marked bare ground one time in five and then asked whether to look for better, and saying
  // yes left them standing there (decision 335). They are sent to look first now, for eight turns
  it('the second settlement is led to ground with forest, or to bare ground only after looking', () => {
    expect(m.orange.filter(r => r.bare).length).toBeLessThanOrEqual(WORLDS / 10)
  })

  it('no press of the orange button leaves everything as it was', () => {
    expect(m.orange.reduce((n, r) => n + r.stuck, 0)).toBe(0)
  })
})

describe('the goal, the card and the button are one step', () => {
  it('over thirty turns of three worlds the button acts on the card the bar leads with, and the goal\'s card is the goal at the top', () => {
    for (const seed of ['one-step-a', 'one-step-b', 'one-step-c']) {
      const s = createGame(seed, { size: 'small', difficulty: 'generous' }, 7)
      for (let t = 0; t < 34; t++) orangeTurn(s, s => {
        const q = queue(s)
        const step = nextStep(s, q)
        const shown = q.shown.flatMap(g => g.items)
        if (step.card) expect(shown, `${seed}: the card the bar leads with is in the queue`).toContain(step.card)
        // the goal's own card names the goal at the top
        if (step.card?.key.startsWith('goal:')) expect(step.card.key, seed).toBe(`goal:${step.goal.id}`)
        // nothing lost, due or stuck stands below the goal's card
        const goalAt = q.shown.findIndex(g => g.group === 'goal')
        if (goalAt >= 0) for (const g of q.shown.slice(goalAt + 1)) expect(g.type, `${seed}: ${g.title} stands below the goal`).toBeGreaterThanOrEqual(4)
        const does = step.button?.does
        // one tap does the first thing the card offers, and nothing else
        if (does?.kind === 'act') expect(does.action, seed).toBe(step.card!.choices[0].action)
        // the button never moves a unit: where the step is a move it only shows where to hold
        if (does?.kind === 'act') expect((does.action as Action).t, seed).not.toBe('moveUnit')
        // after the opening it is End turn, but for the goal's own step while its card leads the queue, for
        // the first turns it is asked (decision 357)
        if (!step.led && step.button) {
          expect(step.card!.key, `${seed}: after the opening only the goal at the top is the orange button's`).toBe(`goal:${step.goal.id}`)
          expect(s.opportunitiesShown[step.card!.key] ?? 0, seed).toBeLessThan(C.guide.aimAsks)
        }
      })
    }
  })

  it('the opening is led until its goals are met, a second settlement the last of them, and then only the goal at the top has the button', () => {
    const s = createGame('handover', { size: 'small', difficulty: 'generous' }, 7)
    expect(led(s)).toBe(true)
    let handed = -1
    for (let t = 0; t < 60 && handed < 0; t++) { orangeTurn(s); if (!led(s)) handed = t }
    expect(handed).toBeGreaterThan(0)
    expect(mine(s).length).toBeGreaterThanOrEqual(2)
    const next = nextStep(s, queue(s))
    expect(next.led).toBe(false)
    if (next.button) expect(next.card!.key).toBe(`goal:${next.goal.id}`)
    // and there are goals still to come, which the line at the top takes up as each opens (the first
    // signatory waits for a dozen people now, so the line may be the charter's own for a while)
    expect(ladder(s).some(r => r.state !== 'met')).toBe(true)
  })

  it('the lander is led to a shore with forest, and the best of the shores beside it is the one flagged', () => {
    for (const seed of ['ring-a', 'ring-b', 'ring-c', 'ring-d']) {
      const s = createGame(seed, { size: 'small', difficulty: 'generous' }, 7)
      const L0 = landing(s)!
      const home = homeShore(s, L0.lander)
      expect(home, `${seed}: a good shore is within three moves`).not.toBeNull()
      expect(home!.turns).toBeLessThanOrEqual(C.lander.autopilot.reachTurns)
      for (let k = 0; k < 20 && !mine(s).length; k++) {
        const step = nextStep(s, queue(s))
        if (step.button?.label === 'Found here') {
          const L = landing(s)!
          expect(siteReport(s, L.best!).forest, `${seed}: the flagged shore has forest`).toBeGreaterThan(0)
        }
        if (takeStep(s, queue(s), a => { tried(s, a as Action) }) === null) applyAction(s, { t: 'endTurn' })
      }
      expect(mine(s).length, seed).toBe(1)
      expect(siteReport(s, mine(s)[0].tile).forest).toBeGreaterThan(0)
    }
  })
})

describe('one new thing at a time', () => {
  it('nothing lost, due or stuck is ever held back, on any turn of three worlds', () => {
    for (const seed of ['held-a', 'held-b', 'held-c']) {
      const s = createGame(seed, { size: 'small', difficulty: 'generous' }, 7)
      for (let t = 0; t < 40; t++) orangeTurn(s, s => {
        for (const it of collectQueueItems(s, SYSTEMS)) if (holdsBack(s, it)) expect(it.type, `${seed}: ${it.title} is held back`).toBeGreaterThanOrEqual(4)
      })
    }
  })

  it('the first card after founding is the settlement\'s own first building, with two or three to choose from, and the boat comes after', () => {
    const s = createGame('first-card', { size: 'small', difficulty: 'generous' }, 7)
    for (let k = 0; k < 20 && !mine(s).length; k++) if (takeStep(s, queue(s), a => { tried(s, a as Action) }) === null) applyAction(s, { t: 'endTurn' })
    const q = queue(s)
    const first = q.shown[0].items[0]
    expect(first.key).toBe('goal:building')
    expect(first.step).toMatchObject({ label: 'Choose a building', choose: true })
    expect(first.choices.length).toBeGreaterThanOrEqual(2)
    expect(first.choices.length).toBeLessThanOrEqual(C.guide.firstBuildings)
    for (const c of first.choices) { expect(c.hint, c.label).toBeTruthy(); expect(c.label).toMatch(/ · \d+ turns?$/) }
    // the boat is there, and says nothing until the building is chosen
    const boat = s.units.find(u => u.owner === 0 && u.kind === 'lighter')!
    const all = (s: GameState): QueueItem[] => { const q = queue(s); return [...q.shown, ...q.folded].flatMap(g => g.items) }
    expect(all(s).some(it => it.unit === boat.id)).toBe(false)
    applyAction(s, first.choices[0].action as Action)
    expect(mine(s)[0].buildQueue.length + (mine(s)[0].building ? 1 : 0)).toBe(1)
    expect(queue(s).shown[0].items[0]).toMatchObject({ key: 'goal:coast', unit: boat.id })
  })

  it('the first people begin on food, timber and frame, and only those left over on a crop', () => {
    for (const seed of ['begin-a', 'begin-b', 'begin-c', 'begin-d', 'begin-e']) {
      const s = createGame(seed, { size: 'small', difficulty: 'generous' }, 7)
      for (let k = 0; k < 20 && !mine(s).length; k++) if (takeStep(s, queue(s), a => { tried(s, a as Action) }) === null) applyAction(s, { t: 'endTurn' })
      const st = mine(s)[0]
      const on = (f: (j: GameState['settlements'][number]['colonists'][number]['job']) => boolean) => st.colonists.filter(c => f(c.job)).length
      expect(on(j => j.kind === 'building' && j.line === 'carpenter'), seed).toBeGreaterThanOrEqual(1)
      expect(on(j => j.kind === 'tile' && j.good === 'timber'), seed).toBeGreaterThanOrEqual(1)
      expect(on(j => j.kind === 'tile' && j.good !== 'food' && j.good !== 'timber') * 2, seed).toBeLessThan(st.colonists.length)
      expect(on(j => j.kind === 'idle'), seed).toBe(0)
    }
  })

  // (timber and food only while the ship is overhead, which is provisioning and takes what can be
  // spared of them: 313. `spare` keeps back what the build under way needs)
  it('the first cargo is never tooling, nor timber or food but to the ship, and comes before the workshop for its crop', () => {
    let seen = 0
    for (const seed of ['cargo-a', 'cargo-b', 'cargo-c', 'cargo-d', 'cargo-e', 'cargo-f']) {
      const s = createGame(seed, { size: 'small', difficulty: 'generous' }, 7)
      let shopBefore = false
      for (let t = 0; t < 30 && s.telemetry.firstConsignment === null; t++) orangeTurn(s, s => {
        const step = nextStep(s, queue(s))
        if (step.card?.key === 'goal:shop' && s.telemetry.firstConsignment === null && queue(s).shown.some(g => g.items[0].key === 'goal:cargo')) shopBefore = true
        const a = step.button?.does.kind === 'act' ? step.button.does.action as Action : null
        if (a?.t === 'consign') { seen++; expect(overhead(s) ? ['tooling', 'arms', 'instruments'] : ['timber', 'tooling', 'food', 'arms', 'instruments'], seed).not.toContain(a.good) }
      })
      expect(shopBefore, seed).toBe(false)
    }
    // (on ground with no crop there is no first cargo to send by hand, and nothing asks for one)
    expect(seen).toBeGreaterThanOrEqual(2)
  })
})

describe('the ladder', () => {
  it('a goal met is written down once with its line, and stays met', () => {
    const s = createGame('met-once', { size: 'small', difficulty: 'generous' }, 7)
    for (let t = 0; t < 30; t++) orangeTurn(s)
    const lines = s.dispatch.filter(d => d.kind === 'goal').map(d => d.text)
    expect(lines.length).toBeGreaterThanOrEqual(4)
    expect(new Set(lines).size).toBe(lines.length)
    expect(s.goals).toBeDefined()
    for (const id of ['ashore', 'fed', 'building']) expect(s.goals![id], id).toBeGreaterThan(0)
    // met stays met, whatever happens after: everyone taken off food, the goal is not asked again
    const st = mine(s)[0]
    for (const c of st.colonists) c.job = { kind: 'idle' }
    expect(ladder(s).find(r => r.id === 'fed')!.state).toBe('met')
    expect(goalOf(s).id).not.toBe('fed')
  })

  it('a goal the state does not leave open is passed over, not shown as stuck', () => {
    const s = arrived('passed-over', { size: 'small', difficulty: 'generous' }, 7)
    // no boat: nothing asks for it to be sent anywhere
    s.units = s.units.filter(u => !(u.owner === 0 && u.kind === 'lighter'))
    applyAction(s, queue(s).shown[0].items[0].choices[0].action as Action)
    expect(ladder(s).find(r => r.id === 'coast')!.state).toBe('later')
    expect(goalOf(s).id).not.toBe('coast')
    // nobody met: no agreement is asked for
    expect(ladder(s).find(r => r.id === 'agreement')!.state).toBe('later')
    // every goal is one of the list a sheet shows, in order
    expect(ladder(s).map(r => r.id)).toEqual([...GOALS])
  })

  it('every goal fits the line at the top: no longer than fifty letters', () => {
    const s = arrived('goal-words', { size: 'small', difficulty: 'generous' }, 7)
    for (const r of ladder(s)) expect(r.words.length, r.words).toBeLessThanOrEqual(50)
  })

  it('with the flag off the goal is the charter\'s own, nothing is held back and the game runs', () => {
    const was = C.flags.guide
    try {
      (C.flags as { guide: boolean }).guide = false
      const s = arrived('flag-off', { size: 'small', difficulty: 'generous' }, 7)
      expect(goalOf(s).words).toBe(C.session.intentDefault)
      expect(led(s)).toBe(false)
      expect(nextStep(s, queue(s)).button).toBeNull()
      const boat = s.units.find(u => u.owner === 0 && u.kind === 'lighter')!
      expect(queue(s).shown.flatMap(g => g.items).some(it => it.key === `unitIdle:${boat.id}`)).toBe(true)
      for (let t = 0; t < 20; t++) applyAction(s, { t: 'endTurn' })
      expect(s.dispatch.some(d => d.kind === 'goal')).toBe(false)
      expect(s.turn).toBeGreaterThan(20)
    } finally { (C.flags as { guide: boolean }).guide = was }
  })
})

describe('saved games', () => {
  it('a game saved before the ladder loads, announces nothing already done, and plays on', () => {
    const save = JSON.parse(JSON.stringify(oldSave))
    expect(save.goals).toBeUndefined()
    const s = fromSave(save, 3)
    expect(s.goals).toBeDefined()
    expect(s.goals!['ashore']).toBe(s.turn)
    expect(s.dispatch.some(d => d.kind === 'goal')).toBe(false)
    // its goals pick up at the first one not yet met
    const goal = goalOf(s)
    expect(ladder(s).find(r => r.id === goal.id)?.state ?? 'now').toBe('now')
    const turn = s.turn
    for (let t = 0; t < 12; t++) applyAction(s, { t: 'endTurn' })
    expect(s.turn).toBe(turn + 12)
    // and what it met after loading is said, and saved
    const again = fromSave(JSON.parse(JSON.stringify(toSave(s))), 4)
    expect(again.goals).toEqual(s.goals)
  })

  it('a game saved on one of the old opening lines goes back to the charter\'s own', () => {
    const s = arrived('old-line', { size: 'small', difficulty: 'generous' }, 7)
    const save = JSON.parse(JSON.stringify(toSave(s)))
    delete save.goals
    save.intent = 'Consign something to the Company and watch what it pays.'
    expect(fromSave(save, 2).intent).toBe(C.session.intentDefault)
    save.intent = 'Hold the hill.'
    expect(fromSave(save, 2).intent).toBe('Hold the hill.')
  })
})

describe('what the map marks is ground the game stands behind', () => {
  it('the ground marked for a new settlement has forest in sight wherever any ground in reach does', () => {
    let checked = 0
    for (const seed of ['marks-a', 'marks-b', 'marks-c', 'marks-d']) {
      const s = arrived(seed, { size: 'small', difficulty: 'generous' }, 7)
      for (let t = 0; t < 12; t++) applyAction(s, { t: 'endTurn' })
      const st = mine(s)[0]
      const marks = bestSites(s, st, C.founding.ringed, { spread: C.founding.ringSpread, walk: true, seen: true })
      if (!marks.length) continue
      const wooded = marks.filter(t => siteReport(s, t).forest > 0)
      // all of them or none: bare ground is marked only where nothing in reach has forest
      expect(wooded.length === marks.length || wooded.length === 0, seed).toBe(true)
      checked++
    }
    expect(checked).toBeGreaterThanOrEqual(2)
  })
})
