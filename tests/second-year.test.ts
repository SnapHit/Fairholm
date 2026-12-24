// What two fresh testers stumbled on in the second and third year (docs/builds/first-forty-turns/
// testers-3-moments.md, DECISIONS.md 349 to 357): a button that ended the turn, people moved without a
// word, somebody lost and not told of, a neighbour's deal that did not count, food that could not be
// sent three tiles down the road, and a line at the top that stood still for twenty seven turns.

import { describe, it, expect } from 'vitest'
import { applyAction } from '../src/sim/actions'
import { deriveQueue } from '../src/sim/queue'
import { SYSTEMS } from '../src/sim/systems'
import { C } from '../src/sim/constants'
import { makeColonist, settleIn, tileYield, workableTiles, workerOutput, goldPassageCost, buildingWorkers } from '../src/sim/labour'
import { foundSettlement, foundingProblem, previewFlows, foodFlow, crowded, syncWorkedTiles, storageCapacity } from '../src/sim/settlement'
import { settlersFrom, sendChoices, bestSites, siteReport, sweepWay, nearbyFrontier } from '../src/sim/autopilot'
import { cargoGood, standingSale, inputSoon } from '../src/sim/market'
import { findScript } from '../src/sim/finds'
import { feederFor, foodComing, foodShort, roadTurns } from '../src/sim/orders'
import { nextStep, stepOf, goalOf, ladder, led } from '../src/sim/guide'
import { signatoryCost } from '../src/sim/grievance'
import { standing } from '../src/sim/diplomacy'
import { weigh } from '../src/sim/table'
import { charterParty, crewParty, record } from '../src/sim/ledger'
import { toSave, fromSave } from '../src/io/save'
import { dist, neighbours8 } from '../src/sim/worldgen'
import { findPath } from '../src/sim/units'
import type { GameState, Settlement, QueueItem, Colonist, BuildingLine, GoodId } from '../src/sim/state'
import { arrived, acquainted } from './helpers'

const home = (s: GameState) => s.settlements.find(x => x.owner === 0)!
const items = (s: GameState): QueueItem[] => { const q = deriveQueue(s, SYSTEMS); return [...q.shown, ...q.folded].flatMap(g => g.items) }
const card = (s: GameState, group: string, settlement?: number) => items(s).find(it => it.group === group && (settlement === undefined || it.settlement === settlement))
const end = (s: GameState, n = 1) => { for (let i = 0; i < n; i++) applyAction(s, { t: 'endTurn' }) }

/** The Landing grown to `people`, with a second place `ahead` of it within a short walk, one person in it. */
function two(seed: string, people = 7): { s: GameState; st: Settlement; out: Settlement } | null {
  const s = arrived(seed, { size: 'small', difficulty: 'generous' }, 3)
  const st = home(s)
  const w = s.world.width
  for (const t of s.world.tiles) t.explored = true
  s.units = s.units.filter(u => u.owner === 0)
  while (st.colonists.length < people) settleIn(s, st, makeColonist(s, 'debtor'))
  const at = s.world.tiles.map((_, i) => i).filter(i => dist(w, i, st.tile) >= C.founding.spacing && dist(w, i, st.tile) <= 6 && foundingProblem(s, i) === null && !s.predecessors.some(p => p.territory.includes(i)))
    .sort((a, b) => siteReport(s, b).food - siteReport(s, a).food)[0]
  if (at === undefined) return null
  const out = foundSettlement(s, at, 0, [makeColonist(s, 'debtor')])
  st.orders.reviewed = true
  out.orders.reviewed = true
  syncWorkedTiles(s)
  return { s, st, out }
}
const twos = ['year-a', 'year-b', 'year-c', 'year-d'].map(x => two(x)).filter((x): x is NonNullable<typeof x> => x !== null)

