// An old place's own sheet, and how it comes up. docs/builds/first-forty-turns.md section 7,
// src/sim/finds.ts, decisions FIND-1 to FIND-9.
//
// Like a first meeting's: the painting large at the head, a few sentences, and two or three choices,
// each with what it does said under it before it is taken. It comes up by itself once, with the
// sound of a spade on old iron, the turn somebody of the player's first stands beside the place.
// Put away, its card in the queue carries the same choices for two turns and then lapses; left for
// now, it is quiet. Nothing here has to be answered, and End turn is never refused for it.
//
// A find seen and not yet reached opens too, from a tap on its picture: the painting, where it is,
// and how to send somebody. What was written there is not shown until somebody has been.
//
// The paintings are public/finds/<kind>.webp (scripts/pack-buildings.py), fetched when a sheet first
// shows one and never in the first payload.

import type { GameState, Find } from '../sim/state'
import { C } from '../sim/constants'
import { findsOf, findSeen, findScript, findWords, findDone, findsTold, besideFind, FIND_NAMES } from '../sim/finds'
import { compass } from '../sim/autopilot'
import { dist } from '../sim/worldgen'
import { FIND_PICTURES } from '../render/buildings-atlas'
import { h, button, plural } from './dom'
import { section } from './sheets'
import type { App } from './app'

/** The painting, at the size its file is, so the sheet does not jump when it arrives. */
function painting(f: Find): HTMLElement {
  const pic = FIND_PICTURES[f.kind]
  return h('div', { class: 'find-pic' + (f.done ? ' done' : '') },
    h('img', { src: `finds/${f.kind}.webp`, alt: '', width: String(pic?.w ?? 808), height: String(pic?.h ?? 560), decoding: 'async', draggable: 'false' }))
}

/** Where a find lies, from the player's nearest settlement. */
function whereLine(s: GameState, f: Find): string {
  const w = s.world.width
  const own = s.settlements.filter(x => x.owner === 0)
  if (!own.length) return ''
  const near = own.reduce((a, b) => dist(w, a.tile, f.tile) <= dist(w, b.tile, f.tile) ? a : b)
  const d = dist(w, near.tile, f.tile)
  return d <= 1 ? `Beside ${near.name}` : `${plural(d, 'tile')} ${compass(w, near.tile, f.tile)} of ${near.name}`
}

/** Take one of a find's choices from its sheet or its card. One whose outcome is a toss of the dice
 *  cannot be undone and tried again; nor, as ever, can one that showed new ground. The sheet stays
 *  up and says what came of it. */
export function takeFind(app: App, f: Find, choice: string, label: string) {
  const dice = findScript(app.state, f).choices.find(c => c.id === choice)?.dice
  if (!app.dispatch({ t: 'find', find: f.id, choice }, dice ? undefined : label)) return
  if (app.sheet.kind !== 'find') app.open({ kind: 'find', id: f.id })
}

/** Leave a find for now: its card goes, whoever was exploring goes on, and the sheet is put away. */
export function leaveFind(app: App, f: Find) {
  if (app.dispatch({ t: 'find', find: f.id, choice: 'leave' }) && app.sheet.kind === 'find') app.closeSheet()
}

export function findSheet(app: App, s: GameState, id: number): HTMLElement {
  const f = findsOf(s).find(x => x.id === id)
  if (!f || !findSeen(s, f) || f.done?.choice === 'built') return app.renderQueue()
  const names = FIND_NAMES[f.kind]
  const here = besideFind(s, f)
  const been = f.opened !== undefined || !!f.done
  const head = h('div', { class: 'find-head' }, h('div', { class: 'name' }, names.title), h('div', { class: 'where' }, whereLine(s, f)))
  const panel = h('div', { class: 'panel meeting find' }, painting(f), head)
  if (!been) {
    // seen, and nobody has been: what it is from here, and how to send somebody
    panel.append(
      h('p', { class: 'mt-words far' }, `From here it is ${names.a}, and nobody of yours has been to it.`),
      h('p', { class: 'mt-note left' }, 'Choose somebody on the map, press and hold this place, and let go to send them. A boat can come alongside one on a shore.'))
    return panel
  }
  panel.append(h('p', { class: 'mt-words' }, findWords(f)))
  if (f.done) {
    // what was done, and what came of it: the line the dispatch got that turn
    const came = [...s.dispatch].reverse().find(d => d.tile === f.tile && d.turn === f.done!.turn && d.kind !== 'goal')
    panel.append(h('div', { class: 'find-done' }, h('b', {}, findDone(f)), came ? h('span', {}, came.text) : null))
  } else if (here) {
    const script = findScript(s, f)
    if (script.note) panel.append(h('p', { class: 'mt-note left' }, script.note))
    panel.append(h('div', { class: 'mt-answers' }, script.choices.map(c =>
      h('button', { class: 'answer', type: 'button', onClick: () => takeFind(app, f, c.id, c.label) }, h('b', {}, c.label), h('span', {}, c.effect)))))
    panel.append(h('div', { class: 'find-foot' }, button('Leave it for now', () => leaveFind(app, f), 'ghost'), h('span', { class: 'muted' }, 'It keeps. Come back to it when you like.')))
  } else {
    panel.append(h('p', { class: 'mt-note left' }, 'Nobody of yours is here now. Choose somebody on the map, press and hold this place, and let go to send them back.'))
  }
  // what the other old places have told, in the order they were found
  const told = findsTold(s).filter(x => x !== f)
  if (told.length) panel.append(section(`What the old places have told · ${told.length + (f.done ? 1 : 0)} of ${findsOf(s).length}`,
    ...told.map(x => h('div', { class: 'find-told', role: 'button', onClick: () => app.open({ kind: 'find', id: x.id }) }, h('b', {}, FIND_NAMES[x.kind].title), h('span', {}, findWords(x))))))
  return panel
}

/** The finds whose sheets have come up by themselves, by world, find and turn: each does once, and an
 *  Undo of something else does not bring one back. */
const shown = new Set<string>()

/** Put the find somebody has just reached in front of the player: its sheet over the map, the place
 *  in the strip above it, and the sound of a spade on old iron. Once a find, on the turn it opens and
 *  when the screen is free (the app says when). */
export function showFind(app: App) {
  if (!C.flags.finds) return
  const s = app.state
  const f = findsOf(s).find(x => x.opened === s.turn && !x.done && x.left === undefined)
  if (!f) return
  const key = `${s.seed}:${f.id}:${f.opened}`
  if (shown.has(key)) return
  shown.add(key)
  app.turns.stop()
  app.open({ kind: 'find', id: f.id })
  app.showAboveSheet(f.tile)
  app.sound.play('find')
}
