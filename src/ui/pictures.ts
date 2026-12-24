// Pictures in the DOM, from the same sheets the map draws from. Settlement screen and layout brief
// section 2, and section 6 point 2: every picture comes from a manifest through one seam, so a new
// sheet replaces a placeholder without the layout changing.
//
// A drawing is a cropped background image of its sheet, sized in percentages of its own box, so the
// layout sets its height (a CSS length, often a share of the tile or the street it stands in) and the
// drawing is right at whatever size that comes to. Its anchor, where it meets the ground, rides along
// as two custom properties, so it can be stood on a point.

import type { Colonist, GoodId, BuildingLine, UnitKind, GameState, DispatchKind } from '../sim/state'
import { BUILDING_PICTURES, type BuildingPicture } from '../render/buildings-atlas'
import { linePiece, FRAME_PIECE } from '../render/sprites'
import UNITS_ATLAS_JSON from '../../public/textures/units.json'
import { manifestFrom, type AtlasManifest } from '../render/billboards'
import { UNIT_SPRITE } from '../render/look'
import { STREET_DOORS, STREET_PERSON_DOORS } from './theme'
import { h, fmt } from './dom'
import { standingLevel } from './selectors'
import { icon, isGood, type IconSize, type IconName } from './icons'
import { facePicture } from './faces'

/** The people's sheet, as the map reads it. */
export const UNITS_SHEET: AtlasManifest = manifestFrom(UNITS_ATLAS_JSON, 'units.json')

/** One drawing from a sheet as an element `height` tall (any CSS length), as wide as the drawing's
 *  own proportions make it, cropped from the sheet as a background image. It carries its anchor as
 *  `--ax` and `--ay`, shares of its own width and height, so that
 *  `translate(calc(-1 * var(--ax)), calc(-1 * var(--ay)))` stands it with its feet on its position.
 *  A piece the sheet does not have comes back as an empty element of the same class, so a missing
 *  drawing costs its picture and nothing else. */
export function atlasPicture(sheet: AtlasManifest, name: string, height: string, cls = ''): HTMLElement {
  const el = h('i', { class: 'pic' + (cls ? ' ' + cls : ''), 'aria-hidden': 'true' })
  const p = sheet.pieces[name]
  if (!p) return el
  const [W, H] = sheet.size
  const st = el.style
  st.height = height
  st.aspectRatio = `${p.w} / ${p.h}`
  st.backgroundImage = `url("textures/${sheet.texture}")`
  // in percentages of the element, so the crop holds at any size: the sheet is drawn this many
  // times the piece's size, and a percentage position lines the piece's corner up with the box's
  st.backgroundSize = `${(W / p.w) * 100}% ${(H / p.h) * 100}%`
  st.backgroundPosition = `${W > p.w ? (p.x / (W - p.w)) * 100 : 0}% ${H > p.h ? (p.y / (H - p.h)) * 100 : 0}%`
  st.setProperty('--ax', `${(p.anchorX / p.w) * 100}%`)
  st.setProperty('--ay', `${(p.anchorY / p.h) * 100}%`)
  return el
}

// ---- the seams: one function each, for the art this screen is waiting for ------------------------

/** Which drawing stands for a colonist. Always the colonist for now. Waits for the trades sheet (the
 *  colonist holding the tool of each trade, settlement screen brief section 2, "The art this screen
 *  is waiting for"); when it arrives, the choice by job and standing is made here and nowhere else. */
export function figureFor(c: Colonist): string {
  void c
  return 'colonist'
}

/** Which drawing stands for a unit on the people's sheet: its own piece, or the one it borrows, as
 *  the map chooses (src/render/units.ts, pieceFor). */
export function unitPiece(kind: UnitKind): string | null {
  if (UNITS_SHEET.pieces[kind]) return kind
  const alias = UNIT_SPRITE.pieces[kind]
  return alias && UNITS_SHEET.pieces[alias] ? alias : null
}