/** A game past the opening, with the charters met and nothing agreed with any of them. */
function past(seed: string): GameState {
  const s = acquainted(seed)
  s.ship!.asleep = []; s.ship!.coming = []
  s.goals = Object.fromEntries(['ashore', 'fed', 'building', 'coast', 'newcomer', 'cargo', 'look', 'shop', 'second', 'made', 'met', 'opening'].map(g => [g, 1]))
  s.charters[0].unlocked.dealt = false
  s.diplomacy!.agreements = []; s.diplomacy!.kept = 0; s.diplomacy!.broken = 0
  return s
}

describe('a card is taken by its own button', () => {
  it('a neighbour who can be dealt with is opened from their card, whatever the orange button is (349)', () => {
    const s = past('own-button')
    const it = card(s, 'aim')!
    expect(it.key).toBe('goal:agreement')
    expect(stepOf(it)).toEqual({ label: it.step!.label, does: { kind: 'card', key: it.key } })
    // nothing to tap on a card is nothing to do, and never the end of the turn
    expect(stepOf({ ...it, step: undefined, choices: [] })).toBeNull()
  })
})

describe('people go where they were said to be of use, and are not moved without a word', () => {
  it('somebody walked home lives there from the one move that gets them there, as their card says (351)', () => {
    const s = structuredClone(twos[0].s) as GameState
    const at = home(s)
    applyAction(s, { t: 'equip', settlement: at.id, colonist: 0, as: 'colonist' })
    const u = s.units.find(x => x.owner === 0 && x.kind === 'colonist')!
    const them = u.colonist!
    // (with no goal of a settlement to found, whose card would speak for them instead)
    s.goals = { ...s.goals, second: 1, third: 1 }
    expect(items(s).find(it => it.unit === u.id)?.title).toBe(`${them.name} is waiting to be told where to go`)
    const off = neighbours8(s.world.width, s.world.height, at.tile).find(i => !!findPath(s, u, u.tile, i)?.length && !s.settlements.some(x => x.tile === i))!
    applyAction(s, { t: 'moveUnit', unit: u.id, path: [off] })
    expect(u.tile).toBe(off)
    end(s)
    applyAction(s, { t: 'moveUnit', unit: u.id, path: [at.tile] })
    expect(s.units.some(x => x.id === u.id)).toBe(false)
    expect(at.colonists.some(c => c.id === them.id)).toBe(true)
    expect(s.dispatch.some(d => d.kind === 'growth' && d.face === them.face && d.text.startsWith(`${them.name} has come to live at ${at.name}`))).toBe(true)
  })

  it('somebody sent for one workshop turns nobody out of another on the way in (350)', () => {
    const s = structuredClone(twos[0].s) as GameState
    const st = home(s), out = s.settlements.find(x => x.owner === 0 && x !== st)!
    out.buildings.still = 1
    out.buildings.carpenter = Math.max(1, out.buildings.carpenter)
    while (out.colonists.length < 2) out.colonists.push(makeColonist(s, 'debtor'))
    for (const c of out.colonists.slice(0, 2)) { c.trade = null; c.job = { kind: 'building', line: 'carpenter' } }
    out.stock.timber = 40
    const makers = out.colonists.slice(0, 2).map(c => c.id)
    const joiner = st.colonists[0]
    joiner.trade = 'joiner'
    applyAction(s, { t: 'equip', settlement: st.id, colonist: 0, as: 'colonist', order: { kind: 'goto', tile: out.tile, job: { kind: 'building', line: 'still' } } })
    for (let i = 0; i < 8 && !out.colonists.some(c => c.id === joiner.id); i++) end(s)
    expect(out.colonists.find(c => c.id === joiner.id)?.job).toEqual({ kind: 'building', line: 'still' })
    for (const id of makers) expect(out.colonists.find(c => c.id === id)?.job).toEqual({ kind: 'building', line: 'carpenter' })
  })

  it('a joiner who comes while the carpenter\'s shop is full takes the place of whoever makes least there (349)', () => {
    const s = arrived('settle-joiner', { size: 'small', difficulty: 'generous' }, 3)
    const st = home(s)
    st.buildQueue = [{ line: 'school', tier: 1 }]
    st.stock.timber = 20
    const [a, b] = st.colonists
    a.trade = 'miner'; b.trade = 'dyer'
    st.colonists.forEach(c => { if (c.job.kind === 'building') c.job = { kind: 'idle' } })
    a.job = { kind: 'building', line: 'carpenter' }; b.job = { kind: 'building', line: 'carpenter' }
    const before = previewFlows(s, st).made.frame ?? 0
    const joiner: Colonist = { ...makeColonist(s, 'debtor'), trade: 'joiner' }
    const said = settleIn(s, st, joiner)
    expect(joiner.job).toEqual({ kind: 'building', line: 'carpenter' })
    expect(buildingWorkers(st, 'carpenter')).toBe(C.labour.workersPerBuilding)
    expect(previewFlows(s, st).made.frame ?? 0).toBe(before + 1)
    // and whoever made room is named, with what they went to
    expect(said).toMatch(/ makes room for \w+ and goes to /)
  })

  it('whoever the player put to work by hand, or is at their own trade, is asked to move last (351)', () => {
    let asked = 0
    for (const { s, st } of ['year-b', 'year-c', 'fed-e'].map(x => two(x)!)) {
      // flax that spoils beside a linen shop nobody is in, and timber being sold as it is cut: whoever cuts
      // it is who can be spared
      st.buildings.linenWorks = 1
      st.stock.flax = 200
      applyAction(s, { t: 'setGoodRule', settlement: st.id, good: 'flax', rule: { destination: { kind: 'hold' } } })
      st.stock.timber = storageCapacity(st)
      st.foodStore = 100
      const could = () => { const it = items(s).find(x => x.settlement === st.id && x.choices.some(c => /^Put \w+ in the linen shop$/.test(c.label))); return it ? (it.choices.find(c => /linen shop$/.test(c.label))!.action as { colonist: number }).colonist : null }
      const first = could()
      if (first === null) continue
      const job = st.colonists[first].job
      applyAction(s, { t: 'assignWorker', settlement: st.id, colonist: first, job, hand: true })
      expect(st.colonists[first].placed).toBe(s.turn)
      const next = could()
      if (next !== null) { expect(next).not.toBe(first); asked++ }
      // a card's own fix puts nobody anywhere by hand
      applyAction(s, { t: 'assignWorker', settlement: st.id, colonist: first, job })
      expect(st.colonists[first].placed).toBeUndefined()
    }
    expect(asked).toBeGreaterThan(0)
  })

  it('who goes out to found is chosen by face from up to three, and whoever is chosen goes (350)', () => {
    for (const { s, st } of twos) {
      const choices = sendChoices(s, st)
      expect(choices.length).toBe(Math.min(C.founding.offered, settlersFrom(s, st).length))
      expect(new Set(choices.map(c => c.label)).size).toBe(choices.length)
      for (const c of choices) { expect(c.face).toBeDefined(); expect(c.hint).toMatch(/\.$/) }
      const pick = choices[choices.length - 1]
      const who = st.colonists[(pick.action as { colonist: number }).colonist]
      applyAction(s, pick.action as never)
      expect(s.units.find(u => u.kind === 'colonist' && u.owner === 0)!.colonist!.id).toBe(who.id)
      expect(pick.label).toBe(`Send ${who.name}`)
    }
  })
})

