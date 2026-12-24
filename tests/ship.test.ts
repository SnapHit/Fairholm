// The ship overhead and the people in it. docs/builds/first-forty-turns.md section 6, DECISIONS.md
// SHIP-1 to SHIP-10: the hold that pays the turn it is filled and takes food, the sleepers woken one
// at a time while there is food to spare, the leaving; names, faces and trades, and a game saved
// before any of them; and a place with more people than it holds together.

import { describe, it, expect } from 'vitest'
import { createGame, applyAction } from '../src/sim/actions'
import { C, SCHEMA_VERSION, WORLDGEN_VERSION } from '../src/sim/constants'
import { overhead, turnsLeft, offered, wakeProblem, wakeChoices, wakeCard, holdOffer } from '../src/sim/ship'
import { FACES, everybody, namePeople } from '../src/sim/people'
import { makeColonist, tileYield, workerOutput, foodBalance, addsHere, goldPassageCost } from '../src/sim/labour'
import { consign, sellPrice } from '../src/sim/market'
import { makeContext } from '../src/sim/turn'
import { deriveQueue } from '../src/sim/queue'
import { SYSTEMS } from '../src/sim/systems'
import { goalOf } from '../src/sim/guide'
import { crowded } from '../src/sim/settlement'
import { toSave, fromSave } from '../src/io/save'
import { arrived } from './helpers'
import type { GameState, Colonist } from '../src/sim/state'

const home = (s: GameState) => s.settlements.find(x => x.owner === 0)!
const cards = (s: GameState) => { const q = deriveQueue(s, SYSTEMS); return [...q.shown, ...q.folded].flatMap(g => g.items) }
const end = (s: GameState, n = 1) => { for (let i = 0; i < n; i++) applyAction(s, { t: 'endTurn' }) }

