// What is not working, and what is going to waste (src/sim/problems.ts, DECISIONS.md 192). Each
// problem is made to happen in a real game, its card is found in the queue, its fix is taken, and the
// card is gone at once. Then every fix offered on a messy state is checked to be a legal action.

import { describe, it, expect } from 'vitest'
import { applyAction, fixAll } from '../src/sim/actions'
import { deriveQueue, bulkFix } from '../src/sim/queue'
import { SYSTEMS } from '../src/sim/systems'
import { C } from '../src/sim/constants'
import { syncWorkedTiles, foundSettlement, foundingProblem, storageCapacity } from '../src/sim/settlement'
import { workableTiles, tileYield, defaultJob, foodBalance, makeColonist, clerksRequired } from '../src/sim/labour'
import { recompute } from '../src/sim/market'
import { allProblems } from '../src/sim/problems'
import { makeUnit } from '../src/sim/units'
import type { GameState, Settlement, TileGood, QueueItem, QueueGroup, QueueType, Job } from '../src/sim/state'
import { dist } from '../src/sim/worldgen'
import { arrived, acquainted } from './helpers'

function landing(seed: string): { s: GameState; st: Settlement } {
  const s = arrived(seed, { size: 'small', difficulty: 'standard' }, 3)
  return { s, st: s.settlements.find(x => x.owner === 0)! }
}

/** Every item in the queue, shown or folded. */
function items(s: GameState): QueueItem[] {
  const q = deriveQueue(s, SYSTEMS)
  return [...q.shown, ...q.folded].flatMap(g => g.items)
}
function card(s: GameState, group: string, settlement?: number): QueueItem | undefined {
  return items(s).find(it => it.group === group && (settlement === undefined || it.settlement === settlement))
}

/** The best free tile here for a good, or null. */
function freeTile(s: GameState, st: Settlement, good: TileGood): number | null {
  let best: number | null = null, bestV = 0
  for (const t of workableTiles(s, st)) {
    if (st.colonists.some(c => c.job.kind === 'tile' && c.job.tile === t)) continue
    const v = tileYield(s, t, good, null)
    if (v > bestV) { bestV = v; best = t }
  }
  return best
}

/** Every workable tile worked: a colonist on each free one, on whatever it yields most of. */
function fillTheGround(s: GameState, st: Settlement) {
  for (const t of workableTiles(s, st)) {
    if (st.colonists.some(c => c.job.kind === 'tile' && c.job.tile === t)) continue
    const tile = s.world.tiles[t]
    if (tile.worked !== null && tile.worked !== st.id) continue
    let good: TileGood | null = null, best = 0
    for (const g of ['food', 'timber', 'ore', 'flax', 'hemp', 'madder', 'bloom', 'horses'] as TileGood[]) { const v = tileYield(s, t, g, null); if (v > best) { best = v; good = g } }
    if (!good) continue
    st.colonists.push({ ...makeColonist(s, 'debtor'), job: { kind: 'tile', tile: t, good } })
    syncWorkedTiles(s)
  }
  expect(defaultJob(s, { ...st, buildings: { ...st.buildings, carpenter: 0, linenWorks: 0, smelter: 0, toolworks: 0, armoury: 0, ropeWorks: 0, dyeWorks: 0, still: 0, finishing: 0 } }).kind).toBe('idle')
}

/** Everyone on the land: enough on food to eat, the rest on timber where there is forest. */
function everyoneOnTheLand(s: GameState, st: Settlement) {
  for (const c of st.colonists) c.job = { kind: 'idle' }
  syncWorkedTiles(s)
  for (const c of st.colonists) {
    const fed = foodBalance(s, st) >= C.labour.eats
    const good: TileGood = fed ? 'timber' : 'food'
    const t = freeTile(s, st, good) ?? freeTile(s, st, 'food')
    if (t === null) continue
    c.job = { kind: 'tile', tile: t, good: freeTile(s, st, good) === t ? good : 'food' }
    syncWorkedTiles(s)
  }
}