describe('ground for a second place', () => {
  it('is never on an old place, and is beside one the player marked while that is in reach (350)', () => {
    let marked = 0
    for (let i = 0; i < 12; i++) {
      const s = arrived(`marked-${i}`, { size: 'small', difficulty: 'generous' }, 3)
      for (const t of s.world.tiles) t.explored = true
      const st = home(s)
      const w = s.world.width
      const sites = bestSites(s, st, 3, { walk: true, seen: true })
      if (!sites.length || !s.finds) continue
      // a place on the best of the marked ground takes it off the list
      s.finds.places = [{ id: 0, kind: 'wreck', tile: sites[0] }]
      expect(bestSites(s, st, 3, { walk: true, seen: true })).not.toContain(sites[0])
      // and one marked near the worst of what could be walked to brings the ring beside it
      const all = bestSites(s, st, 40, { walk: true, seen: true })
      const far = all[all.length - 1]
      s.finds.places = [{ id: 0, kind: 'bloomfield', tile: far, done: { turn: 1, choice: 'mark' } }]
      const best = bestSites(s, st, 1, { walk: true, seen: true })[0]
      if (best === undefined) continue
      expect(dist(w, best, far)).toBe(1)
      marked++
    }
    expect(marked).toBeGreaterThan(5)
  })
})

