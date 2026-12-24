// The settlers' faces (docs/builds/first-forty-turns.md section 6, SHIP-5): one table from a face's
// number to its painting, and the one place a face is drawn. The paintings are packed small by
// scripts/pack-settlers.py into public/settlers and fetched only when a sheet first shows one, so
// none is in the first payload. Whoever stands in for a face that cannot be loaded, or has not come
// yet, is the settler's figure, which is already on the page.
//
// A face is shown wherever somebody is chosen, arrives or is met as a person. Never on the map: the
// figures there have no faces, and stay as they are.

import { h } from './dom'
import { atlasPicture } from './pictures'
import { UNITS_SHEET } from './pictures'
import { faceId } from '../sim/people'

/** The faces that have come, so one drawn again does not show the figure first. */
const loaded = new Set<string>()

/** Where a face's painting is, by its number, or null where the number has none. */
export function faceSrc(face: number | undefined): string | null {
  const id = faceId(face)
  return id ? `settlers/${id}.webp` : null
}

/** Somebody's face in a square `size` across (any CSS length), with the settler's figure standing
 *  in until the painting has come, and for good if it never does. */
export function facePicture(face: number | undefined, size: string, cls = ''): HTMLElement {
  const box = h('span', { class: 'face' + (cls ? ' ' + cls : ''), 'aria-hidden': 'true' })
  box.style.setProperty('--face', size)
  const src = faceSrc(face)
  const known = src !== null && loaded.has(src)
  if (!known) box.append(h('span', { class: 'stand-in' }, atlasPicture(UNITS_SHEET, 'colonist', 'calc(var(--face) * 0.9)', 'figure')))
  if (src) {
    const img = h('img', { src, alt: '', decoding: 'async', draggable: 'false' }) as HTMLImageElement
    if (known) box.classList.add('come')
    img.addEventListener('load', () => { loaded.add(src); box.classList.add('come') })
    img.addEventListener('error', () => img.remove())
    box.append(img)
  }
  return box
}