describe('the ship overhead', () => {
  it('stays a year after the first founding, with sleepers by the charter\'s terms, and the lander\'s decking is frame', () => {
    for (const d of ['generous', 'standard', 'hard', 'punitive'] as const) {
      const s = arrived(`ship-${d}`, { size: 'small', difficulty: d }, 3)
      const ship = overhead(s)!
      expect(ship, d).not.toBeNull()
      expect(ship.asleep.length, d).toBe(C.ship.sleepers[d])
      expect(ship.until - home(s).founded, d).toBe(C.ship.stays)
      expect(turnsLeft(s)).toBeLessThanOrEqual(C.ship.stays)
    }
    const s = createGame('ship-none', { size: 'small' }, 3)
    expect(overhead(s)).toBeNull()
  })

  it('wakes one at a time, the player choosing who from three, each with what they would add here, and they come down next turn', () => {
    const s = arrived('ship-wake', { size: 'small', difficulty: 'generous' }, 3)
    const st = home(s)
    // not on the founding turn: the first building and the boat are that turn's news
    expect(wakeProblem(s)?.kind).toBe('wait')
    end(s)
    expect(foodBalance(s, st)).toBeGreaterThanOrEqual(C.ship.wakeFood)
    expect(wakeProblem(s)).toBeNull()
    const choices = wakeChoices(s)
    expect(choices.length).toBe(C.ship.shown)
    // three different trades, so who to wake is a choice between kinds of help, on any ground
    expect(new Set(offered(s).map(c => c.trade)).size).toBe(C.ship.shown)
    for (let i = 0; i < 30; i++) { const w = arrived(`ship-trades-${i}`, { size: 'small', difficulty: 'generous' }, 3); expect(new Set(overhead(w)!.asleep.map(c => c.trade)).size, `world ${i}`).toBe(4) }
    for (const c of choices) { expect(c.face).toBeDefined(); expect(c.hint).toMatch(/was an? .+: (one more \w+ a turn here|nothing here yet)/) }
    const who = offered(s)[1]
    const before = st.colonists.length, passages = s.charters[0].passages, gold = goldPassageCost(s)
    applyAction(s, { t: 'wake', sleeper: who.id })
    expect(st.colonists.length).toBe(before)
    expect(overhead(s)!.coming.map(c => c.id)).toEqual([who.id])
    // somebody woken is a passage carried: Word is dearer for it, and gold begins where it did
    expect(s.charters[0].passages).toBe(passages + 1)
    expect(goldPassageCost(s)).toBe(gold)
    expect(() => applyAction(s, { t: 'wake', sleeper: offered(s)[0].id })).toThrow()
    end(s)
    expect(st.colonists.some(c => c.id === who.id)).toBe(true)
    expect(s.dispatch.some(d => d.face === who.face && d.text.startsWith(`${who.name} came down from the ship`))).toBe(true)
    // and the cradle is not free again for a while
    expect(wakeProblem(s)?.kind).toBe('wait')
  })

  it('nobody is woken while the Landing grows no more food than it eats, and the card offers the way to more', () => {
    const s = arrived('ship-hungry', { size: 'small', difficulty: 'generous' }, 3)
    const st = home(s)
    end(s)
    for (const c of st.colonists) if (c.job.kind === 'tile' && c.job.good === 'food') c.job = { kind: 'idle' }
    applyAction(s, { t: 'markExplained', key: 'test' })
    if (foodBalance(s, st) < C.ship.wakeFood) {
      expect(wakeProblem(s)?.kind).toBe('food')
      expect(() => applyAction(s, { t: 'wake', sleeper: offered(s)[0].id })).toThrow(/food/)
      const card = wakeCard(s)
      expect(card?.title).toMatch(/no food to spare/)
      expect(card?.choices[0]?.label).toBe('Put someone on food')
    }
  })

  it('its hold pays at the end of the turn, takes food, and presses harder on the price than freight sent the long way', () => {
    const s = arrived('ship-hold', { size: 'small', difficulty: 'generous' }, 3)
    const st = home(s)
    st.foodStore = 40
    const gold = s.charters[0].gold
    const price = sellPrice(s, 'food')
    applyAction(s, { t: 'consign', settlement: st.id, good: 'food', amount: 20 })
    expect(st.foodStore).toBe(20)
    expect(s.company.payments[0].due).toBe(s.turn + C.ship.holdPays)
    expect(s.market.tables[0].food.pressure).toBe(20 * C.ship.holdWeight)
    expect(sellPrice(s, 'food')).toBeLessThan(price)
    // the lesson, in one plain sentence the first time a price is seen to fall
    expect(s.dispatch.filter(d => /The more of one thing is sent, the less each is worth/.test(d.text)).length).toBe(1)
    end(s)
    expect(s.charters[0].gold).toBeGreaterThan(gold)
    // and what it is all for, once, the first time the Company takes its cut
    expect(s.dispatch.filter(d => /you owe it for your passage/.test(d.text)).length).toBe(1)
    st.foodStore = 40
    applyAction(s, { t: 'consign', settlement: st.id, good: 'food', amount: 20 })
    end(s)
    expect(s.dispatch.filter(d => /you owe it for your passage/.test(d.text)).length).toBe(1)
  })

  it('there is something to send in every world by the third turn, and never the timber the build needs', () => {
    for (let i = 0; i < 12; i++) {
      const s = arrived(`ship-spare-${i}`, { size: 'small', difficulty: 'generous' }, 3)
      const st = home(s)
      end(s, C.ship.cargoAfter)
      const o = holdOffer(s, st)
      expect(o, `world ${i}`).not.toBeNull()
      expect(o!.amount).toBeGreaterThanOrEqual(C.ship.cargo)
      if (o!.good === 'timber') {
        const need = st.building ? C.buildings.costs[st.building.id.tier]!.frame - st.building.frame - st.frame : 0
        expect(st.stock.timber - o!.amount).toBeGreaterThanOrEqual(Math.max(0, need))
      }
    }
  })

  it('warns three turns ahead, then leaves with whoever is still asleep, and freight takes the crossing again', () => {
    const s = arrived('ship-leaves', { size: 'small', difficulty: 'generous' }, 3)
    const st = home(s)
    const n = overhead(s)!.asleep.length
    while (turnsLeft(s) > C.ship.warns) end(s)
    expect(goalOf(s).ship).toMatch(/The ship leaves in 3 turns/)
    expect(cards(s).some(c => c.key === 'shipLeaving')).toBe(true)
    while (overhead(s)) end(s)
    expect(s.ship!.left).toBe(home(s).founded + C.ship.stays)
    expect(s.ship!.lost).toBe(n)
    expect(s.dispatch.some(d => d.text.startsWith('The ship has left for home'))).toBe(true)
    expect(() => applyAction(s, { t: 'wake', sleeper: 1 })).toThrow()
    st.stock.linen = 30
    consign(s, st, 'linen', 25, makeContext(s))
    expect(s.company.payments[s.company.payments.length - 1].due).toBe(s.turn + C.market.crossingTurns[s.settings.crossing])
    expect(s.market.tables[0].linen.pressure).toBe(25)
    st.foodStore = 50
    expect(consign(s, st, 'food', 20, makeContext(s)).units).toBe(0)
  })

  it('with the flag off nothing stays overhead and the game runs', () => {
    const flags = C.flags as { ship: boolean }
    flags.ship = false
    try {
      const s = arrived('ship-off', { size: 'small' }, 3)
      expect(s.ship).toBeUndefined()
      end(s, 15)
      expect(s.turn).toBeGreaterThan(15)
    } finally { flags.ship = true }
  })
})