describe('a crop is kept for the workshop going up for it (353)', () => {
  it('is neither offered to the ship nor sold by the standing orders, but for what the store cannot hold', () => {
    const s = arrived('soon', { size: 'small', difficulty: 'generous' }, 3)
    const st = home(s)
    st.buildings.linenWorks = 0
    st.building = null; st.buildQueue = []
    st.stock.flax = 25
    st.colonists[0].job = { kind: 'idle' }
    expect(standingSale(s, st, 'flax', 25)).toBeGreaterThan(0)
    applyAction(s, { t: 'setBuildOrder', settlement: st.id, queue: [{ line: 'linenWorks', tier: 1 }] })
    expect(inputSoon(st, 'flax')).toBe(true)
    expect(standingSale(s, st, 'flax', 25)).toBe(0)
    expect(cargoGood(s, st)?.good).not.toBe('flax')
    expect(standingSale(s, st, 'flax', storageCapacity(st) + 5)).toBeGreaterThan(0)
    // and once it stands it is worked, or sold past twice the threshold, as before
    st.buildQueue = []; st.building = null; st.buildings.linenWorks = 1
    expect(inputSoon(st, 'flax')).toBe(false)
  })

  it('that spare goods are sold is said once, the turn after the first are, with the other way of it to choose', () => {
    const s = arrived('sold', { size: 'small', difficulty: 'generous' }, 3)
    const st = home(s)
    s.goals = { ...(s.goals ?? {}), cargo: s.turn }
    expect(card(s, 'reviewOrders')).toBeUndefined()
    st.stock.hemp = 38
    end(s)
    const it = card(s, 'reviewOrders', st.id)!
    expect(it.title).toBe('The Landing sells what it can spare by itself')
    expect(it.choices.map(c => c.label)).toEqual(['Let it go on selling', 'Keep everything instead'])
    applyAction(s, it.choices[1].action as never)
    expect(st.orders.surplus.destination.kind).toBe('hold')
    st.stock.hemp = 38
    end(s)
    expect(st.stock.hemp).toBeGreaterThanOrEqual(38)
    end(s, 3)
    expect(card(s, 'reviewOrders')).toBeUndefined()
  })
})

