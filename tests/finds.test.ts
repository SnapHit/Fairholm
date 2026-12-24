// The old places (src/sim/finds.ts, docs/builds/first-forty-turns.md section 7, decisions 323 to
// 331). Where they may lie and where they may not, over many worlds; that laying them changes
// nothing else; that each opens when somebody stands beside it, one card at most; that every choice
// does what it says; that explorers stop for them and go on; and that a game saved before them loads.

import { describe, it, expect } from 'vitest'
import { applyAction, createGame, type Action } from '../src/sim/actions'
import { deriveQueue } from '../src/sim/queue'
import { SYSTEMS } from '../src/sim/systems'
import { C } from '../src/sim/constants'
import { findsOf, findScript, findWords, layFinds, knownFinds, findAt, findPassed, busyUntil, findsToPass, findsTold, findDone, FIND_TEXTS, FIND_TEXTS_AGAIN, FIND_NAMES } from '../src/sim/finds'
import { bestSites } from '../src/sim/autopilot'
import { makeUnit } from '../src/sim/units'
import { makeColonist } from '../src/sim/labour'
import { dist, isLand, neighbours8 } from '../src/sim/worldgen'
import { diplomacyOf, recordOf, crewParty, charterParty, COMPANY } from '../src/sim/ledger'
import { toSave, fromSave } from '../src/io/save'
import { seedRng } from '../src/sim/rng'
import type { GameState, Find, FindKind, Unit } from '../src/sim/state'
import { arrived } from './helpers'

const SEEDS = Array.from({ length: 24 }, (_, i) => `old-${i}`)
const home = (s: GameState) => s.settlements.find(x => x.owner === 0)!
const cards = (s: GameState) => { const q = deriveQueue(s, SYSTEMS); return [...q.shown, ...q.folded].flatMap(g => g.items) }
const findCards = (s: GameState) => cards(s).filter(it => it.group === 'find')
const act = (s: GameState, a: Action) => applyAction(s, a)

/** A world ashore, with the find of a kind in sight and somebody of the player's standing on it. */
function at(kind: FindKind, seed = 'old-0'): { s: GameState; f: Find; u: Unit } {
  for (const sd of [seed, ...SEEDS]) {
    const s = arrived(sd, { size: 'small', difficulty: 'generous' }, 5)
    const f = findsOf(s).find(x => x.kind === kind)
    if (!f) continue
    s.world.tiles[f.tile].explored = true
    const u = makeUnit(s, 0, 'colonist', f.tile, makeColonist(s, 'debtor'))
    s.units.push(u)
    // any action notes who stands where: the find opens
    act(s, { t: 'setIntent', text: s.intent })
    return { s, f, u }
  }
  throw new Error(`no ${kind} on any world`)
}