/** A good as the screen marks it: its icon from src/ui/icons.svg, at any of the icon sizes. The one
 *  seam a good becomes a picture through (art direction brief section 11a, rule 6): when painted
 *  goods art exists, it is drawn here and nothing else changes. Decorative, so whatever it sits in
 *  says the good in words, as `goodWord` gives it. */
export function goodMark(g: GoodId | 'frame' | 'grievance', size: IconSize = 'inline', cls = ''): SVGSVGElement {
  return icon(g, size, cls)
}

/** Which painting stands for a building line at a tier: the one table that names them, LINE_PIECES
 *  in src/render/sprites.ts, which the map reads too (build brief "diplomacy and conquest", section
 *  5). A tier without a painting of its own draws its line's, and its name carries the difference. */
export function buildingPiece(line: BuildingLine, tier = 1): string {
  return linePiece(line, tier)
}

/** The painting of something being built: the frame the map draws at the settlement. */
export const FRAME_PICTURE = FRAME_PIECE

/** How tall a painting stands, in doors: its own height over its door's. The lander was cut to a
 *  standing person at the units' scale and not to a door, so it stands in people, a person the
 *  height the street draws one at. */
function doorsTall(p: BuildingPicture): number {
  return p.unit ? (p.h / p.door) * STREET_PERSON_DOORS : p.h / p.door
}

/** How tall a painting stands as a share of a box that is STREET_DOORS doors tall: the one scale the
 *  street and every sheet draw buildings at, so a cabin stands smaller than a meeting house and a
 *  mill larger than both. Nothing stands taller than its box: the two paintings that would, the
 *  ironworks and the shipyard, are drawn to fit it (DECISIONS.md 267). */
export function buildingShare(name: string): number {
  const p = BUILDING_PICTURES[name]
  return p ? Math.min(1, doorsTall(p) / STREET_DOORS) : 0
}

/** How wide a painting stands, as a share of the same box's height. */
export function buildingWidthShare(name: string): number {
  const p = BUILDING_PICTURES[name]
  return p ? buildingShare(name) * (p.w / p.h) : 0
}

/** One painting of a building as an element `height` tall (any CSS length), as wide as its own
 *  proportions make it. The larger pictures are a file each in public/buildings and are fetched when
 *  a screen first shows one, never before (the settlement screen, a build sheet), like the
 *  portraits. It carries its anchor as `--ax` and `--ay`, as a drawing from a sheet does. A name
 *  with no painting comes back as an empty element of the same class. */
export function paintedPicture(name: string, height: string, cls = ''): HTMLElement {
  const p = BUILDING_PICTURES[name]
  if (!p) return h('i', { class: 'pic' + (cls ? ' ' + cls : ''), 'aria-hidden': 'true' })
  const el = h('img', { class: 'pic painted' + (cls ? ' ' + cls : ''), src: `buildings/${name}.webp`, alt: '', 'aria-hidden': 'true', decoding: 'async', draggable: 'false' })
  const st = el.style
  st.height = height
  st.aspectRatio = `${p.w} / ${p.h}`
  st.setProperty('--ax', `${(p.anchorX / p.w) * 100}%`)
  st.setProperty('--ay', `${(p.anchorY / p.h) * 100}%`)
  return el
}

/** A building's painting for a sheet, standing at the foot of a box `box` tall (any CSS length) at
 *  the one scale every building is drawn at. The line's painting at its tier comes from the one
 *  table; `piece` names another, such as the frame. */
export function buildingPicture(line: BuildingLine | null, box: string, piece?: string, tier = 1): HTMLElement {
  const name = piece ?? (line ? buildingPiece(line, tier) : FRAME_PICTURE)
  const holder = h('span', { class: 'pic-box building' })
  holder.style.height = box
  if (BUILDING_PICTURES[name]) holder.append(paintedPicture(name, `calc(${box} * ${buildingShare(name).toFixed(4)})`, 'drawing'))
  return holder
}

