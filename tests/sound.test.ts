// The sounds, as far as they can be checked with no browser and no ears: the voices are plain
// samples (src/ui/sound-voices.ts), and which sound belongs to which moment is a plain function of
// the game's state (src/ui/sound-moments.ts). What they are like through the game's graph, against
// the music and from a phone's speaker, is measured by scripts/sounds.mjs.

import { describe, it, expect } from 'vitest'
import { C } from '../src/sim/constants'
import { applyAction } from '../src/sim/actions'
import { fromSave, toSave } from '../src/io/save'
import { SOUNDS, SOUND_NOTES, voice, room, seeded, type SoundName } from '../src/ui/sound-voices'
import { soundFor, markTurn, turnBrought, turnPhrase } from '../src/ui/sound-moments'
import { ashore } from './helpers'
import oldSave from './fixtures/save-schema2-main-d7ffd8f.json'
import type { SaveState } from '../src/io/save'

const S = C.feel.sound

describe('the voices', () => {
  it('every sound starts and ends at nothing, never clips, and is short', () => {
    for (const name of SOUNDS) {
      const v = voice(name, seeded(3))
      expect(v.length / S.rate, name).toBeGreaterThan(0.05)
      expect(v.length / S.rate, name).toBeLessThan(2)
      expect(Math.abs(v[0]), name).toBeLessThan(1e-4)
      expect(Math.abs(v[v.length - 1]), name).toBeLessThan(1e-4)
      let peak = 0, finite = true
      for (const x of v) { if (!Number.isFinite(x)) finite = false; peak = Math.max(peak, Math.abs(x)) }
      expect(finite, name).toBe(true)
      expect(peak, name).toBeCloseTo(1, 3)
    }
  })

  it('the same sound twice is never the same', () => {
    for (const name of SOUNDS) {
      const a = voice(name, seeded(1)), b = voice(name, seeded(2))
      let differ = 0
      for (let i = 0; i < Math.min(a.length, b.length); i++) differ += Math.abs(a[i] - b[i])
      expect(differ / Math.min(a.length, b.length), name).toBeGreaterThan(0.005)
    }
  })

  it('every sound has a level, a length it speaks for, and a name to be shown by', () => {
    for (const name of SOUNDS) {
      expect(S.trim[name], name).toBeLessThan(0)
      expect(S.saysMs[name], name).toBeGreaterThan(0)
      expect(SOUND_NOTES[name][0].length, name).toBeGreaterThan(3)
    }
  })

  it('the room is the same room every time, and ends at nothing', () => {
    const [l, r] = room(48000), [l2] = room(48000)
    expect(Array.from(l.subarray(0, 2000))).toEqual(Array.from(l2.subarray(0, 2000)))
    expect(Math.abs(l[l.length - 1])).toBeLessThan(1e-6)
    expect(Array.from(l.subarray(0, 4000))).not.toEqual(Array.from(r.subarray(0, 4000)))
  })
})

describe('a turn as one phrase', () => {
  const all = new Set<SoundName>(['shot', 'word', 'find', 'arrive', 'finished', 'fall', 'coins', 'walk'])

  it('a quiet turn the player ends is one wave', () => {
    expect(turnPhrase(new Set(), 'player', 0).map(n => n.name)).toEqual(['turn'])
  })

  it('quiet turns running on are silent, but for a quieter wave at its own pace', () => {
    expect(turnPhrase(new Set(), 'runner', S.runWaveEveryMs - 1)).toEqual([])
    const late = turnPhrase(new Set(), 'runner', S.runWaveEveryMs)
    expect(late.map(n => n.name)).toEqual(['turn'])
    expect(late[0].db).toBeLessThan(0)
  })

  it('a unit under way through a run is heard at that pace too, not every turn', () => {
    expect(turnPhrase(new Set<SoundName>(['oars']), 'runner', 0)).toEqual([])
    expect(turnPhrase(new Set<SoundName>(['oars']), 'runner', S.runWaveEveryMs).map(n => n.name)).toEqual(['oars'])
  })

  it('never more than a phrase holds, the ones that matter most, all begun in time and none on another', () => {
    for (const by of ['player', 'runner'] as const) {
      const p = turnPhrase(all, by, 1e9)
      expect(p.length).toBeLessThanOrEqual(S.phrase.most)
      expect(p.map(n => n.name)).toContain('shot')
      expect(p.map(n => n.name)).toContain('word')
      expect(p[p.length - 1].atMs).toBeLessThanOrEqual(S.phrase.withinMs)
      for (let i = 1; i < p.length; i++) expect(p[i].atMs - p[i - 1].atMs).toBeGreaterThanOrEqual(S.saysMs[p[i - 1].name] + S.phrase.gapMs)
    }
  })

  it('whoever wants a word is heard last, since their card is what stays', () => {
    const p = turnPhrase(new Set<SoundName>(['word', 'finished']), 'runner', 0)
    expect(p.map(n => n.name)).toEqual(['finished', 'word'])
  })
})

describe('which sound a moment has', () => {
  it('reads what a turn brought from the dispatch, the purse and the queue', () => {
    const s = ashore('sound-1')
    const mark = markTurn(s)
    expect(turnBrought(mark, s, []).size).toBe(0)
    s.dispatch.push({ turn: s.turn, kind: 'build', text: 'The Landing finished its sawpit.' })
    const home = s.settlements.find(x => x.owner === 0)!
    home.colonists.push({ ...home.colonists[0], job: { kind: 'idle' } })
    s.charters[0].gold += S.coinsFrom
    const got = turnBrought(mark, s, [{ key: 'word:3', group: 'offer' }])
    expect([...got].sort()).toEqual(['arrive', 'coins', 'finished', 'word'])
  })

  it('an action that changes nothing in the country has no sound', () => {
    const s = ashore('sound-2')
    expect(soundFor({ t: 'setPace', pace: 'light' }, s)).toBeNull()
    expect(soundFor({ t: 'endTurn' }, s)).toBeNull()
    const st = s.settlements.find(x => x.owner === 0)!
    expect(soundFor({ t: 'autoAssign', settlement: st.id }, s)).toBe('work')
    expect(soundFor({ t: 'setBuildOrder', settlement: st.id, queue: [] }, s)).toBeNull()
  })
})

describe('the setting', () => {
  it('a new game has its sounds on at the default level, and the switch and level are saved', () => {
    const s = ashore('sound-3')
    expect(s.settings.sound).toEqual({ on: true, volume: S.defaultVolume })
    applyAction(s, { t: 'setSound', sound: { on: false } })
    applyAction(s, { t: 'setSound', sound: { volume: 0.25 } })
    const back = fromSave(JSON.parse(JSON.stringify(toSave(s))), 2)
    expect(back.settings.sound).toEqual({ on: false, volume: 0.25 })
  })

  it('a save from before there were sounds opens with them on, at the default level', () => {
    const save = JSON.parse(JSON.stringify(oldSave)) as SaveState
    expect(save.settings.sound).toBeUndefined()
    expect(fromSave(save, 2).settings.sound).toEqual({ on: true, volume: S.defaultVolume })
  })
})