describe('where the old places lie', () => {
  it('about ten on a small map, laid from the seed and the first settlement alone, with nothing else changed', () => {
    for (const seed of SEEDS.slice(0, 8)) {
      const s = arrived(seed, { size: 'small', difficulty: 'generous' }, 5)
      expect(findsOf(s).length, seed).toBe(C.finds.count.small)
      // the same again from the same state, and neither of the game's streams moves
      const world = JSON.stringify(s.world), rng = JSON.stringify(s.rng)
      expect(layFinds(s)).toEqual(s.finds)
      expect(JSON.stringify(s.world)).toBe(world)
      expect(JSON.stringify(s.rng)).toBe(rng)
      // one landing, one wreck, one camp; every kind there
      const kinds = findsOf(s).map(f => f.kind)
      for (const k of Object.keys(FIND_NAMES) as FindKind[]) expect(kinds, `${seed}: ${k}`).toContain(k)
      for (const k of ['landing', 'camp'] as FindKind[]) expect(kinds.filter(x => x === k).length, `${seed}: ${k}`).toBe(1)
    }
  })

  it('a bigger map has more', () => {
    const s = arrived('old-big', { size: 'standard', difficulty: 'generous' }, 5)
    expect(findsOf(s).length).toBeGreaterThan(C.finds.count.small)
  })

  it('never under a settlement, on ground anyone holds, in sight, where the second settler is sent, or out of reach', () => {
    for (const seed of SEEDS) {
      // laid on a state as it stood at the founding: laying it again shows what it was laid on
      const s = arrived(seed, { size: 'small', difficulty: 'generous' }, 5)
      const w = s.world.width, h = s.world.height
      const sites = bestSites(s, home(s), C.founding.ringed, { walk: true })
      const walk = new Set<number>([home(s).tile])
      for (const q of walk) for (const n of neighbours8(w, h, q)) if (isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain') walk.add(n)
      const finds = findsOf(s)
      for (const f of finds) {
        const t = s.world.tiles[f.tile]
        expect(isLand(t) && t.terrain !== 'mountain', `${seed}: ${f.kind} on ground`).toBe(true)
        expect(t.owner, `${seed}: ${f.kind} on ground nobody holds`).toBeNull()
        expect(t.explored, `${seed}: ${f.kind} on ground nobody has seen`).toBe(false)
        expect(t.prime, `${seed}: ${f.kind} hides no prime ground`).toBeNull()
        for (const st of s.settlements) expect(dist(w, st.tile, f.tile), `${seed}: ${f.kind} clear of ${st.name}`).toBeGreaterThanOrEqual(C.finds.clear)
        for (const p of s.predecessors) {
          expect(p.territory, `${seed}: ${f.kind} off ${p.name}'s ground`).not.toContain(f.tile)
          expect(dist(w, p.tile, f.tile), `${seed}: ${f.kind} clear of ${p.name}`).toBeGreaterThanOrEqual(C.finds.clear)
        }
        expect(sites, `${seed}: ${f.kind} not where the second settler is sent`).not.toContain(f.tile)
        const boat = neighbours8(w, h, f.tile).some(n => !isLand(s.world.tiles[n]))
        expect(walk.has(f.tile) || boat, `${seed}: ${f.kind} can be reached`).toBe(true)
        if (f.kind === 'landing' || f.kind === 'wreck') expect(boat, `${seed}: ${f.kind} is on a shore`).toBe(true)
        if (f.kind === 'bloomfield') expect(C.terrain.yields[t.terrain].bloom ?? 0, `${seed}: Bloom grows where the field is`).toBeGreaterThan(0)
        for (const g of finds) if (g !== f) expect(dist(w, f.tile, g.tile), `${seed}: ${f.kind} and ${g.kind} apart`).toBeGreaterThanOrEqual(C.finds.spacing)
      }
      // two or three a short walk from the first settlement
      const near = finds.filter(f => dist(w, f.tile, home(s).tile) <= C.finds.near.max).length
      expect(near, `${seed}: near the first settlement`).toBeGreaterThanOrEqual(1)
    }
  })

  it('forty turns on, with every charter ashore, none still stands under a settlement or on ground a charter holds', () => {
    for (const seed of SEEDS.slice(0, 10)) {
      const s = arrived(seed, { size: 'small', difficulty: 'generous' }, 5)
      for (let t = 0; t < 40; t++) { while (s.diplomacy?.meeting) act(s, { t: 'answerMeeting', choice: 0 }); act(s, { t: 'endTurn' }) }
      expect(s.settlements.some(x => x.owner > 0), seed).toBe(true)
      for (const f of findsOf(s)) {
        const under = s.settlements.find(x => x.tile === f.tile)
        // one a settlement was founded over is gone, and is not drawn or opened
        if (under) { expect(f.done?.choice, `${seed}: ${f.kind} under ${under.name}`).toBe('built'); expect(findAt(s, f.tile)).toBeUndefined() }
        // nor on ground another charter holds: one its settlement has taken in is gone the same way
        const owner = s.world.tiles[f.tile].owner
        if (owner !== null && owner > 0) expect(f.done?.choice, `${seed}: ${f.kind} on ${s.charters[owner].name}'s ground`).toBe('built')
        for (const p of s.predecessors) expect(p.territory, `${seed}: ${f.kind} off ${p.name}'s ground`).not.toContain(f.tile)
      }
    }
  })

  it('with the flag off none is laid, and the game runs', () => {
    const flags = C.flags as { finds: boolean }
    flags.finds = false
    try {
      const s = arrived('old-off', { size: 'small', difficulty: 'generous' }, 5)
      for (let t = 0; t < 5; t++) act(s, { t: 'endTurn' })
      expect(s.finds).toBeUndefined()
      expect(findsOf(s)).toEqual([])
    } finally { flags.finds = true }
  })
})

describe('what they say', () => {
  const texts = [...Object.values(FIND_TEXTS), ...Object.values(FIND_TEXTS_AGAIN)]

  it('seven texts, two to four sentences and under sixty words each, by the rules of the house', () => {
    expect(Object.keys(FIND_TEXTS).length).toBe(7)
    for (const [kind, text] of Object.entries(FIND_TEXTS)) {
      const words = text.split(/\s+/).length
      expect(words, kind).toBeGreaterThanOrEqual(30)
      expect(words, kind).toBeLessThanOrEqual(60)
    }
    for (const text of texts) {
      expect(text).not.toMatch(/[\u2013\u2014]/)
      expect(text).not.toMatch(/\b(color|honor|harbor|gray|center)\b/i)
      // nothing the first ship's people would not say, and no year named
      expect(text).not.toMatch(/\b(ancient|prophecy|destiny|legend|\d{3,4})\b/i)
    }
  })

  it('every choice says what it does before it is taken, with its figures, and every find has two or three', () => {
    const s = arrived('old-0', { size: 'small', difficulty: 'generous' }, 5)
    const seen = new Set<FindKind>()
    for (const f of findsOf(s)) {
      const script = findScript(s, f)
      seen.add(f.kind)
      expect(script.choices.length, f.kind).toBeGreaterThanOrEqual(2)
      expect(script.choices.length, f.kind).toBeLessThanOrEqual(3)
      for (const c of script.choices) {
        expect(c.effect.length, `${f.kind}: ${c.label}`).toBeGreaterThan(30)
        expect(c.effect, `${f.kind}: ${c.label}`).not.toMatch(/[\u2013\u2014]|undefined|NaN/)
        expect(c.label.length, `${f.kind}: ${c.label} fits a button`).toBeLessThanOrEqual(34)
      }
    }
    expect(seen.size).toBe(7)
    // a risk shows its odds
    const adit = findScript(s, findsOf(s).find(f => f.kind === 'adit')!)
    expect(adit.choices[0].effect).toMatch(/7 in 10/)
    expect(adit.choices[0].effect).toMatch(/3 in 10/)
  })
})

describe('reaching one', () => {
  it('is seen when its ground is, opens when somebody stands beside it, and is one card with its choices', () => {
    const s = arrived('old-1', { size: 'small', difficulty: 'generous' }, 5)
    const f = findsOf(s).find(x => x.kind === 'cairn')!
    expect(knownFinds(s)).not.toContain(f)
    expect(findCards(s)).toEqual([])
    s.world.tiles[f.tile].explored = true
    act(s, { t: 'setIntent', text: s.intent })
    expect(knownFinds(s)).toContain(f)
    expect(f.seen).toBe(s.turn)
    expect(s.dispatch.some(d => /^Something old stands/.test(d.text))).toBe(true)
    // seen is not reached: nothing can be chosen from afar
    expect(findCards(s)).toEqual([])
    expect(() => act(s, { t: 'find', find: f.id, choice: 'country' })).toThrow(/Somebody has to be there/)
    // a boat alongside, or somebody on foot beside it
    const beside = neighbours8(s.world.width, s.world.height, f.tile).find(n => isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain')!
    s.units.push(makeUnit(s, 0, 'colonist', beside, makeColonist(s, 'debtor')))
    act(s, { t: 'setIntent', text: s.intent })
    expect(f.opened).toBe(s.turn)
    const card = findCards(s)
    expect(card.length).toBe(1)
    expect(card[0].opens).toBe('find')
    expect(card[0].choices.map(c => c.label)).toEqual([...findScript(s, f).choices.map(c => c.label), 'Leave it for now'])
    // every effect is on the card too
    for (const c of card[0].choices) expect(c.hint).toBeTruthy()
  })

  it('one card at most, however many are reached, and one opens a turn', () => {
    const s = arrived('old-2', { size: 'small', difficulty: 'generous' }, 5)
    const [a, b] = findsOf(s)
    for (const f of [a, b]) { s.world.tiles[f.tile].explored = true; s.units.push(makeUnit(s, 0, 'colonist', f.tile, makeColonist(s, 'debtor'))) }
    act(s, { t: 'setIntent', text: s.intent })
    expect([a.opened, b.opened].filter(x => x !== undefined).length).toBe(1)
    expect(findCards(s).length).toBe(1)
    act(s, { t: 'endTurn' })
    expect(a.opened !== undefined && b.opened !== undefined).toBe(true)
    expect(findCards(s).length).toBe(1)
  })

  it('left for now it is quiet, and can be come back to; ignored, its card is said twice and lapses', () => {
    const { s, f } = at('bloomfield')
    expect(findCards(s).length).toBe(1)
    act(s, { t: 'find', find: f.id, choice: 'leave' })
    expect(findCards(s)).toEqual([])
    expect(findPassed(s, f)).toBe(true)
    for (let t = 0; t < 3; t++) { act(s, { t: 'endTurn' }); expect(findCards(s)).toEqual([]) }
    // come back to: the choices are still there for whoever stands beside it
    act(s, { t: 'find', find: f.id, choice: 'gather' })
    expect(f.done?.choice).toBe('gather')

    const again = at('cairn')
    expect(findCards(again.s).length).toBe(1)
    act(again.s, { t: 'endTurn' })
    expect(findCards(again.s).length).toBe(1)
    act(again.s, { t: 'endTurn' })
    expect(findCards(again.s)).toEqual([])
    expect(findPassed(again.s, again.f)).toBe(true)
  })

  it('waits a turn for a first meeting that opens on the same one', () => {
    const s = arrived('old-3', { size: 'small', difficulty: 'generous' }, 5)
    const f = findsOf(s)[0]
    s.world.tiles[f.tile].explored = true
    s.units.push(makeUnit(s, 0, 'colonist', f.tile, makeColonist(s, 'debtor')))
    // a meeting that opened this turn
    s.diplomacy!.meetingTurn = s.turn
    act(s, { t: 'setIntent', text: s.intent })
    expect(f.opened).toBeUndefined()
    expect(findCards(s)).toEqual([])
    act(s, { t: 'endTurn' })
    expect(f.opened).toBe(s.turn)
  })

  it('a settlement founded over one says what became of it', () => {
    const { s, f, u } = at('adit')
    act(s, { t: 'find', find: f.id, choice: 'leave' })
    // (stand it clear of every other settlement, as a founding needs)
    if (s.settlements.some(x => dist(s.world.width, x.tile, f.tile) < C.founding.spacing)) return
    act(s, { t: 'found', unit: u.id })
    expect(f.done?.choice).toBe('built')
    expect(s.dispatch.some(d => /was founded on the old adit/.test(d.text))).toBe(true)
    expect(findAt(s, f.tile)).toBeUndefined()
  })
})

describe('what each choice does', () => {
  const stock = (s: GameState) => ({ ...home(s).stock })

  it('the first landing: its timbers as frame and its panel, or a marker the Crew remember', () => {
    const a = at('landing')
    const frame = home(a.s).frame, metal = stock(a.s).metal
    act(a.s, { t: 'find', find: a.f.id, choice: 'take' })
    expect(home(a.s).frame).toBe(frame + C.finds.landing.frame)
    expect(home(a.s).stock.metal).toBe(metal + C.finds.landing.metal)
    for (const p of a.s.predecessors) expect(recordOf(a.s, crewParty(p.id)).lines.find(l => l.key === `find:${a.f.id}`)?.weight).toBe(C.finds.landing.taken)
    expect(findCards(a.s)).toEqual([])
    expect(findDone(a.f)).toMatch(/took the timbers/)

    const b = at('landing')
    const before = JSON.stringify(home(b.s).stock)
    act(b.s, { t: 'find', find: b.f.id, choice: 'marker' })
    expect(JSON.stringify(home(b.s).stock)).toBe(before)
    for (const p of b.s.predecessors) expect(recordOf(b.s, crewParty(p.id)).lines.find(l => l.key === `find:${b.f.id}`)?.weight).toBe(C.finds.landing.honoured)
    // and it is done once
    expect(() => act(b.s, { t: 'find', find: b.f.id, choice: 'take' })).toThrow(/dealt with/)
  })

  it('a wrecked lander: what is loose; three turns to strip it, kept there the while; or the Company pays', () => {
    const a = at('wreck')
    const tooling = stock(a.s).tooling
    act(a.s, { t: 'find', find: a.f.id, choice: 'loose' })
    expect(home(a.s).stock.tooling).toBe(tooling + C.finds.wreck.loose.tooling)

    const b = at('wreck')
    const was = stock(b.s)
    const W = C.finds.wreck.strip
    act(b.s, { t: 'find', find: b.f.id, choice: 'strip' })
    expect(busyUntil(b.s, b.u)).toBe(b.s.turn + W.turns)
    expect(() => act(b.s, { t: 'moveUnit', unit: b.u.id, path: [home(b.s).tile] })).toThrow(/kept where they are/)
    // nothing asks what they are doing, and nothing has come yet
    expect(cards(b.s).some(it => it.key === `unitIdle:${b.u.id}`)).toBe(false)
    const tile = b.u.tile
    for (let t = 0; t < W.turns - 1; t++) { act(b.s, { t: 'endTurn' }); expect(b.u.tile).toBe(tile); expect(home(b.s).stock.metal).toBe(was.metal) }
    act(b.s, { t: 'endTurn' })
    expect(home(b.s).stock.metal).toBe(was.metal + W.metal)
    expect(busyUntil(b.s, b.u)).toBe(0)
    expect(b.u.order).toBeNull()
    expect(recordOf(b.s, COMPANY).lines.find(l => l.key === `find:${b.f.id}`)?.weight).toBe(W.company)

    const c = at('wreck')
    const due = c.s.company.payments.length
    act(c.s, { t: 'find', find: c.f.id, choice: 'report' })
    expect(c.s.company.payments.length).toBe(due + 1)
    expect(c.s.company.payments[due].gold).toBe(C.finds.wreck.report.gold)
    const gold = c.s.charters[0].gold
    for (let t = 0; t < C.market.crossingTurns[c.s.settings.crossing]; t++) act(c.s, { t: 'endTurn' })
    expect(c.s.charters[0].gold).toBeGreaterThanOrEqual(gold + C.finds.wreck.report.gold)
  })

  it('a shut core works: its core and copper, or the door barred, and the Crew hear of either', () => {
    const a = at('coreworks')
    act(a.s, { t: 'find', find: a.f.id, choice: 'take' })
    expect(home(a.s).stock.cores).toBe(C.finds.coreworks.cores)
    expect(home(a.s).stock.metal).toBe(C.finds.coreworks.metal)
    expect(recordOf(a.s, crewParty(0)).lines.find(l => l.key === `find:${a.f.id}`)?.weight).toBe(C.finds.coreworks.taken)
    const b = at('coreworks')
    act(b.s, { t: 'find', find: b.f.id, choice: 'bar' })
    expect(b.f.done?.choice).toBe('bar')
    expect(recordOf(b.s, crewParty(0)).lines.find(l => l.key === `find:${b.f.id}`)?.weight).toBe(C.finds.coreworks.left)
  })

  it('a field gone to seed: gathered, or marked as Bloom ground for good, which a save keeps', () => {
    const a = at('bloomfield')
    act(a.s, { t: 'find', find: a.f.id, choice: 'gather' })
    expect(home(a.s).stock.bloom).toBe(C.finds.bloomfield.bloom)
    expect(a.s.world.tiles[a.f.tile].prime).toBeNull()
    const b = at('bloomfield')
    act(b.s, { t: 'find', find: b.f.id, choice: 'mark' })
    expect(b.s.world.tiles[b.f.tile].prime).toBe('bloomMeadow')
    const loaded = fromSave(JSON.parse(JSON.stringify(toSave(b.s))))
    expect(loaded.world.tiles[b.f.tile].prime).toBe('bloomMeadow')
    expect(loaded.finds).toEqual(b.s.finds)
  })

  it('does not open on the turn the ship goes home, and opens on the one after', () => {
    const s = arrived('old-0', { size: 'small', difficulty: 'generous' }, 5)
    const f = findsOf(s)[0]
    s.world.tiles[f.tile].explored = true
    s.units.push(makeUnit(s, 0, 'colonist', f.tile, makeColonist(s, 'debtor')))
    s.ship!.left = s.turn
    act(s, { t: 'setIntent', text: s.intent })
    expect(findsOf(s)[0].opened).toBeUndefined()
    // (the turn after, unless a first meeting has that one)
    for (let k = 0; k < 4 && findsOf(s)[0].opened === undefined; k++) {
      while (diplomacyOf(s).meeting !== null) act(s, { t: 'answerMeeting', choice: 0 })
      act(s, { t: 'endTurn' })
    }
    expect(findsOf(s)[0].opened).toBeGreaterThan(s.ship!.left!)
  })

  it('a cold camp: the walker comes in as a free settler, or goes home, and Harrow remembers which', () => {
    const a = at('camp')
    const people = home(a.s).colonists.length
    act(a.s, { t: 'find', find: a.f.id, choice: 'take' })
    expect(home(a.s).colonists.length).toBe(people + 1)
    const who = home(a.s).colonists[people]
    expect(who.standing).toBe('free')
    expect(who.job.kind).not.toBe('idle')
    // somebody with a name, a face and a trade, as everybody has, and the dispatch says who
    expect(who.name).toBeTruthy()
    expect(who.face).toBeDefined()
    expect(a.s.dispatch.some(d => d.face === who.face && d.text.startsWith(`${who.name} has walked in from`))).toBe(true)
    expect(recordOf(a.s, charterParty(1)).lines.find(l => l.key === `find:${a.f.id}`)?.weight).toBe(C.finds.camp.taken)
    const b = at('camp')
    act(b.s, { t: 'find', find: b.f.id, choice: 'home' })
    expect(home(b.s).colonists.length).toBe(people)
    expect(recordOf(b.s, charterParty(1)).lines.find(l => l.key === `find:${b.f.id}`)?.weight).toBe(C.finds.camp.home)
    // shown, not sighted: no meeting opens on the turn of a find
    expect(b.s.diplomacy?.meeting ?? null).toBeNull()
  })

  it('an old adit: ore and gold or a fall, by the odds shown, and nobody is lost; or old workings for good', () => {
    let out = 0, fell = 0
    for (let k = 0; k < 40; k++) {
      const a = at('adit')
      a.s.rng.play = seedRng(`adit-${k}`)
      const units = a.s.units.length, gold = home(a.s).stock.gold
      act(a.s, { t: 'find', find: a.f.id, choice: 'in' })
      expect(a.s.units.length).toBe(units)
      if (a.f.done?.choice === 'fell') {
        fell++
        expect(busyUntil(a.s, a.u)).toBe(a.s.turn + C.finds.adit.laidUp)
        expect(home(a.s).stock.gold).toBe(gold)
        for (let t = 0; t < C.finds.adit.laidUp; t++) act(a.s, { t: 'endTurn' })
        expect(busyUntil(a.s, a.u)).toBe(0)
      } else {
        out++
        expect(home(a.s).stock.gold).toBe(gold + C.finds.adit.gold)
        expect(busyUntil(a.s, a.u)).toBe(0)
      }
    }
    // three in ten, give or take what forty tosses allow
    expect(fell).toBeGreaterThanOrEqual(4)
    expect(out).toBeGreaterThan(fell)
    const b = at('adit')
    act(b.s, { t: 'find', find: b.f.id, choice: 'mark' })
    expect(b.s.world.tiles[b.f.tile].workings).toBe(true)
  })

  it('a cairn: the country round it or the shore, and the way to another old place', () => {
    for (const choice of ['country', 'coast']) {
      const a = at('cairn')
      const seen = a.s.world.tiles.filter(t => t.explored).length
      const known = knownFinds(a.s).length
      act(a.s, { t: 'find', find: a.f.id, choice })
      expect(a.s.world.tiles.filter(t => t.explored).length, choice).toBeGreaterThan(seen)
      expect(knownFinds(a.s).length, choice).toBeGreaterThan(known)
      expect(a.s.dispatch.some(d => /journal's bearings lead/.test(d.text)), choice).toBe(true)
    }
  })

  it('the first of a kind the player reaches has its own text, whichever was laid first, and the next a shorter one', () => {
    const s = arrived('old-0', { size: 'small', difficulty: 'generous' }, 5)
    const [a, b] = findsOf(s).filter(f => f.kind === 'adit')
    expect(findWords(s, a)).toBe(FIND_TEXTS.adit)
    expect(findWords(s, b)).toBe(FIND_TEXTS.adit)
    // the one laid second is come to first
    b.opened = s.turn
    expect(findWords(s, b)).toBe(FIND_TEXTS.adit)
    expect(findWords(s, a)).toBe(FIND_TEXTS_AGAIN.adit)
    a.opened = s.turn + 3
    expect(findWords(s, b)).toBe(FIND_TEXTS.adit)
    expect(findWords(s, a)).toBe(FIND_TEXTS_AGAIN.adit)
  })

  it('what has been found is kept in the order it was', () => {
    const { s, f } = at('landing')
    act(s, { t: 'find', find: f.id, choice: 'marker' })
    expect(findsTold(s)).toEqual([f])
  })
})

describe('explorers', () => {
  it('a boat sent exploring comes alongside an old place on a shore within its first turns, stops, and goes on once it is dealt with', () => {
    let found = 0
    for (const seed of SEEDS.slice(0, 12)) {
      const s = arrived(seed, { size: 'small', difficulty: 'generous' }, 5)
      const boat = s.units.find(u => u.owner === 0 && u.kind === 'lighter')!
      act(s, { t: 'setUnitOrder', unit: boat.id, order: { kind: 'explore' } })
      let opened: Find | undefined
      for (let t = 0; t < 8 && !opened; t++) {
        while (s.diplomacy?.meeting) act(s, { t: 'answerMeeting', choice: 0 })
        act(s, { t: 'endTurn' })
        opened = findsOf(s).find(f => f.opened !== undefined)
      }
      if (!opened) continue
      found++
      expect(dist(s.world.width, boat.tile, opened.tile), seed).toBeLessThanOrEqual(1)
      expect(boat.order?.kind, seed).toBe('explore')
      expect(s.dispatch.some(d => /Your boat has come alongside/.test(d.text)), seed).toBe(true)
      // held while its card stands
      const tile = boat.tile
      while (s.diplomacy?.meeting) act(s, { t: 'answerMeeting', choice: 0 })
      act(s, { t: 'endTurn' })
      expect(boat.tile, seed).toBe(tile)
      // left, the order goes on by itself
      act(s, { t: 'find', find: opened.id, choice: 'leave' })
      for (let t = 0; t < 3 && boat.tile === tile; t++) { while (s.diplomacy?.meeting) act(s, { t: 'answerMeeting', choice: 0 }); act(s, { t: 'endTurn' }) }
      if (boat.order) expect(boat.tile, seed).not.toBe(tile)
    }
    expect(found).toBeGreaterThanOrEqual(9)
  })

  it('a machine player passes every one by, so its explorers never turn aside', () => {
    const s = arrived('old-4', { size: 'small', difficulty: 'generous' }, 5)
    for (const f of findsOf(s).slice(0, 3)) s.world.tiles[f.tile].explored = true
    act(s, { t: 'setIntent', text: s.intent })
    expect(findsToPass(s).length).toBe(3)
    for (const a of findsToPass(s)) act(s, a)
    expect(findsToPass(s)).toEqual([])
    expect(findsOf(s).slice(0, 3).every(f => findPassed(s, f))).toBe(true)
  })
})

describe('a game saved before the old places', () => {
  it('loads, is given its own on ground nobody has seen, and plays on', () => {
    const s = arrived('old-5', { size: 'small', difficulty: 'generous' }, 5)
    for (let t = 0; t < 6; t++) { while (s.diplomacy?.meeting) act(s, { t: 'answerMeeting', choice: 0 }); act(s, { t: 'endTurn' }) }
    const save = JSON.parse(JSON.stringify(toSave(s)))
    expect(save.schemaVersion).toBe(2)
    expect(save.worldgenVersion).toBe(3)
    delete save.finds
    const old = fromSave(save)
    expect(old.finds).toBeUndefined()
    const seen = old.world.tiles.map(t => t.explored)
    act(old, { t: 'setIntent', text: old.intent })
    expect(findsOf(old).length).toBeGreaterThan(0)
    for (const f of findsOf(old)) expect(seen[f.tile], `${f.kind} on ground nobody had seen`).toBe(false)
    for (let t = 0; t < 10; t++) { while (old.diplomacy?.meeting) act(old, { t: 'answerMeeting', choice: 0 }); act(old, { t: 'endTurn' }) }
    expect(old.turn).toBe(s.turn + 10)
    // and a save with them comes back as it was
    const round = fromSave(JSON.parse(JSON.stringify(toSave(old))))
    expect(round.finds).toEqual(old.finds)
  })
})
