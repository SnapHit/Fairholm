// The full screen button. A pill in the accent that breathes over the map until the game is full
// screen, and comes back when it is not. It is there only where the browser can put the page full
// screen (not an iPhone's Safari, which cannot) and the page is not full screen already. Where it
// sits, in each orientation and on the settlement screen, is the stylesheet's (DECISIONS.md 282).

import { h } from './dom'

type FullDoc = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null }
type FullEl = HTMLElement & { webkitRequestFullscreen?: () => void }

/** Whether the browser can put the page full screen at all. */
function available(): boolean {
  const d = document as FullDoc, el = document.documentElement as FullEl
  return !!((d.fullscreenEnabled && typeof el.requestFullscreen === 'function') ||
    (d.webkitFullscreenEnabled && typeof el.webkitRequestFullscreen === 'function'))
}

/** Whether the page is full screen now, by the API or by an app launched full screen. */
function showing(): boolean {
  const d = document as FullDoc
  if (d.fullscreenElement || d.webkitFullscreenElement) return true
  return typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: fullscreen)').matches
}

function enter() {
  const el = document.documentElement as FullEl
  try {
    if (typeof el.requestFullscreen === 'function') el.requestFullscreen({ navigationUI: 'hide' }).catch(() => { /* refused: the button stays */ })
    else el.webkitRequestFullscreen?.()
  } catch { /* refused: the button stays */ }
}

// four corners opening outward, drawn in the button's own colour
const CORNERS = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'

/** Make the button, and keep `fs-offer` on the root while it is wanted. A tap on it is its own: the
 *  map lies under it and never hears it. */
export function mountFullscreen(root: HTMLElement): HTMLElement {
  const button = h('button', { id: 'fullscreen', type: 'button', 'aria-label': 'Full screen', onClick: enter },
    h('span', { class: 'glyph', html: CORNERS }), h('span', { class: 'say' }, 'Full screen'))
  button.addEventListener('pointerdown', (e) => e.stopPropagation())
  const update = () => root.classList.toggle('fs-offer', available() && !showing())
  document.addEventListener('fullscreenchange', update)
  document.addEventListener('webkitfullscreenchange', update)
  if (typeof window.matchMedia === 'function') window.matchMedia('(display-mode: fullscreen)').addEventListener?.('change', update)
  update()
  return button
}