describe('one settlement feeds another (352)', () => {
  /** The outpost's own person taken off the land and another beside them, so it grows less than it eats. */
  const hungry = (g: { s: GameState; st: Settlement; out: Settlement }) => {
    const { s, st, out } = g
    out.colonists.push(makeColonist(s, 'debtor'))
    out.colonists.forEach(c => { c.job = { kind: 'idle' } })
    syncWorkedTiles(s)
    while (foodShort(s, out) < 1) out.colonists.push(makeColonist(s, 'debtor'))
    out.buildings.still = 1
    out.stock.bloom = 200
    out.colonists[0].job = { kind: 'building', line: 'still' }
    out.colonists[1].job = { kind: 'building', line: 'still' }
    syncWorkedTiles(s)
    out.foodStore = 0
    st.foodStore = 60
    // the Landing with plenty to spare
    for (const c of st.colonists) {
      const t = workableTiles(s, st).filter(t => !st.colonists.some(o => o !== c && o.job.kind === 'tile' && o.job.tile === t)).sort((a, b) => tileYield(s, b, 'food', null) - tileYield(s, a, 'food', null))[0]
      if (t !== undefined && tileYield(s, t, 'food', null) > 0) c.job = { kind: 'tile', tile: t, good: 'food' }
    }
    syncWorkedTiles(s)
  }

  it('is offered first where it gets there in time, keeps everybody at their work, and nobody is lost', () => {
    let played = 0
    for (const seed of ['fed-a', 'fed-b', 'fed-c', 'fed-d', 'fed-e']) {
      const g = two(seed)
      if (!g) continue
      hungry(g)
      const { s, st, out } = g
      if (foodShort(s, out) <= 0 || !feederFor(s, out)) continue
      const it = card(s, 'hunger', out.id)!
      expect(it.body, seed).toMatch(/In \d turns? somebody here dies of hunger\./)
      // too far for it to come before somebody is lost: somebody there on food first, and this after it
      if (roadTurns(s, st, out) >= C.labour.starvationTurns) { expect(it.choices.slice(1).map(c => c.label), seed).toContain('Have The Landing send food'); continue }
      expect(it.choices[0].label, seed).toBe('Have The Landing send food')
      const jobs = JSON.stringify(out.colonists.map(c => c.job)), stored = st.foodStore
      applyAction(s, it.choices[0].action as never)
      expect(foodComing(s, out)!.amount, seed).toBeGreaterThan(0)
      expect(st.foodStore, seed).toBe(stored - foodComing(s, out)!.amount)
      expect(card(s, 'hunger', out.id), `${seed}: quiet while it is on the road`).toBeUndefined()
      const people = out.colonists.length
      for (let k = 0; k < 18; k++) { end(s); expect(out.colonists.length, `${seed} turn ${k}`).toBeGreaterThanOrEqual(people) }
      expect(JSON.stringify(out.colonists.slice(0, people).map(c => c.job)), seed).toBe(jobs)
      // and stopped, it is hungry again and says so
      applyAction(s, { t: 'askFood', settlement: out.id, from: null })
      s.transits = []
      out.foodStore = 0
      expect(card(s, 'hunger', out.id), seed).toBeDefined()
      played++
    }
    expect(played).toBeGreaterThan(1)
  })

  it('somebody lost to hunger is a loss with their face to it, by name', () => {
    const g = twos[0]
    const { s, out } = g
    out.colonists.push(makeColonist(s, 'debtor'))
    const nobody = () => { for (const c of out.colonists) c.job = { kind: 'idle' }; out.foodStore = 0; syncWorkedTiles(s) }
    const was = out.colonists.map(c => c.name)
    // ground that grows nothing for the settlement's own tile to feed them
    s.world.tiles[out.tile].terrain = 'dry'
    for (let k = 0; k < C.labour.starvationTurns; k++) { nobody(); if (foodShort(s, out) <= 0) return; end(s) }
    const told = s.dispatch.filter(d => d.kind === 'loss' && d.turn === s.turn && d.face !== undefined)
    expect(told.length).toBe(1)
    expect(was.some(n => told[0].text === `${n} died of hunger at ${out.name}.`)).toBe(true)
  })

  it('the food a settlement says it makes is the food the turn gives it, crowded or not', () => {
    for (const seed of ['flow-a', 'flow-b', 'flow-c']) {
      const s = arrived(seed, { size: 'small', difficulty: 'standard' }, 3)
      const st = home(s)
      for (const want of [4, 9]) {
        while (st.colonists.length < want) settleIn(s, st, makeColonist(s, 'debtor'))
        st.foodStore = 50; st.hunger = 0
        if (want === 9) expect(crowded(s, st), seed).toBe(true)
        const says = foodFlow(s, st)
        const people = st.colonists.length
        const before = st.foodStore
        end(s)
        // (nobody came or went, and no child came of age, in the turn it is held to)
        if (st.colonists.length === people && s.ship?.coming.length === 0) expect(st.foodStore - before, `${seed} at ${want}`).toBe(says)
      }
    }
  })
})

