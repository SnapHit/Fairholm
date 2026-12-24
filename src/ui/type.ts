// A trial of typefaces, for as long as it takes the owner to choose one (DECISIONS.md 288). The address
// picks a pair (`?type=3`), the choice is kept on the device so the game opens in it from then on, and
// `?type=1` goes back to the one the game ships with. Only a trial pair's own files are ever fetched,
// and the interface keeps the face it has until they are in, so nothing is drawn twice.

import { TYPE_TRIALS } from './theme'

const KEY = 'fairholm.type'

function chosen(): string {
  const asked = new URLSearchParams(location.search).get('type')
  try {
    if (asked !== null) localStorage.setItem(KEY, asked)
    return asked ?? localStorage.getItem(KEY) ?? '1'
  } catch { return asked ?? '1' }
}

/** Put the chosen pair on. Does nothing for the face the game ships with. */
export function installType(root: HTMLElement = document.documentElement) {
  const set = TYPE_TRIALS[chosen()]
  if (!set || typeof FontFace === 'undefined') return
  const faces = set.files.map(f => new FontFace(f.family, `url("/fonts/trial/${f.file}.woff2") format("woff2")`, { weight: f.weight }))
  Promise.all(faces.map(f => f.load())).then(loaded => {
    for (const f of loaded) document.fonts.add(f)
    for (const [k, v] of Object.entries(set.tokens)) root.style.setProperty(k, v)
  }).catch(() => { /* offline or missing: the face the game ships with stays */ })
}