/** A unit drawn as the map draws it, at its own size against a person `person` tall (any CSS length):
 *  the drawing's height in people is on the sheet's manifest, and a hull that borrows the trader's
 *  drawing is drawn at the share the map draws it at (UNIT_SPRITE.scale), so a lighter is a small
 *  ship and a cutter nearly a trader. Empty where the sheet has no drawing for the kind. */
export function unitPicture(kind: UnitKind, person: string): HTMLElement {
  const piece = unitPiece(kind)
  const holder = h('span', { class: 'pic-box unit' })
  const p = piece ? UNITS_SHEET.pieces[piece] : null
  if (!piece || !p) return holder
  const people = p.h / (p.personPx ?? p.h)
  const scale = UNIT_SPRITE.scale[kind] ?? 1
  holder.append(atlasPicture(UNITS_SHEET, piece, `calc(${person} * ${(people * scale).toFixed(4)})`, 'drawing'))
  return holder
}

/** A colonist standing in a box of their own, for a list of people: the figure `height` tall on its
 *  feet at the foot of the box, with its standing as chevrons beside them. */
export function personPicture(c: Colonist, height: string, cls = ''): HTMLElement {
  // somebody with a face is shown by it, their standing as chevrons at its foot (decision 316)
  if (c.face !== undefined) {
    const faced = h('span', { class: 'pic-box person faced' + (cls ? ' ' + cls : '') }, facePicture(c.face, height))
    const n = standingLevel(c)
    if (n > 0) faced.append(chevrons(n))
    return faced
  }
  const holder = h('span', { class: 'pic-box person' + (cls ? ' ' + cls : '') })
  holder.style.setProperty('--fig-box', height)
  holder.append(standingFigure(c, height))
  return holder
}

// ---- people standing, and what things make ---------------------------------------------------------

/** A colonist standing on a point: the element is the point, and the drawing stands on it with a
 *  shadow under its feet and its standing as chevrons beside them (none for a debtor, one contracted,
 *  two free, three a master). `height` is the drawing's height, any CSS length. */
export function standingFigure(c: Colonist, height: string, cls = ''): HTMLElement {
  const stand = h('span', { class: 'stand' + (c.face !== undefined ? ' faced' : '') + (cls ? ' ' + cls : '') })
  stand.style.setProperty('--fig-h', height)
  // somebody with a face is themselves here too (decision 355): the same figure in the same hat stood on
  // every tile, and a tester who had chosen each of them by face could not tell which was which
  if (c.face !== undefined) {
    stand.append(h('i', { class: 'foot-shadow', 'aria-hidden': 'true' }), facePicture(c.face, 'calc(var(--fig-h) * var(--ring-face))', 'figure'))
    const lv = standingLevel(c)
    if (lv > 0) stand.append(chevrons(lv))
    return stand
  }
  stand.append(h('i', { class: 'foot-shadow', 'aria-hidden': 'true' }), atlasPicture(UNITS_SHEET, figureFor(c), 'var(--fig-h)', 'figure'))
  const n = standingLevel(c)
  if (n > 0) stand.append(chevrons(n))
  return stand
}

/** A place a colonist could stand and nobody does: the same figure, faint, so a gap reads as a gap. */
export function emptyPlace(height: string): HTMLElement {
  const stand = h('span', { class: 'stand empty faced' })
  stand.style.setProperty('--fig-h', height)
  // a head and shoulders, as the people beside it are shown
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('class', 'figure bust')
  svg.setAttribute('viewBox', '0 0 40 40')
  svg.setAttribute('aria-hidden', 'true')
  const head = document.createElementNS(SVG, 'circle')
  head.setAttribute('cx', '20'); head.setAttribute('cy', '14'); head.setAttribute('r', '8.5')
  const body = document.createElementNS(SVG, 'path')
  body.setAttribute('d', 'M4 40 C4 29 11 24.5 20 24.5 C29 24.5 36 29 36 40 Z')
  svg.append(head, body)
  stand.append(svg)
  return stand
}