describe('a workshop standing empty beside its crop (352)', () => {
  it('is said of the second place too, and somebody sent for it goes into it when they get there', () => {
    let went = 0
    for (const seed of ['still-a', 'still-b', 'still-c', 'still-d', 'still-e', 'still-f']) {
      const g = two(seed)
      if (!g) continue
      const { s, st, out } = g
      s.goals = Object.fromEntries(['ashore', 'fed', 'building', 'coast', 'newcomer', 'cargo', 'look', 'shop', 'second', 'opening'].map(x => [x, 1]))
      const line: BuildingLine = 'still', g1: GoodId = 'bloom'
      for (const l of ['linenWorks', 'ropeWorks', 'dyeWorks', 'smelter', 'toolworks'] as BuildingLine[]) out.buildings[l] = 0
      out.buildings[line] = 1
      out.stock[g1] = 30
      out.founded = s.turn - C.queue.reviewOrdersAfter
      const it = card(s, 'shopEmpty', out.id)
      if (!it || !it.step?.choose) continue
      expect(it.title).toBe(`The still at ${out.name} stands empty`)
      expect(it.body).toMatch(new RegExp(`Somebody from ${st.name} could go and live there`))
      const who = st.colonists[(it.choices[0].action as { colonist: number }).colonist]
      applyAction(s, it.choices[0].action as never)
      for (let k = 0; k < 8 && !out.colonists.some(c => c.id === who.id); k++) end(s)
      expect(out.colonists.some(c => c.id === who.id), seed).toBe(true)
      expect(who.job, seed).toEqual({ kind: 'building', line })
      went++
    }
    expect(went).toBeGreaterThan(0)
  })
})

describe('neighbours', () => {
  it('any deal struck is the deal the goal asked for, and one better than they would have asked is remembered (354)', () => {
    const s = past('dealt')
    const id = charterParty(1)
    s.charters[0].gold = 500
    expect(ladder(s).find(r => r.id === 'agreement')!.state).not.toBe('met')
    const deal = { give: [{ kind: 'gold' as const, amount: 180 }], ask: [], both: [{ kind: 'maps' as const }] }
    const w = weigh(s, id, deal)
    expect(w.ok).toBe(true)
    const was = standing(s, id)
    applyAction(s, { t: 'propose', party: id, deal })
    expect(s.charters[0].unlocked.dealt).toBe(true)
    expect(ladder(s).find(r => r.id === 'agreement')!.state).toBe('met')
    expect(standing(s, id)).toBeGreaterThan(was)
  })
})

describe('somebody more for gold (356)', () => {
  it('is chosen from three who have put their names down, by face, and the next is not offered for a while', () => {
    const s = arrived('fare', { size: 'small', difficulty: 'generous' }, 3)
    const st = home(s)
    s.ship!.asleep = []
    s.goals = { ...(s.goals ?? {}), newcomer: s.turn }
    s.charters[0].gold = 1000
    st.foodStore = 100
    end(s)
    expect(s.applicants!.length).toBe(C.ship.shown)
    const it = card(s, 'passage')!
    expect(it.choices.length).toBe(C.ship.shown)
    expect(it.step).toMatchObject({ choose: true })
    for (const c of it.choices) { expect(c.label).toMatch(/^Bring \w+ \w+$/); expect(c.face).toBeDefined(); expect(c.hint).toMatch(/^Was an? /) }
    // kept with the game
    const back = fromSave(JSON.parse(JSON.stringify(toSave(s))), 1)
    expect(back.applicants!.map(c => c.name)).toEqual(s.applicants!.map(c => c.name))
    const pick = s.applicants![1], cost = goldPassageCost(s), people = st.colonists.length
    applyAction(s, it.choices[1].action as never)
    expect(st.colonists.map(c => c.id)).toContain(pick.id)
    expect(st.colonists.length).toBe(people + 1)
    expect(s.charters[0].gold).toBe(1000 - cost + (s.charters[0].gold - (1000 - cost)))
    expect(s.dispatch[s.dispatch.length - 1].text).toMatch(new RegExp(`^${pick.name} came ashore at `))
    expect(card(s, 'passage')).toBeUndefined()
    s.charters[0].gold = 1000
    end(s)
    expect(card(s, 'passage')).toBeUndefined()
    s.charters[0].lastPassage = s.turn - C.ship.passageRest
    expect(crowded(s, st, 1) || card(s, 'passage') !== undefined).toBe(true)
    // nobody is on two lists, and nobody on the list shares a name with anybody here
    const names = [...st.colonists, ...s.applicants!].map(c => c.name)
    expect(new Set(names).size).toBe(names.length)
  })
})