describe('a building that gets nothing to rise with is never silent', () => {
  it('the owner\'s palisade: timber sold, nobody making frame, and the fix puts someone in the shop', () => {
    const { s, st } = landing('problems-palisade')
    everyoneOnTheLand(s, st)
    st.building = null
    st.buildQueue = [{ line: 'works', tier: 1 }]
    st.frame = 0
    st.stock.timber = 60
    expect(st.colonists.some(c => c.job.kind === 'building' && c.job.line === 'carpenter')).toBe(false)
    applyAction(s, { t: 'endTurn' })
    applyAction(s, { t: 'endTurn' })
    const it = card(s, 'buildStalled', st.id)
    expect(it, 'a stalled palisade has its card').toBeDefined()
    expect(it!.title).toMatch(/palisade at .* is getting no frame/)
    expect(it!.body).toMatch(/Nobody works the carpenter's shop/)
    expect(it!.choices[0].label).toMatch(/^Put \w+ in the carpenter's shop$/)
    // the fix is one tap, and the card goes the moment it is taken
    applyAction(s, it!.choices[0].action as never)
    expect(st.colonists.some(c => c.job.kind === 'building' && c.job.line === 'carpenter')).toBe(true)
    expect(card(s, 'buildStalled', st.id)).toBeUndefined()
    // what has gone into the building and what is held, read fresh after each turn
    const frameIn = (x: Settlement) => (x.building?.frame ?? 0) + x.frame
    const before = frameIn(st)
    applyAction(s, { t: 'endTurn' })
    expect(frameIn(st)).toBeGreaterThan(before)
  })

  it('when the orders dump the timber a waiting build needs, the dumping card offers the shop first', () => {
    const { s, st } = landing('problems-dumping')
    everyoneOnTheLand(s, st)
    st.building = null
    st.buildQueue = [{ line: 'works', tier: 1 }]
    st.frame = 0
    // a granary, so the store has room to hold the timber the orders sell (a full store's selling is
    // its overflow, and is not dumping: below)
    st.buildings.storage = 1
    st.stock.timber = 40
    // (by a rule of timber's own: the general rule keeps back what the building needs, decision 336)
    applyAction(s, { t: 'setGoodRule', settlement: st.id, good: 'timber', rule: { threshold: 5, destination: { kind: 'consign' } } })
    // the Company's table as a long run of automatic timber sales leaves it
    const e = s.market.tables[0].timber
    e.baseline = 4; e.pressure = 400; e.autoPressure = 400
    recompute(e, 'timber')
    const it = card(s, 'dumping')
    expect(it).toBeDefined()
    expect(it!.body).toMatch(/Nobody at .* works the carpenter's shop/)
    expect(it!.choices[0].label).toMatch(/^Put \w+ in the carpenter's shop$/)
    expect(it!.choices[1].label).toMatch(/Hold timber everywhere/)
    // holding it everywhere ends the selling, and the card goes at once, before the price mends
    applyAction(s, it!.choices[1].action as never)
    expect(e.price).toBeLessThan(e.baseline)
    expect(card(s, 'dumping')).toBeUndefined()
  })

  it('a store full of a good: the dumping card offers selling only what would spoil, which is not dumping', () => {
    const { s, st } = landing('problems-full-store')
    st.stock.timber = C.buildings.storage[st.buildings.storage] + 30
    applyAction(s, { t: 'setStandingOrder', settlement: st.id, rule: 'surplus', value: { threshold: 5, destination: { kind: 'consign' } } })
    const e = s.market.tables[0].timber
    e.baseline = 4; e.pressure = 400; e.autoPressure = 400
    recompute(e, 'timber')
    const it = card(s, 'dumping')
    expect(it).toBeDefined()
    const only = it!.choices.find(c => /Sell only the timber that would spoil/.test(c.label))
    expect(only).toBeDefined()
    applyAction(s, only!.action as never)
    expect(card(s, 'dumping')).toBeUndefined()
  })

  it('a build that needs tooling nobody makes offers to buy it', () => {
    const { s, st } = landing('problems-tooling')
    st.building = { id: { line: 'storage', tier: 2 }, frame: C.buildings.costs[2]!.frame, tooling: 0 }
    st.stock.tooling = 0
    s.charters[0].gold = 1000
    const it = card(s, 'buildStalled', st.id)
    expect(it).toBeDefined()
    expect(it!.title).toMatch(/getting no tooling/)
    expect(it!.choices[0].label).toMatch(/Buy \d+ tooling/)
    applyAction(s, it!.choices[0].action as never)
    expect(card(s, 'buildStalled', st.id)).toBeUndefined()
  })

  it('a head of the build order that cannot start offers the next one that can', () => {
    const { s, st } = landing('problems-blocked')
    st.building = null
    st.buildQueue = [{ line: 'storage', tier: 3 }, { line: 'works', tier: 1 }]
    const it = card(s, 'buildBlocked', st.id)
    expect(it).toBeDefined()
    expect(it!.choices[0].label).toMatch(/Build the palisade first/)
    applyAction(s, it!.choices[0].action as never)
    expect(st.buildQueue[0].line).toBe('works')
    expect(card(s, 'buildBlocked', st.id)).toBeUndefined()
  })
})

describe('who a new arrival is sent to', () => {
  it('goes to an empty carpenter\'s shop while a build waits, however much timber is held', () => {
    const { s, st } = landing('problems-arrival')
    everyoneOnTheLand(s, st)
    st.building = null
    st.buildQueue = [{ line: 'works', tier: 1 }]
    st.frame = 0
    st.stock.timber = 200
    expect(foodBalance(s, st)).toBeGreaterThanOrEqual(C.labour.eats)
    expect(defaultJob(s, st)).toEqual({ kind: 'building', line: 'carpenter' })
  })
})

describe('people doing less than they could', () => {
  it('someone idle is put to work by the card', () => {
    const { s, st } = landing('problems-idle')
    st.colonists[0].job = { kind: 'idle' }
    syncWorkedTiles(s)
    const it = card(s, 'idle', st.id)
    expect(it).toBeDefined()
    applyAction(s, it!.choices[0].action as never)
    expect(card(s, 'idle', st.id)).toBeUndefined()
  })

  it('with no ground free, Put them to work names the workshop that has work and puts them there', () => {
    // the follower's first world (DECISIONS.md 194): every tile worked, an empty linen shop, flax
    // held, and a Put them to work that put nobody to work, 474 times
    const { s, st } = landing('problems-no-ground')
    fillTheGround(s, st)
    st.buildings.linenWorks = 1
    st.stock.flax = 60
    st.foodStore = 300
    st.colonists.push({ ...makeColonist(s, 'debtor'), job: { kind: 'idle' } })
    while (st.colonists.filter(c => c.job.kind === 'idle').length <= clerksRequired(st.colonists.length)) st.colonists.push({ ...makeColonist(s, 'debtor'), job: { kind: 'idle' } })
    const it = card(s, 'idle', st.id)
    expect(it).toBeDefined()
    expect(it!.body).toMatch(/work in the linen shop/)
    expect(it!.choices[0].label).toMatch(/in the linen shop|Put them to work/)
    applyAction(s, it!.choices[0].action as never)
    expect(st.colonists.some(c => c.job.kind === 'building' && c.job.line === 'linenWorks')).toBe(true)
    expect(card(s, 'idle', st.id)?.body ?? '').not.toBe(it!.body)
  })

  it('with nowhere to put them, the idle card offers no button that does nothing', () => {
    const { s, st } = landing('problems-nowhere')
    fillTheGround(s, st)
    st.foodStore = 300
    for (const g of ['flax', 'hemp', 'ore', 'metal', 'madder', 'bloom', 'attar', 'timber'] as const) st.stock[g] = 0
    while (st.colonists.filter(c => c.job.kind === 'idle').length <= clerksRequired(st.colonists.length)) st.colonists.push({ ...makeColonist(s, 'debtor'), job: { kind: 'idle' } })
    const it = card(s, 'idle', st.id)
    expect(it).toBeDefined()
    expect(it!.body).toMatch(/No ground is left to work/)
    for (const ch of it!.choices) {
      const copy = structuredClone(s)
      applyAction(copy, ch.action as never)
      expect(card(copy, 'idle', st.id)?.body, ch.label).not.toBe(it!.body)
    }
  })

  it('someone in a building with nothing to work is found other work', () => {
    const { s, st } = landing('problems-wasted')
    st.buildings.smelter = 1
    st.stock.ore = 0
    st.colonists[0].job = { kind: 'building', line: 'smelter' }
    syncWorkedTiles(s)
    const it = card(s, 'workerWasted', st.id)
    expect(it).toBeDefined()
    expect(it!.body).toMatch(/smelter has no ore/)
    applyAction(s, it!.choices[0].action as never)
    expect(st.colonists[0].job).not.toEqual({ kind: 'building', line: 'smelter' })
    expect(card(s, 'workerWasted', st.id)).toBeUndefined()
  })

  it('a master away from their trade is sent back to it', () => {
    const { s, st } = landing('problems-master')
    everyoneOnTheLand(s, st)
    // a master of a good there is free ground for, gathering grievance in the meeting house instead
    const trade = (['ore', 'flax', 'hemp', 'horses', 'timber', 'food'] as TileGood[]).find(g => freeTile(s, st, g) !== null)
    expect(trade).toBeDefined()
    const c = st.colonists.find(x => !(x.job.kind === 'tile' && x.job.good === 'food')) ?? st.colonists[st.colonists.length - 1]
    c.standing = 'master'; c.speciality = trade!
    c.job = { kind: 'building', line: 'meeting' }
    syncWorkedTiles(s)
    st.foodStore = 200
    const it = card(s, 'masterMisplaced', st.id)
    expect(it).toBeDefined()
    applyAction(s, it!.choices[0].action as never)
    const job = c.job as Job
    expect(job.kind === 'tile' && job.good === trade).toBe(true)
    expect(card(s, 'masterMisplaced', st.id)).toBeUndefined()
  })
})

describe('losses this turn', () => {
  it('goods that will spoil are named before they do, and consigning them clears the card', () => {
    const { s, st } = landing('problems-spoil')
    applyAction(s, { t: 'setStandingOrder', settlement: st.id, rule: 'surplus', value: { threshold: 20, destination: { kind: 'hold' } } })
    const cap = C.buildings.storage[st.buildings.storage]
    st.stock.linen = cap + 40
    const it = card(s, 'spoilage', st.id)
    expect(it).toBeDefined()
    expect(it!.body).toMatch(/loses \d+ linen/)
    const consign = it!.choices.find(c => /Consign/.test(c.label))
    expect(consign).toBeDefined()
    applyAction(s, consign!.action as never)
    expect(card(s, 'spoilage', st.id)).toBeUndefined()
  })

  it('goods a workshop here could use: the card offers the workshop before consigning them', () => {
    const { s, st } = landing('problems-spoil-workshop')
    applyAction(s, { t: 'setStandingOrder', settlement: st.id, rule: 'surplus', value: { threshold: 20, destination: { kind: 'hold' } } })
    st.buildings.linenWorks = 1
    st.stock.flax = C.buildings.storage[st.buildings.storage] + 30
    st.colonists.push({ ...makeColonist(s, 'debtor'), job: { kind: 'idle' } })
    while (st.colonists.filter(c => c.job.kind === 'idle').length <= clerksRequired(st.colonists.length)) st.colonists.push({ ...makeColonist(s, 'debtor'), job: { kind: 'idle' } })
    st.foodStore = 300
    const it = card(s, 'spoilage', st.id)
    expect(it).toBeDefined()
    expect(it!.choices[0].label).toMatch(/^Put \w+ in the linen shop$/)
    expect(it!.body).toMatch(/Nobody works the linen shop/)
    applyAction(s, it!.choices[0].action as never)
    expect(st.colonists.some(c => c.job.kind === 'building' && c.job.line === 'linenWorks')).toBe(true)
  })

  it('goods spoiling turn after turn: storage comes before consigning by hand again', () => {
    const { s, st } = landing('problems-spoil-lasting')
    applyAction(s, { t: 'setStandingOrder', settlement: st.id, rule: 'surplus', value: { threshold: 20, destination: { kind: 'hold' } } })
    st.stock.linen = C.buildings.storage[st.buildings.storage] + 40
    const first = card(s, 'spoilage', st.id)
    expect(first!.choices[0].label).toMatch(/^Consign/)
    st.conditions['spoilage'] = s.turn - C.problems.storageFirstAfter
    const later = card(s, 'spoilage', st.id)
    expect(later!.choices[0].label).toMatch(/^Build a granary first/)
    applyAction(s, later!.choices[0].action as never)
    // queued: the card no longer offers it, and says it is coming
    const after = card(s, 'spoilage', st.id)
    expect(after!.choices.some(c => /granary/.test(c.label))).toBe(false)
    expect(after!.body).toMatch(/granary is on its way/)
  })

  it('hunger offers to put someone on food', () => {
    const { s, st } = landing('problems-hunger')
    for (const c of st.colonists) c.job = { kind: 'idle' }
    while (foodBalance(s, st) >= 0) st.colonists.push({ ...makeColonist(s, 'debtor'), job: { kind: 'idle' } })
    syncWorkedTiles(s)
    st.foodStore = 0
    const it = card(s, 'hunger', st.id)
    expect(it).toBeDefined()
    expect(it!.choices[0].label).toMatch(/^Put \w+ on food$/)
    const before = foodBalance(s, st)
    applyAction(s, it!.choices[0].action as never)
    expect(foodBalance(s, st)).toBeGreaterThan(before)
  })
})

describe('things set going that do not go', () => {
  it('schooling without a teacher, and a teacher without a pupil', () => {
    const { s, st } = landing('problems-school')
    st.buildings.school = 1
    // someone with nothing to do, who can teach
    st.colonists.push({ ...makeColonist(s, 'contracted'), job: { kind: 'idle' } })
    const pupil = st.colonists.findIndex(c => c.standing === 'debtor')
    expect(pupil).toBeGreaterThanOrEqual(0)
    applyAction(s, { t: 'educate', settlement: st.id, colonist: pupil })
    const stalled = card(s, 'schoolStalled', st.id)
    expect(stalled).toBeDefined()
    applyAction(s, stalled!.choices[0].action as never)
    expect(st.colonists.some(c => c.job.kind === 'building' && c.job.line === 'school')).toBe(true)
    expect(card(s, 'schoolStalled', st.id)).toBeUndefined()
    // the schooling ends; the teacher stays and the card asks who next
    st.education = null
    const idleSchool = card(s, 'schoolIdle', st.id)
    expect(idleSchool).toBeDefined()
    applyAction(s, idleSchool!.choices[0].action as never)
    expect(st.education).not.toBeNull()
  })

  it('an order to ship to a settlement that is gone, and goods the Company will not take', () => {
    const { s, st } = landing('problems-orders')
    applyAction(s, { t: 'setStandingOrder', settlement: st.id, rule: 'surplus', value: { threshold: 20, destination: { kind: 'ship', settlement: 999 } } })
    const gone = card(s, 'orderUnsat', st.id)
    expect(gone).toBeDefined()
    expect(gone!.body).toMatch(/no longer yours/)
    applyAction(s, gone!.choices[0].action as never)
    expect(card(s, 'orderUnsat', st.id)).toBeUndefined()
    applyAction(s, { t: 'setStandingOrder', settlement: st.id, rule: 'surplus', value: { threshold: 20, destination: { kind: 'consign' } } })
    s.company.embargoed = ['linen']
    st.stock.linen = 200
    const embargo = card(s, 'orderUnsat', st.id)
    expect(embargo).toBeDefined()
    expect(embargo!.body).toMatch(/will not take linen/)
    applyAction(s, embargo!.choices[0].action as never)
    expect(card(s, 'orderUnsat', st.id)).toBeUndefined()
  })

  it('an imported machine short of instruments offers to buy them', () => {
    const { s, st } = landing('problems-machine')
    st.buildings.smelter = 3
    st.imported.smelter = { boughtTurn: s.turn, starved: 0 }
    st.stock.instruments = 0
    s.charters[0].gold = 2000
    const it = card(s, 'machineStarved', st.id)
    expect(it).toBeDefined()
    applyAction(s, it!.choices[0].action as never)
    expect(card(s, 'machineStarved', st.id)).toBeUndefined()
  })

  it('an explorer with nothing left to find, and a circuit that carries nothing', () => {
    const { s, st } = landing('problems-units')
    const scout = makeUnit(s, 0, 'colonist', st.tile, makeColonist(s, 'free'))
    scout.order = { kind: 'explore' }
    s.units.push(scout)
    for (const t of s.world.tiles) t.explored = true
    const done = card(s, 'exploreDone')
    expect(done).toBeDefined()
    applyAction(s, done!.choices[0].action as never)
    expect(card(s, 'exploreDone')).toBeUndefined()
    const hauler = makeUnit(s, 0, 'hauler', st.tile, null)
    hauler.order = { kind: 'haul', stops: [{ settlement: st.id, load: { flax: 10 }, unload: {} }], next: 0, risk: 'run', empty: 0 }
    s.units.push(hauler)
    st.stock.flax = 0
    for (let i = 0; i < 3; i++) applyAction(s, { t: 'endTurn' })
    expect(card(s, 'haulEmpty')).toBeDefined()
  })
})

describe('every fix offered is an action that can be taken', () => {
  it('on a messy state, each card names its place and each fix applies cleanly', () => {
    const { s, st } = landing('problems-mess')
    // a second settlement, everyone idle there, a stalled build, spoiling goods, a school, a ship
    // order to nowhere, an embargo, a starved machine
    const spot = s.world.tiles.findIndex((t, i) => t.terrain !== 'water' && t.terrain !== 'mountain' && Math.abs((i % s.world.width) - (st.tile % s.world.width)) === 4 && Math.floor(i / s.world.width) === Math.floor(st.tile / s.world.width))
    if (spot >= 0) {
      const two = foundSettlement(s, spot, 0, [makeColonist(s, 'debtor'), makeColonist(s, 'debtor')])
      two.colonists.forEach(c => { c.job = { kind: 'idle' } })
      two.stock.ore = 500
      two.buildQueue = [{ line: 'works', tier: 1 }]
    }
    everyoneOnTheLand(s, st)
    st.buildQueue = [{ line: 'works', tier: 1 }]
    st.building = null
    st.frame = 0
    st.stock.timber = 300
    st.buildings.school = 1
    st.buildings.smelter = 3
    st.imported.smelter = { boughtTurn: s.turn, starved: 0 }
    s.company.embargoed = ['ore']
    s.charters[0].gold = 3000
    applyAction(s, { t: 'endTurn' })
    const problems = allProblems(s)
    expect(problems.length).toBeGreaterThan(3)
    for (const p of problems) {
      expect(p.title.length, p.key).toBeGreaterThan(0)
      expect(p.body.length, p.key).toBeGreaterThan(0)
      expect([1, 3, 4]).toContain(p.type)
      expect(p.settlement !== undefined || p.unit !== undefined || p.group === 'dumping', p.key).toBe(true)
      for (const ch of p.choices) {
        const copy = structuredClone(s)
        expect(() => applyAction(copy, ch.action as never), `${p.key}: ${ch.label}`).not.toThrow()
        // and it changes something: the card goes, or says something else, or offers something else
        const again = allProblems(copy).find(x => x.key === p.key)
        const same = again && again.body === p.body && again.choices[0]?.label === p.choices[0]?.label
        expect(same, `${p.key}: ${ch.label} left its card as it was`).toBeFalsy()
      }
    }
  })
})

describe('a stall nothing can help', () => {
  it('can be left for now, and is forgotten once it is over', () => {
    const { s, st } = landing('leave-stall')
    applyAction(s, { t: 'leaveStall', settlement: st.id })
    expect(st.conditions['stallLeft']).toBe(s.turn)
    // nothing going up, so nothing stalled: the mark goes at the turn's end, and the next stall is asked about
    st.building = null
    st.buildQueue = []
    applyAction(s, { t: 'endTurn' })
    expect(st.conditions['stallLeft']).toBeUndefined()
  })
})

describe('a whole group done in one tap', () => {
  const item = (key: string, type: QueueType, label?: string, t = 'setUnitOrder'): QueueItem =>
    ({ key, group: 'g', type, title: key, body: '', magnitude: 1, since: 0, choices: label ? [{ label, action: { t } }] : [] })
  const group = (type: QueueType, its: QueueItem[]): QueueGroup => ({ group: 'g', type, title: '', body: '', items: its, rank: 0, since: 0 })

  it('says the fix where every card shares it, Fix all where they differ, and only for what is wrong', () => {
    expect(bulkFix(group(4, [item('a', 4, 'Wait here'), item('b', 4, 'Wait here')]))?.label).toBe('Wait here, all 2')
    expect(bulkFix(group(3, [item('a', 3, 'Put them in the linen shop'), item('b', 3, 'Ship timber here')]))?.label).toBe('Fix all 2')
    expect(bulkFix(group(5, [item('a', 5, 'Queue it'), item('b', 5, 'Queue it')]))?.label).toBe('Queue it, all 2')
    // a chance, or anything the Company asks, is taken in bulk only where every card offers the same
    expect(bulkFix(group(5, [item('a', 5, 'Send someone out'), item('b', 5, 'Send someone out to look')]))).toBeNull()
    // a founding is a choice of ground, made card by card, and a card with no fix is left as it is
    expect(bulkFix(group(4, [item('a', 4, 'Found here', 'found'), item('b', 4, 'Wait here'), item('c', 4)]))).toBeNull()
    expect(bulkFix(group(4, [item('a', 4, 'Found here', 'found'), item('b', 4, 'Wait here'), item('c', 4, 'Wait here')]))?.keys).toEqual(['b', 'c'])
  })

  it('units waiting are all told to wait in one tap, and a colonist on open ground is left to choose', () => {
    const { s, st } = landing('bulk-units')
    const w = s.world.width
    for (let i = 0; i < 3; i++) s.units.push(makeUnit(s, 0, 'hauler', st.tile, null))
    const ground = s.world.tiles.findIndex((t, i) => t.explored && t.terrain !== 'water' && dist(w, i, st.tile) >= C.founding.spacing && foundingProblem(s, i) === null)
    expect(ground).toBeGreaterThanOrEqual(0)
    const walker = makeUnit(s, 0, 'colonist', ground, makeColonist(s, 'free'))
    s.units.push(walker)
    const waiting = [...deriveQueue(s, SYSTEMS).shown, ...deriveQueue(s, SYSTEMS).folded].find(g => g.group === 'unitIdle')!
    expect(waiting.body).toMatch(/one tap/)
    const bulk = bulkFix(waiting)!
    expect(bulk).not.toBeNull()
    expect(bulk.keys).not.toContain(`unitIdle:${walker.id}`)
    const taken = fixAll(s, bulk.keys)
    expect(taken.length).toBe(bulk.keys.length)
    expect(taken.every(a => a.t === 'setUnitOrder')).toBe(true)
    const left = items(s).filter(it => it.group === 'unitIdle')
    expect(left.map(it => it.key)).toEqual([`unitIdle:${walker.id}`])
    expect(left[0].choices[0].label).toBe('Found here')
  })

  it('on a messy turn, every card a group\'s one tap takes is done or changed by it', () => {
    const { s, st } = landing('problems-mess')
    const spot = s.world.tiles.findIndex((t, i) => t.terrain !== 'water' && t.terrain !== 'mountain' && Math.abs((i % s.world.width) - (st.tile % s.world.width)) === 4 && Math.floor(i / s.world.width) === Math.floor(st.tile / s.world.width))
    expect(spot).toBeGreaterThanOrEqual(0)
    const two = foundSettlement(s, spot, 0, [makeColonist(s, 'debtor'), makeColonist(s, 'debtor')])
    for (const x of [st, two]) {
      while (x.colonists.length < 6) x.colonists.push(makeColonist(s, 'debtor'))
      x.colonists.forEach(c => { c.job = { kind: 'idle' } })
      x.buildQueue = []
      x.building = null
      x.stock.flax = storageCapacity(x) + 40
    }
    syncWorkedTiles(s)
    applyAction(s, { t: 'endTurn' })
    const q = deriveQueue(s, SYSTEMS)
    const groups = [...q.shown, ...q.folded].filter(g => bulkFix(g))
    expect(groups.length).toBeGreaterThan(0)
    for (const g of groups) {
      const copy = structuredClone(s)
      const bulk = bulkFix(g)!
      const before = new Map(g.items.map(it => [it.key, it]))
      expect(fixAll(copy, bulk.keys).length, g.group).toBeGreaterThan(0)
      for (const key of bulk.keys) {
        const again = items(copy).find(it => it.key === key)
        const was = before.get(key)!
        const same = again && again.body === was.body && again.choices[0]?.label === was.choices[0]?.label
        expect(same, `${g.group}: ${key} left as it was`).toBeFalsy()
      }
    }
  })
})

describe('a ship exploring nearby', () => {
  it('sweeps the water near home, nearest first, keeps within reach of home, and stops when it is all seen', () => {
    const { s, st } = landing('explore-near')
    const w = s.world.width
    const boat = s.units.find(u => u.owner === 0 && u.kind === 'lighter')!
    expect(boat).toBeDefined()
    // the boat waits its turn behind the first building, and then the goal's own card speaks for it
    // (DECISIONS.md 290): its own card is back once the boat has been given an order and let go again
    expect(items(s).some(it => it.key === `unitIdle:${boat.id}`)).toBe(false)
    applyAction(s, items(s).find(it => it.key === 'goal:building')!.choices[0].action as never)
    const coast = items(s).find(it => it.key === 'goal:coast')!
    expect(coast.unit).toBe(boat.id)
    expect(coast.choices[0]).toMatchObject({ label: 'Send the boat exploring', action: { t: 'setUnitOrder', unit: boat.id, order: { kind: 'explore' } } })
    const near = () => s.world.tiles.filter((t, i) => t.explored && dist(w, i, st.tile) <= C.orders.exploreNearRange).length
    const before = near()
    applyAction(s, { t: 'setUnitOrder', unit: boat.id, order: { kind: 'explore' } })
    let ended = -1
    for (let i = 0; i < 80 && ended < 0; i++) {
      applyAction(s, { t: 'endTurn' })
      // never further from home than the reach, and the sight beyond it
      expect(dist(w, boat.tile, st.tile)).toBeLessThanOrEqual(C.orders.exploreNearRange)
      if (!boat.order) ended = i
    }
    expect(near()).toBeGreaterThan(before + 20)
    // it stopped by itself, with nothing near home it could still see from the water
    expect(ended).toBeGreaterThanOrEqual(0)
    expect(items(s).find(it => it.key === `unitIdle:${boat.id}`)?.choices.map(c => c.label)).not.toContain('Explore nearby')
  })
})

describe('what was agreed at the table going unfilled', () => {
  // build brief "diplomacy and conquest" section 7: three turns unfilled is a card with its fix, the
  // fourth a break. The whole course of it is in tests/table.test.ts; this is the card and its fix
  it('a standing purchase three turns short is a card; its fix sends a turn of it, and the card goes', () => {
    const s = acquainted('contract-card')
    const st = s.settlements.find(x => x.owner === 0)!
    s.charters[0].gold = 300
    st.stock.linen = 10
    applyAction(s, { t: 'propose', party: 'charter:2', deal: { give: [{ kind: 'purchase', good: 'linen', amount: 10, price: s.market.tables[0].linen.price }], ask: [], both: [] } })
    const a = s.diplomacy!.agreements.find(x => x.term === 'purchase')!
    expect(card(s, 'contract')).toBeUndefined()
    a.missed = C.diplomacy.table.missedCard
    const c = card(s, 'contract')!
    expect(c.type).toBe(3)
    expect(c.party).toBe('charter:2')
    // the stores hold a turn of it, kept or not: the fix sends that
    expect(c.choices[0].label).toBe('Send 10 linen')
    const gold = s.charters[0].gold
    applyAction(s, c.choices[0].action as never)
    expect(st.stock.linen).toBe(0)
    expect(s.charters[0].gold).toBe(gold + 10 * a.price!)
    expect(a.missed).toBe(0)
    expect(card(s, 'contract')).toBeUndefined()
  })

  it('a price kept up at a rival\'s asking: spoilage of that good offers no sale that would be refused', () => {
    const { s, st } = landing('floor-spoil')
    s.diplomacy!.parties['charter:2'] = { ...s.diplomacy!.parties['charter:2'], sighted: 1, at: st.tile, met: 1, answer: 0, lines: [], wear: {}, marks: {}, gifts: [], warned: null, told: [], agent: null, raiderSeen: null, offers: 0, plan: null, maps: 0, pulled: null }
    s.diplomacy!.agreements.push({ id: 99, party: 'charter:2', term: 'floor', since: s.turn, until: s.turn + 12, by: 'you', good: 'horses', price: s.market.tables[0].horses.price })
    st.stock.horses = storageCapacity(st) + 9
    const c = card(s, 'spoilage', st.id)
    // every fix on the card, if there is a card, is an action the game takes
    for (const ch of c?.choices ?? []) {
      expect((ch.action as { t: string; good?: string }).t === 'consign' && (ch.action as { good?: string }).good === 'horses').toBe(false)
      const t = structuredClone(s)
      expect(() => applyAction(t, ch.action as never)).not.toThrow()
    }
  })
})

describe('what a war leaves not working', () => {
  it('a kept settlement with no garrison is a card that counts the turns, and raising militia there ends it; a settlement let go stands empty until someone is sent', async () => {
    const { settlementFalls } = await import('../src/sim/war')
    const { makeContext } = await import('../src/sim/turn')
    const { neighbours8, isLand } = await import('../src/sim/worldgen')
    for (const choice of ['keep', 'free'] as const) {
      const s = acquainted(`war-problems-${choice}`)
      const theirs = s.settlements.find(x => x.owner === 3)!
      theirs.abstractPop = 6
      // a second for them, so the first is not their last: found by hand three tiles off
      const beside = neighbours8(s.world.width, s.world.height, theirs.tile).find(n => isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain')!
      const u = makeUnit(s, 0, 'militia', beside, makeColonist(s, 'free'))
      u.order = { kind: 'reserve' }
      s.units.push(u)
      settlementFalls(s, theirs, 0, makeContext(s), u)
      expect(card(s, 'fall')?.choices.map(c => c.label)).toEqual(['Keep them', 'Let them go', 'Hold it for the peace'])
      applyAction(s, { t: 'fall', settlement: theirs.id, choice })
      expect(card(s, 'fall')).toBeUndefined()
      if (choice === 'keep') {
        expect(card(s, 'garrison')).toBeUndefined()
        s.units = s.units.filter(x => x !== u)
        const c = card(s, 'garrison', theirs.id)!
        expect(c.type).toBe(1)
        expect(c.title).toBe(`${theirs.name} has no garrison`)
        expect(c.choices).toEqual([])
        theirs.stock.arms = C.military.units.militia.arms
        const fix = card(s, 'garrison', theirs.id)!.choices[0]
        expect(fix.label).toBe('Raise militia here')
        applyAction(s, fix.action as never)
        expect(card(s, 'garrison')).toBeUndefined()
      } else {
        const home = s.settlements.find(x => x.owner === 0 && x.tile === s.charters[0].landing)!
        while (home.colonists.length < C.founding.fromPeople) home.colonists.push(makeColonist(s, 'free'))
        const c = card(s, 'empty', theirs.id)!
        expect(c.type).toBe(4)
        expect(c.choices[0].label).toBe(`Send ${home.name}'s next here`)
        applyAction(s, c.choices[0].action as never)
        expect(card(s, 'empty')).toBeUndefined()
      }
      // every fix on every card is still an action the game takes
      for (const it of items(s)) for (const ch of it.choices) { const t = structuredClone(s); expect(() => applyAction(t, ch.action as never), `${it.key}: ${ch.label}`).not.toThrow() }
    }
  })
})

describe('what the declaration leaves not working', () => {
  it('once the charter is torn up, a kept settlement with no garrison is a card that says its gates would open to a wave, and raising militia there ends it', async () => {
    const { settlementFalls } = await import('../src/sim/war')
    const { makeContext } = await import('../src/sim/turn')
    const { neighbours8, isLand } = await import('../src/sim/worldgen')
    const s = acquainted('gates-problem')
    const theirs = s.settlements.find(x => x.owner === 3)!
    theirs.abstractPop = 6
    const beside = neighbours8(s.world.width, s.world.height, theirs.tile).find(n => isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain')!
    const u = makeUnit(s, 0, 'militia', beside, makeColonist(s, 'free'))
    u.order = { kind: 'reserve' }
    s.units.push(u)
    settlementFalls(s, theirs, 0, makeContext(s), u)
    applyAction(s, { t: 'fall', settlement: theirs.id, choice: 'keep' })
    s.units = s.units.filter(x => x !== u)
    expect(card(s, 'garrison', theirs.id)!.title).toBe(`${theirs.name} has no garrison`)
    for (const st of s.settlements) if (st.owner === 0) st.resolve = 1
    applyAction(s, { t: 'declare' })
    const c = card(s, 'garrison', theirs.id)!
    expect(c.type).toBe(1)
    expect(c.title).toBe(`${theirs.name} would open its gates`)
    expect(c.short).toBe('Gates would open')
    expect(c.body).toMatch(/If a wave of the Company's comes ashore within 6 tiles while it stands like this, the gates open and the Company takes it without a fight\./)
    expect(c.choices).toEqual([])
    theirs.stock.arms = C.military.units.militia.arms
    const fix = card(s, 'garrison', theirs.id)!.choices[0]
    expect(fix.label).toBe('Raise militia here')
    applyAction(s, fix.action as never)
    expect(card(s, 'garrison')).toBeUndefined()
  })
})

describe('what the Crew leave not working', () => {
  it('ground a hostile settlement rides against is a card, and raising militia there ends it; a warden unpaid is a card until the store can pay', async () => {
    const { neighbours8, isLand } = await import('../src/sim/worldgen')
    const { remember, crewParty, inForce } = await import('../src/sim/ledger')
    const { ashore, meet } = await import('./helpers')
    const s = ashore('crew-problems')
    const w = s.world.width
    const home = s.settlements.find(x => x.owner === 0)!
    // the settlement of the Crew farthest from home, so nothing else of the player's is near it
    const p = s.predecessors.slice().sort((a, b) => dist(w, b.tile, home.tile) - dist(w, a.tile, home.tile))[0]
    meet(s, crewParty(p.id), 1)
    p.alarm = 0
    const land = (i: number) => neighbours8(w, s.world.height, i).filter(n => isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain')
    const site = s.world.tiles.map((_, i) => i).find(i => dist(w, i, p.tile) === 3 && foundingProblem(s, i) === null && land(i).length >= 4)!
    const st = foundSettlement(s, site, 0, [makeColonist(s, 'free'), makeColonist(s, 'free'), makeColonist(s, 'free')], 'Outpost')
    const tile = workableTiles(s, st).find(t => t !== st.tile && dist(w, t, p.tile) <= C.crew.outlying.reach && isLand(s.world.tiles[t]))!
    for (const c of st.colonists) c.job = { kind: 'idle' }
    st.colonists[0].job = { kind: 'tile', tile, good: 'food' }
    syncWorkedTiles(s)
    // wary, they leave it alone and nothing is said
    expect(card(s, 'riders')).toBeUndefined()
    remember(s, crewParty(p.id), 'test', 'Something unforgivable', -9, 400)
    const c = card(s, 'riders', st.id)!
    expect(c.type).toBe(1)
    expect(c.title).toBe(`Outpost's ground lies open to ${p.name}`)
    expect(c.choices).toEqual([])
    expect(c.body).toMatch(/Bring an armed unit in/)
    st.stock.arms = C.military.units.militia.arms
    const fix = card(s, 'riders', st.id)!.choices[0]
    expect(fix.label).toBe('Raise militia here')
    applyAction(s, fix.action as never)
    expect(card(s, 'riders')).toBeUndefined()
    // a warden posted for their crop, and a store with none of it
    s.diplomacy!.parties[crewParty(p.id)].lines = []
    remember(s, crewParty(p.id), 'test', 'A good year', 4, 400)
    s.units = s.units.filter(u => u.tile !== st.tile)
    st.stock[p.teaches] = 0
    applyAction(s, { t: 'protection', crew: p.id, settlement: st.id })
    expect(card(s, 'wardenUnpaid')).toBeUndefined()
    applyAction(s, { t: 'endTurn' })
    expect(inForce(s, crewParty(p.id), 'protection')!.missed).toBe(1)
    const unpaid = card(s, 'wardenUnpaid', st.id)!
    expect(unpaid.type).toBe(3)
    expect(unpaid.title).toBe('The warden at Outpost has not been paid')
    // every fix it offers is an action the game takes, and once the store holds a turn of it the card is quiet
    for (const ch of unpaid.choices) { const t = structuredClone(s); expect(() => applyAction(t, ch.action as never), ch.label).not.toThrow(); expect(card(t, 'wardenUnpaid')).toBeUndefined() }
    st.stock[p.teaches] = C.predecessors.storePerTurn
    expect(card(s, 'wardenUnpaid')).toBeUndefined()
  })
})

// The first forty turns build (docs/builds/first-forty-turns.md, DECISIONS.md 290 to 298): the
// checks it added, and the advice that undid itself mended.
describe('advice that is still right a few turns later', () => {
  it('frame nothing is asking for is said, and its fix finds the carpenters other work', () => {
    const { s, st } = landing('problems-frame-idle')
    // the people begin in the shop; left there with nothing chosen and frame enough for anything, they waste their work
    expect(st.colonists.some(c => c.job.kind === 'building' && c.job.line === 'carpenter')).toBe(true)
    st.buildQueue = []
    st.building = null
    st.conditions['built'] = s.turn
    st.stock.timber = 30
    st.frame = C.buildings.costs[1]!.frame - 1
    expect(card(s, 'workerWasted', st.id)).toBeUndefined()
    st.frame = C.buildings.costs[1]!.frame
    const it = card(s, 'workerWasted', st.id)!
    expect(it.body).toMatch(/makes frame nothing is asking for/)
    expect(it.choices.length).toBeGreaterThan(0)
    applyAction(s, it.choices[0].action as never)
    expect(st.colonists.some(c => c.job.kind === 'building' && c.job.line === 'carpenter')).toBe(false)
    expect(card(s, 'workerWasted', st.id)).toBeUndefined()
    // with something to build, frame is asked for again and nothing is said
    st.colonists[0].job = { kind: 'building', line: 'carpenter' }
    syncWorkedTiles(s)
    applyAction(s, { t: 'setBuildOrder', settlement: st.id, queue: [{ line: 'storage', tier: 1 }] })
    st.frame = 0
    expect(card(s, 'workerWasted', st.id)).toBeUndefined()
  })

  it('a workshop is not staffed by the one who grows what it works where that would leave it nothing in a few turns', () => {
    const { s, st } = landing('problems-dye-loop')
    st.buildings.dyeWorks = 1
    const ground = freeTile(s, st, 'madder') ?? freeTile(s, st, 'flax')
    const crop: TileGood = freeTile(s, st, 'madder') !== null ? 'madder' : 'flax'
    const line = crop === 'madder' ? 'dyeWorks' : 'linenWorks'
    st.buildings[line] = 1
    if (ground === null) return
    for (const c of st.colonists) c.job = { kind: 'idle' }
    syncWorkedTiles(s)
    st.colonists[0].job = { kind: 'tile', tile: freeTile(s, st, 'food')!, good: 'food' }
    st.colonists[1].job = { kind: 'tile', tile: ground, good: crop }
    st.colonists.splice(2)
    syncWorkedTiles(s)
    // a store full of the crop and one grower: the grower is not the one sent into the workshop while
    // what is held would last, but a handful held would be gone in a turn or two, and then nobody is
    st.stock[crop] = storageCapacity(st) + 10
    const full = card(s, 'spoilage', st.id)!
    const staff = full.choices.find(c => /^Put \w+ in the/.test(c.label))
    expect(staff, 'with a full store the workshop can be staffed').toBeDefined()
    st.stock[crop] = 2
    st.foodStore = 0
    const all = items(s).flatMap(it => it.choices.map(c => c.label))
    expect(all.filter(l => /^Put \w+ in the (dye|linen) shop/.test(l)), 'with a handful held nobody is moved off the crop into its workshop').toEqual([])
  })

  it('an empty carpenter\'s shop with little timber held and nobody cutting has the cutter offered first', () => {
    let checked = 0
    for (const seed of ['problems-cutter-a', 'problems-cutter-b', 'problems-cutter-c', 'problems-cutter-d', 'problems-cutter-e', 'problems-cutter-f', 'problems-cutter-g', 'problems-cutter-h', 'problems-cutter-i', 'problems-cutter-j', 'problems-cutter-k', 'problems-cutter-l']) {
      const { s, st } = landing(seed)
      applyAction(s, { t: 'setBuildOrder', settlement: st.id, queue: [{ line: 'storage', tier: 1 }] })
      for (const c of st.colonists) c.job = { kind: 'idle' }
      syncWorkedTiles(s)
      st.stock.timber = 6
      st.frame = 0
      st.foodStore = 200
      // where the settlement's own tile gives timber the shop is supplied already; where there is no
      // forest there is nobody to send: the other worlds are the ones this is about
      if (freeTile(s, st, 'timber') === null || tileYield(s, st.tile, 'timber', null) > 0) continue
      const it = card(s, 'buildStalled', st.id)!
      expect(it.choices[0].label, seed).toMatch(/^Put \w+ on timber$/)
      expect(it.choices[1].label, seed).toMatch(/^Put \w+ in the carpenter's shop$/)
      // both taken, the building rises and the card is gone, and stays gone
      applyAction(s, it.choices[0].action as never)
      applyAction(s, card(s, 'buildStalled', st.id)!.choices.find(c => /^Put \w+ in the carpenter's shop$/.test(c.label))!.action as never)
      expect(card(s, 'buildStalled', st.id), seed).toBeUndefined()
      for (let t = 0; t < 4; t++) applyAction(s, { t: 'endTurn' })
      expect(card(s, 'buildStalled', st.id), seed).toBeUndefined()
      checked++
    }
    expect(checked).toBeGreaterThanOrEqual(2)
  })

  it('a purpose the ground cannot serve has its one tap: the purpose the ground does serve', () => {
    const { s, st } = landing('problems-purpose')
    st.orders.purpose = 'gold'
    const it = card(s, 'purposeLost', st.id)!
    expect(it.choices.length).toBe(1)
    expect(it.choices[0].label).toMatch(/^Make its purpose /)
    applyAction(s, it.choices[0].action as never)
    expect(st.orders.purpose).not.toBe('gold')
    expect(card(s, 'purposeLost', st.id)).toBeUndefined()
  })

  it('an inland settlement sends its surplus to the coast from the day it is founded, and one whose orders consign is told at once', () => {
    const { s, st } = landing('problems-inland')
    const w = s.world.width
    const inland = s.world.tiles.findIndex((t, i) => t.terrain !== 'water' && t.terrain !== 'mountain' && foundingProblem(s, i) === null && dist(w, i, st.tile) >= C.founding.spacing
      && [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1].every(d => s.world.tiles[i + d] && s.world.tiles[i + d].terrain !== 'water'))
    if (inland < 0) return
    const out = foundSettlement(s, inland, 0, [makeColonist(s, 'free')], 'Inland')
    // decision 338: until then every inland settlement began with an order it could not follow
    expect(out.orders.surplus.destination).toEqual({ kind: 'ship', settlement: st.id })
    out.stock.flax = C.orders.surplusMinimum
    expect(card(s, 'orderUnsat', out.id)).toBeUndefined()
    // and one told to consign, or from a save made before that, is said as soon as there is anything to send
    out.orders.surplus.destination = { kind: 'consign' }
    const it = card(s, 'orderUnsat', out.id)!
    expect(it.body).toMatch(/not beside the sea/)
    expect(it.choices[0].label).toBe(`Ship surplus to ${st.name}`)
    applyAction(s, it.choices[0].action as never)
    expect(card(s, 'orderUnsat', out.id)).toBeUndefined()
  })

  it('timber is not bought while some is on its way, and never sold to pay for tooling', () => {
    const s = acquainted('problems-timber-pay')
    const st = s.settlements.find(x => x.owner === 0)!
    applyAction(s, { t: 'setBuildOrder', settlement: st.id, queue: [{ line: 'storage', tier: 1 }] })
    st.buildings.storage = 1
    st.buildQueue = [{ line: 'storage', tier: 2 }]
    st.building = null
    while (st.colonists.length < C.buildings.popGate[2]) st.colonists.push({ ...makeColonist(s, 'free'), job: { kind: 'idle' } })
    st.frame = C.buildings.costs[2]!.frame
    st.stock.tooling = 0
    st.stock.timber = C.market.lotSize + 5
    s.charters[0].gold = 0
    const it = card(s, 'buildStalled', st.id)
    expect(it).toBeDefined()
    for (const c of it!.choices) expect(c.label, 'timber is what the building is made of').not.toMatch(/Consign \d+ timber/)
  })

  it('a run of spoilage is one line that grows, and a turn without loss ends the run', () => {
    const { s, st } = landing('problems-spoil-line')
    const lines = () => s.dispatch.filter(d => d.kind === 'loss' && /to spoilage/.test(d.text))
    const cap = storageCapacity(st)
    st.orders = { ...st.orders, surplus: { threshold: cap, destination: { kind: 'hold' } } }
    // (nothing else piles up: on this ground horses breed, and held back they would spoil too)
    const quiet = () => { st.stock.horses = 0 }
    for (let t = 0; t < 3; t++) { st.stock.hemp = cap + 5; quiet(); applyAction(s, { t: 'endTurn' }) }
    expect(lines().length).toBe(1)
    expect(lines()[0].text).toBe(`${st.name} lost 15 hemp to spoilage over 3 turns.`)
    expect(lines()[0].turn).toBe(s.turn)
    st.stock.hemp = 0; quiet()
    applyAction(s, { t: 'endTurn' })
    st.stock.hemp = cap + 2; quiet()
    applyAction(s, { t: 'endTurn' })
    expect(lines().length).toBe(2)
    expect(lines()[1].text).toBe(`${st.name} lost 2 hemp to spoilage.`)
  })
})

// DECISIONS.md 318: past the charter's threshold a place that has gathered no resolve makes one less
// a head, and with the ship's sleepers that comes in the first year. It was silent
describe('a place with more people than it holds together', () => {
  it('says so, by how much, and its fix sends somebody elsewhere or says why nobody can go', () => {
    const { s, st } = landing('problems-crowded')
    const limit = C.difficulty.standard.unresolvedThreshold
    expect(card(s, 'crowded', st.id)).toBeUndefined()
    while (st.colonists.length <= limit) { const c = makeColonist(s, 'debtor'); c.job = defaultJob(s, st, c); st.colonists.push(c); syncWorkedTiles(s) }
    const it = card(s, 'crowded', st.id)
    expect(it).toBeDefined()
    expect(it!.type).toBe(3)
    expect(it!.body).toContain(`It has ${st.colonists.length}, and past ${limit} everyone here makes ${C.grievance.unresolvedPenalty} less a turn`)
    if (it!.choices.length) {
      const before = st.colonists.length
      applyAction(s, it!.choices[0].action as never)
      expect(st.colonists.length).toBe(before - 1)
      expect(card(s, 'crowded', st.id)).toBeUndefined()
    } else expect(it!.body).toMatch(/Nowhere to send anybody has been seen yet/)
  })
})

describe('one settlement makes the frame for another (decision 338)', () => {
  /** The Landing with its shop at work, and one debtor alone on open ground a few tiles off. */
  function outpost(seed: string): { s: GameState; st: Settlement; out: Settlement } | null {
    const { s, st } = landing(seed)
    const w = s.world.width
    const at = s.world.tiles.map((_, i) => i).filter(i => s.world.tiles[i].terrain !== 'water' && foundingProblem(s, i) === null && dist(w, i, st.tile) >= C.founding.spacing && dist(w, i, st.tile) <= 6)
      .sort((a, b) => dist(w, a, st.tile) - dist(w, b, st.tile))[0]
    if (at === undefined) return null
    const out = foundSettlement(s, at, 0, [makeColonist(s, 'debtor')], 'Alone')
    // nobody but the one there: whoever it is, on food
    out.colonists[0].job = { kind: 'idle' }
    syncWorkedTiles(s)
    const food = freeTile(s, out, 'food')
    if (food === null) return null
    out.colonists[0].job = { kind: 'tile', tile: food, good: 'food' }
    out.stock.timber = 0
    syncWorkedTiles(s)
    st.building = null
    st.buildQueue = []
    st.frame = 0
    st.stock.timber = C.buildings.storage[0]
    st.colonists.forEach((c, i) => { if (i === 0) c.job = { kind: 'building', line: 'carpenter' } })
    syncWorkedTiles(s)
    return { s, st, out }
  }
  const seeds = ['frame-a', 'frame-b', 'frame-c']

  it('is offered first, for a building nobody there could frame, and the building goes up', () => {
    let played = 0
    for (const seed of seeds) {
      const g = outpost(seed)
      if (!g) continue
      const { s, st, out } = g
      applyAction(s, { t: 'setBuildOrder', settlement: out.id, queue: [{ line: 'storage', tier: 1 }] })
      const it = card(s, 'buildStalled', out.id)!
      expect(it.choices[0].label, seed).toBe('Have The Landing make the frame')
      // nobody is asked off the land for it
      expect(it.choices.some(c => /^Move one from/.test(c.label)), seed).toBe(false)
      const turns = Number(/in about (\d+) turns?/.exec(it.body)![1])
      applyAction(s, it.choices[0].action as never)
      expect(card(s, 'buildStalled', out.id), seed).toBeUndefined()
      let k = 0
      while (out.buildings.storage === 0 && k < C.orders.frameWithin + 2) { applyAction(s, { t: 'endTurn' }); k++; expect(card(s, 'buildStalled', out.id), `${seed} ${k}`).toBeUndefined() }
      expect(out.buildings.storage, `${seed}: said ${turns}, took ${k}`).toBe(1)
      expect(Math.abs(k - turns), `${seed}: said ${turns}, took ${k}`).toBeLessThanOrEqual(2)
      played++
    }
    expect(played).toBeGreaterThan(0)
  })

  it('goes before the maker\'s own building, whose hands are not spare meanwhile, and ends with it', () => {
    const g = seeds.map(outpost).find(x => x)!
    const { s, st, out } = g
    applyAction(s, { t: 'setBuildOrder', settlement: st.id, queue: [{ line: 'school', tier: 1 }] })
    applyAction(s, { t: 'askFrame', settlement: out.id, from: st.id, build: { line: 'storage', tier: 1 } })
    applyAction(s, { t: 'endTurn' })
    expect(st.building!.frame).toBe(0)
    expect(card(s, 'workerWasted', st.id)).toBeUndefined()
    let k = 0
    while (out.buildings.storage === 0 && k < 40) { applyAction(s, { t: 'endTurn' }); k++ }
    expect(out.building).toBeNull()
    const before = st.building?.frame ?? C.buildings.costs[1]!.frame
    applyAction(s, { t: 'endTurn' }); applyAction(s, { t: 'endTurn' })
    expect(st.buildings.school > 0 || (st.building?.frame ?? 0) > before || before > 0).toBe(true)
  })

  it('puts somebody in the empty shop with the same tap, and stopping the building ends the ask', () => {
    const g = seeds.map(outpost).find(x => x)!
    const { s, st, out } = g
    st.colonists.forEach(c => { if (c.job.kind === 'building') c.job = { kind: 'idle' } })
    applyAction(s, { t: 'setBuildOrder', settlement: out.id, queue: [{ line: 'storage', tier: 1 }] })
    const it = card(s, 'buildStalled', out.id)!
    const a = it.choices.find(c => (c.action as { t: string }).t === 'askFrame')!.action as { staff?: number }
    expect(a.staff).toBeDefined()
    applyAction(s, a as never)
    expect(st.colonists[a.staff!].job).toEqual({ kind: 'building', line: 'carpenter' })
    applyAction(s, { t: 'stopBuilding', settlement: out.id })
    applyAction(s, { t: 'endTurn' })
    expect((s.transits ?? []).some(t => t.good === 'frame')).toBe(false)
  })
})