/** A unit standing on a point, drawn as the map draws it, or nothing where the sheet has no drawing
 *  for its kind. */
export function standingUnit(kind: UnitKind, height: string): HTMLElement {
  const stand = h('span', { class: 'stand unit' })
  stand.style.setProperty('--fig-h', height)
  const piece = unitPiece(kind)
  if (piece) stand.append(h('i', { class: 'foot-shadow', 'aria-hidden': 'true' }), atlasPicture(UNITS_SHEET, piece, 'var(--fig-h)', 'figure'))
  return stand
}

const SVG = 'http://www.w3.org/2000/svg'

/** Up to three chevrons, one above another, bone on a dark halo so they read on any ground. */
export function chevrons(n: number): Element {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('class', 'chev')
  svg.setAttribute('viewBox', '0 0 10 16')
  svg.setAttribute('aria-hidden', 'true')
  for (const layer of ['halo', 'ink']) {
    for (let k = 0; k < n; k++) {
      const a = 11 - k * 5
      const line = document.createElementNS(SVG, 'polyline')
      line.setAttribute('points', `1.5,${a + 3.5} 5,${a} 8.5,${a + 3.5}`)
      line.setAttribute('class', layer)
      svg.append(line)
    }
  }
  return svg
}

// ---- what leads a card, a line of the dispatch, the resume card --------------------------------
// Build brief phase 4: a leading icon by kind where one fits. The good for goods, the cannon for
// raiders and war, the frame for build orders, the colonist for people and idleness, the coin for
// money owed or due, the letter for Word and passage, the seal for signatories, the banner for rivals
// in the rival's own colour, the flame for the declaration. Where nothing fits there is no icon, and
// the card's coloured edge says its kind as it always has.

/** A queue card's group, by the icon that leads it. */
const QUEUE_ICONS: Record<string, IconName> = {
  hunger: 'food', spoilage: 'crate', haulStopped: 'crate', orderBlocked: 'crate', orderUnsat: 'crate',
  demand: 'coin', firstConsignment: 'coin',
  sail: 'cannon', threat: 'cannon', wave: 'cannon', muster: 'cannon', blockade: 'cannon',
  tense: 'banner', unitContact: 'banner',
  buildEmpty: 'frame', buildBlocked: 'frame',
  idle: 'colonist', unitIdle: 'colonist', growthAsk: 'colonist',
  signatory: 'seal', declaration: 'resolve', meeting: 'grievance', learn: 'sprout',
  // what is not working, and what is going to waste (src/sim/problems.ts)
  buildStalled: 'frame', inputWasted: 'crate', workerWasted: 'colonist', masterMisplaced: 'colonist',
  schoolStalled: 'colonist', schoolFutile: 'colonist', schoolIdle: 'colonist', schoolEmpty: 'colonist', machineStarved: 'instruments',
  purposeLost: 'sprout', exploreDone: 'colonist', haulEmpty: 'crate',
  // the Crew: ground their wardens ride against, and a warden unpaid
  riders: 'swords', wardenUnpaid: 'shield',
  // diplomacy: a first meeting in the bar (in the queue's list it is led by the speaker's badge)
  firstMeeting: 'seal',
  // war and conquest (in the queue's list a card about a charter is led by its badge)
  fall: 'keys', surrender: 'siege', garrison: 'siege', held: 'keys', empty: 'colonist', siegeShort: 'siege',
  // word with a deadline that would be war (in the queue's list it is led by the speaker's badge)
  ultimatum: 'ultimatum',
  // an old place somebody has reached (src/sim/finds.ts)
  find: 'map',
}

/** The goals of the ladder (src/sim/guide.ts), by the icon that leads each one's card. */
const GOAL_ICONS: Record<string, IconName> = {
  ashore: 'sail', fed: 'food', building: 'frame', coast: 'sail', cargo: 'crate', look: 'colonist', shop: 'linen', newcomer: 'colonist', second: 'banner',
  made: 'crate', met: 'map', agreement: 'treaty', grow: 'colonist', tooling: 'tooling', demand: 'coin', signatory: 'seal',
}