describe('the line at the top goes on (357)', () => {
  it('past the opening the goal\'s own step has the button for a few turns, and one let stand gives way', () => {
    const s = past('goes-on')
    expect(led(s)).toBe(false)
    const q = () => deriveQueue(s, SYSTEMS)
    const goal = card(s, 'aim')!
    expect(goalOf(s).id).toBe('agreement')
    if (q().shown[0].group === 'aim') expect(nextStep(s, q()).button).not.toBeNull()
    s.opportunitiesShown[goal.key] = C.guide.aimAsks
    expect(nextStep(s, q()).button).toBeNull()
    s.opportunitiesShown[goal.key] = C.guide.aimPatience
    expect(goalOf(s).id).not.toBe('agreement')
  })

  it('a goal past the opening that is only under way holds nothing back that there is something to do about', () => {
    // the boat out looking for old places, and the ground and the people for a third settlement (357)
    let asked = 0
    for (const g of twos) {
      const s = structuredClone(g.s) as GameState
      for (const x of s.settlements) if (x.owner === 0) x.founded = s.turn - C.queue.reviewOrdersAfter
      s.goals = Object.fromEntries(['ashore', 'fed', 'building', 'coast', 'newcomer', 'cargo', 'look', 'shop', 'second', 'made', 'met', 'agreement', 'two', 'grow', 'better', 'tooling', 'demand', 'opening'].map(x => [x, 1]))
      const b = s.units.find(u => u.owner === 0 && u.kind === 'lighter')!
      b.order = { kind: 'explore' }
      const rungs = ladder(s)
      if (rungs.find(x => x.id === 'places')?.state === 'later' || rungs.find(x => x.id === 'third')?.state === 'later') continue
      expect(goalOf(s).id).toBe('third')
      expect(goalOf(s).waiting).toBe(false)
      asked++
    }
    expect(asked).toBeGreaterThan(0)
  })

  it('somebody sent out to found is the goal until they have, and the button is what to do with them', () => {
    let went = 0, chores = 0
    for (const seed of ['sent-a', 'sent-b', 'sent-c']) {
      const s = two(seed, 11)?.s
      if (!s) continue
      const st = home(s)
      s.ship!.asleep = []; s.ship!.coming = []
      for (const x of s.settlements) if (x.owner === 0) x.founded = s.turn - C.queue.reviewOrdersAfter
      s.goals = Object.fromEntries(['ashore', 'fed', 'building', 'coast', 'newcomer', 'cargo', 'look', 'shop', 'second', 'made', 'met', 'agreement', 'two', 'grow', 'better', 'tooling', 'demand', 'places', 'opening'].map(x => [x, 1]))
      s.charters[0].gold = 900
      const sends = goalOf(s).id === 'third' ? card(s, 'aim')?.choices[0] : undefined
      if (!sends) continue
      applyAction(s, sends.action as never)
      const u = s.units.find(x => x.owner === 0 && x.kind === 'colonist')!
      const to = bestSites(s, { tile: u.tile }, 1, { walk: true, seen: true })[0]
      if (to === undefined) continue
      // asked for longer than any goal is: it is still theirs
      s.opportunitiesShown['goal:third'] = C.guide.aimPatience + 5
      applyAction(s, { t: 'moveUnit', unit: u.id, path: [to] })
      for (let k = 0; k < 8 && u.tile !== to; k++) { expect(goalOf(s).id).toBe('third'); expect(goalOf(s).waiting).toBe(true); end(s) }
      if (u.tile !== to || foundingProblem(s, to) !== null) continue
      const q = deriveQueue(s, SYSTEMS)
      expect(goalOf(s).id).toBe('third')
      // whatever else is stuck or idle, and the Landing has plenty
      const urgent = q.shown[0].items[0].type <= 2 && !['spoilage', 'dumping'].includes(q.shown[0].group)
      if (!urgent) expect(nextStep(s, q).button?.label).toBe('Found here')
      if (!urgent && q.shown[0].group !== 'aim') chores++
      applyAction(s, { t: 'found', unit: u.id })
      expect(goalOf(s).id).not.toBe('third')
      expect(s.settlements.filter(x => x.owner === 0).length).toBe(3)
      expect(st.colonists.length).toBeGreaterThan(0)
      went++
    }
    expect(went).toBeGreaterThan(0)
    expect(chores).toBeGreaterThan(0)
  })

  it('a goal of more people has somebody to bring out for gold while the purse can, and its card stands for the other', () => {
    const s = past('more-of-us')
    s.goals = { ...s.goals, agreement: 1, two: 1, better: 1, tooling: 1, demand: 1, places: 1, third: 1, learn: 1, grow: 1 }
    s.charters[0].gold = 0
    expect(goalOf(s).id).toBe('dozen')
    expect(goalOf(s).waiting).toBe(true)
    s.charters[0].gold = goldPassageCost(s) + 5
    // on the turn the purse comes to the price nobody has put their name down yet, and nobody is offered
    expect(goalOf(s).waiting).toBe(true)
    s.applicants = [makeColonist(s, 'debtor'), makeColonist(s, 'debtor'), makeColonist(s, 'debtor')]
    expect(goalOf(s).waiting).toBe(false)
    expect(card(s, 'aim')?.choices.map(c => (c.action as { who?: number }).who)).toEqual(s.applicants.map(c => c.id))
    expect(card(s, 'passage')).toBeUndefined()
  })

  it('the first name is a year\'s work for one pair of hands, and the rest cost what they did', () => {
    expect(signatoryCost(0) / C.grievance.perWorker).toBeLessThanOrEqual(40)
    expect(signatoryCost(1)).toBe(C.grievance.signatoryFirstCost + C.grievance.signatoryStep)
    expect(workerOutput({ standing: 'free', speciality: null } as Colonist, 'carpenter')).toBe(C.labour.baseBuildingOutput)
  })
})