describe('people, not bodies', () => {
  it('everybody has a name, a face and a trade, no face comes twice among the first twelve, and nobody shares a name', () => {
    for (const seed of ['people-a', 'people-b', 'people-c']) {
      const s = arrived(seed, { size: 'small', difficulty: 'generous' }, 3)
      for (let i = 0; i < 191; i++) makeColonist(s, 'debtor')   // two hundred in all, with the nine there
      const all: Colonist[] = everybody(s)
      expect(all.length).toBe(9)
      expect(new Set(all.map(c => c.face)).size, `${seed}: nine people, nine faces`).toBe(9)
      for (const c of all) { expect(c.name).toMatch(/^\S+ \S+$/); expect(c.trade).toBeTruthy(); expect(FACES[c.face!].names).toContain(c.name!.split(' ')[0]) }
      // (the ones made above are not kept anywhere: counted by what was given out)
      expect(s.people!.reduce((a, b) => a + b, 0)).toBe(200)
      expect(Math.max(...s.people!) - Math.min(...s.people!)).toBeLessThanOrEqual(1)
    }
    // two hundred people kept, and no whole name twice
    const s = arrived('people-names', { size: 'small', difficulty: 'generous' }, 3)
    const st = home(s)
    for (let i = 0; i < 191; i++) st.colonists.push(makeColonist(s, 'debtor'))
    const names = everybody(s).map(c => c.name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('a child come of age has a young face and no trade', () => {
    const s = arrived('people-young', { size: 'small' }, 3)
    for (let i = 0; i < 20; i++) { const c = makeColonist(s, 'free', null, { young: true }); expect(FACES[c.face!].young).toBe(true); expect(c.trade).toBeNull() }
  })

  it('a trade adds one to what its holder makes at that work, whatever their standing, and the game says so', () => {
    const s = arrived('people-trade', { size: 'small', difficulty: 'generous' }, 3)
    const st = home(s)
    const a = makeColonist(s, 'debtor'), b = makeColonist(s, 'debtor')
    a.trade = 'joiner'; b.trade = 'miner'
    expect(workerOutput(a, 'carpenter')).toBe(workerOutput(b, 'carpenter') + C.people.tradeBonus)
    expect(addsHere(s, st, a).words).toBe('one more frame a turn here')
    const c = st.colonists.find(x => x.job.kind === 'tile' && x.job.good === 'food')!
    const job = c.job as { kind: 'tile'; tile: number; good: 'food' }
    c.trade = 'miner'
    const plain = tileYield(s, job.tile, 'food', c)
    c.trade = 'farmhand'
    expect(tileYield(s, job.tile, 'food', c)).toBe(plain + C.people.tradeBonus)
  })

  it('a game saved before names loads, names everybody the same way every time, and carries on', () => {
    const s = arrived('people-old', { size: 'small', difficulty: 'generous' }, 3)
    end(s, 5)
    const save = JSON.parse(JSON.stringify(toSave(s)))
    // as it was saved before 24 December 2026: nobody named, no ship, no count of faces
    delete save.ship; delete save.people
    for (const st of save.settlements) for (const c of st.colonists) { delete c.name; delete c.face; delete c.trade }
    for (const u of save.units) { if (u.colonist) { delete u.colonist.name; delete u.colonist.face; delete u.colonist.trade } }
    expect(save.schemaVersion).toBe(SCHEMA_VERSION)
    expect(save.worldgenVersion).toBe(WORLDGEN_VERSION)
    const a = fromSave(JSON.parse(JSON.stringify(save)), 1), b = fromSave(JSON.parse(JSON.stringify(save)), 99)
    const named = (g: GameState) => everybody(g).map(c => `${c.id}:${c.name}:${c.face}:${c.trade}`).join('|')
    expect(named(a)).toBe(named(b))
    expect(everybody(a).every(c => !!c.name && c.face !== undefined)).toBe(true)
    // it had founded, so it has no ship overhead, and loses nothing by it
    expect(overhead(a)).toBeNull()
    expect(cards(a).some(c => c.key === 'wake' || c.key === 'hold')).toBe(false)
    const again = fromSave(JSON.parse(JSON.stringify(toSave(a))), 5)
    expect(named(again)).toBe(named(a))
    namePeople(again)
    expect(named(again)).toBe(named(a))
    end(a, 10)
    expect(a.turn).toBe(s.turn + 10)
    expect(a.dispatch.some(d => /system failed/.test(d.text))).toBe(false)
  })
})

describe('more people than a place holds together', () => {
  it('has a card, whose fix sends somebody out and ends it, and a paid passage lands where there is room', () => {
    const s = arrived('ship-crowded', { size: 'small', difficulty: 'generous' }, 3)
    const st = home(s)
    const limit = C.difficulty.generous.unresolvedThreshold
    while (st.colonists.length <= limit) { const c = makeColonist(s, 'debtor'); st.colonists.push(c) }
    expect(crowded(s, st)).toBe(true)
    const card = cards(s).find(c => c.key === `crowded:${st.id}`)
    expect(card).toBeDefined()
    expect(card!.body).toMatch(/everyone here makes 1 less/)
    // no passage is offered that would make it worse
    s.charters[0].gold = 500
    expect(cards(s).some(c => c.key === 'passage')).toBe(false)
    if (card!.choices.length) {
      applyAction(s, card!.choices[0].action as never)
      expect(crowded(s, st)).toBe(false)
      expect(cards(s).some(c => c.key === `crowded:${st.id}`)).toBe(false)
    } else expect(card!.body).toMatch(/Nowhere to send anybody/)
  })
})