/** The first good a sentence names, gold aside: in a sentence gold is as often money as the good. */
function goodNamed(text: string): GoodId | null {
  for (const m of text.toLowerCase().matchAll(/[a-z]+/g)) if (m[0] !== 'gold' && isGood(m[0])) return m[0]
  return null
}

/** A banner in a charter's own colour, or in the colour of the words round it. */
function bannerFor(s: GameState, charter: number | null, size: IconSize): SVGSVGElement {
  const el = icon('banner', size)
  const c = charter !== null ? s.charters[charter] : undefined
  if (c && !c.player) el.style.color = c.colour
  return el
}

/** What leads a queue card: its good where it is about one (the dumping card names it in its key),
 *  else the icon for its kind. */
export function queueIcon(s: GameState, group: string, key: string, size: IconSize = 'tile'): SVGSVGElement | null {
  if (group === 'dumping') { const g = key.split(':')[1]; if (g && isGood(g)) return icon(g, size) }
  if (group === 'tense' || group === 'warning') return bannerFor(s, Number(key.split(':')[1]), size)
  // the goal the player is on, by what it is about; a boat's own card wears a sail, not a person
  if (key.startsWith('goal:')) return icon(GOAL_ICONS[key.slice(5)] ?? 'sprout', size)
  if (group === 'unitIdle') { const u = s.units.find(x => `unitIdle:${x.id}` === key); if (u && (u.kind === 'lighter' || u.kind === 'trader' || u.kind === 'cutter' || u.kind === 'raider' || u.kind === 'lander')) return icon('sail', size) }
  const name = QUEUE_ICONS[group]
  return name ? icon(name, size) : null
}

/** What leads a line of the dispatch: the good it names where it is about goods, the letter for
 *  passage and Word, the seal for a signature, the flame for the declaration, else its kind's. */
export function dispatchIcon(s: GameState, kind: DispatchKind, text: string, size: IconSize = 'tile'): SVGSVGElement | null {
  if (kind === 'goal') return icon('tick', size)
  if (/passage|\bWord\b/.test(text)) return icon('word', size)
  if (/\bsignator|\bsigned\b|\bsigns\b/i.test(text)) return icon('seal', size)
  if (/declar/i.test(text) && kind !== 'war') return icon('resolve', size)
  const good = kind === 'market' || kind === 'loss' || kind === 'predecessor' || kind === 'note' || kind === 'event' ? goodNamed(text) : null
  if (good) return icon(good, size)
  switch (kind) {
    case 'market': case 'company': return icon('coin', size)
    case 'loss': return icon('crate', size)
    case 'growth': return icon('colonist', size)
    case 'build': return icon('frame', size)
    case 'rival': return bannerFor(s, s.charters.findIndex(c => !c.player && text.includes(c.name)), size)
    case 'war': return icon('cannon', size)
    case 'predecessor': return icon('sprout', size)
    default: return null
  }
}

/** "Turns into", between what goes into a building and what comes out: a small arrow in the colour of
 *  the words around it. */
export function intoArrow(): Element {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('class', 'into')
  svg.setAttribute('viewBox', '0 0 16 10')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(SVG, 'path')
  path.setAttribute('d', 'M1.5 5 H13.5 M9.5 1.5 L13.5 5 L9.5 8.5')
  svg.append(path)
  return svg
}

/** What something makes, as a small pill: the good's icon and the number (rule 1: three food is the
 *  food icon and a 3). Faint for what a tile could make if someone worked it. The pill sits inside
 *  a control that says the good in words. */
export function yieldPill(n: number, good: GoodId | 'frame' | 'grievance', faint = false): HTMLElement {
  return h('span', { class: 'pill' + (faint ? ' faint' : '') }, goodMark(good, 'pill'), h('b', {}, fmt(n)))
}