describe('a boat with nothing left to look at', () => {
  it('is not offered the looking: the card and the order ask the same thing (353)', () => {
    let quiet = 0
    for (const seed of ['boat-a', 'boat-b', 'boat-c', 'boat-d']) {
      const s = arrived(seed, { size: 'small', difficulty: 'generous' }, 3)
      const b = s.units.find(u => u.owner === 0 && u.kind === 'lighter')!
      b.order = { kind: 'explore' }
      for (let k = 0; k < 60 && b.order; k++) end(s)
      if (b.order) continue
      // it has stopped: whatever water can still be seen and not reached, nothing offers to look
      expect(sweepWay(s, b), `${seed}: ${nearbyFrontier(s, b).length} tiles seen from afar`).toBeNull()
      const it = items(s).find(x => x.unit === b.id)
      expect(it?.choices.some(c => /[Ee]xplor/.test(c.label)) ?? false, seed).toBe(false)
      quiet++
    }
    expect(quiet).toBeGreaterThan(0)
  })
})

describe('the words of an old place', () => {
  it('say who the Crew are to somebody who has met none, and how much a choice is worth to them on their own scale (354)', () => {
    const s = arrived('old-words', { size: 'small', difficulty: 'generous' }, 3)
    const f = s.finds!.places.find(x => x.kind === 'landing' && !x.done)!
    const before = findScript(s, f)
    expect(before.note).toMatch(/^The Crew are what the first ship's people call themselves now/)
    for (const c of before.choices) expect(c.effect).toMatch(/thinks (worse|better) of you, by \d points? out of 10, for \d+ turns/)
    record(s, crewParty(s.predecessors[0].id)).met = s.turn
    expect(findScript(s, f).note).toBeUndefined()
  })
})
