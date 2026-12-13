// The interface at its own size on a phone whose browser lays the page out wider than its screen.
//
// Chrome on Android with Desktop site on, and anything else that ignores the viewport tag, lays the
// page out 980 pixels wide whatever the screen and shrinks it to fit: on a phone held upright every
// word and control is drawn at two fifths of its size, and the settlement screen is a small ring, a
// gap and a small street. The root is zoomed by as much as the layout is wider than the window, so
// the interface is laid out at the window's own width and drawn at its own size. A page the browser
// lays out at the window's width, every desktop browser among them, is never touched. DECISIONS.md 281.
//
// Under the zoom a pointer's clientX and clientY, and every getBoundingClientRect, are in the
// browser's layout pixels, while the interface's own pixels (style lengths, clientWidth and
// offsetWidth, a ResizeObserver's sizes, the camera's view) are those divided by the zoom.
// `fitZoom` is the factor between the two, and each place that reads a pointer or a rect turns it
// into the interface's pixels with `fromClient`.

import { FIT_FROM_RATIO } from './theme'

/** The browser's layout pixels to one of the interface's own: 1 unless the root is zoomed. */
export let fitZoom = 1

/** A length read from a pointer event or a rect, in the interface's own pixels. */
export function fromClient(px: number): number {
  return px / fitZoom
}

/** How many times wider the browser lays the page out than the window it shows it in, or 1 when that
 *  is too little to be anything but a page laid out as it should be. */
function measure(): number {
  const vv = window.visualViewport
  if (!vv || !(vv.width > 0) || !(vv.scale > 0)) return 1
  // the layout viewport, which neither a pinch nor the zoom changes, against the window's width at a
  // scale of one, which a pinch leaves as it was
  const ratio = document.documentElement.clientWidth / (vv.width * vv.scale)
  return ratio >= FIT_FROM_RATIO ? ratio : 1
}

let unitsWritten = ''

/** Zoom the root to fit the window, or take the zoom away; true when the zoom changed. Viewport units
 *  inside a zoom are zoomed as well, so while it is zoomed the theme's --vw and --vh are written as
 *  the window's own size in the interface's pixels. */
export function refit(): boolean {
  const k = measure()
  const root = document.documentElement
  const changed = Math.abs(k - fitZoom) > 0.005
  if (changed) {
    fitZoom = k
    if (k === 1) root.style.removeProperty('zoom')
    else root.style.setProperty('zoom', k.toFixed(4))
  }
  const units = k === 1 ? '1vw 1vh' : `${(root.clientWidth / k / 100).toFixed(3)}px ${(root.clientHeight / k / 100).toFixed(3)}px`
  if (units !== unitsWritten) {
    unitsWritten = units
    const [vw, vh] = units.split(' ')
    root.style.setProperty('--vw', vw)
    root.style.setProperty('--vh', vh)
  }
  return changed
}
