// What a new game costs on the wire. Architecture brief section 4 sets the budget (a complete game
// under about 800 kB compressed) and section 8 the rule: nothing that can wait is fetched before the
// first frame. This builds the game, serves the build, opens it on a phone-sized page as a first
// visit, and lists every request in two groups: those begun before the first frame was drawn, which
// are the initial payload, and those begun after it. Then it opens a settlement's screen and lists
// what that fetched. Text is counted as gzip would send it, as Cloudflare Pages does; pictures, fonts
// and sound as they are.
//
// Run with:  CHROMIUM=/opt/pw-browsers/chromium node scripts/payload.mjs
//            PORT=5472 ...   where the usual port is taken

import { chromium } from 'playwright'
import { build, preview } from 'vite'
import { gzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'

// the key the game keeps its save under (src/io/save.ts)
const STORAGE_KEY = 'fairholm.save.v2'

const PORT = Number(process.env.PORT) || 5219
await build({ logLevel: 'silent' })
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'silent' })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})
const phone = { viewport: { width: 393, height: 742 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }

/** Every request a page made to the game's own server, with when it began on the page's clock and
 *  what it weighs on the wire. */
function watch(page) {
  const sizes = new Map()
  page.on('response', async (r) => {
    const url = new URL(r.url())
    if (url.origin !== `http://localhost:${PORT}`) return
    let bytes = 0, stream = false
    try {
      const body = await r.body()
      const text = /\.(js|css|html|json|svg|txt)$/.test(url.pathname) || url.pathname === '/'
      bytes = text ? gzipSync(body).length : body.length
    } catch { bytes = Number(r.headers()['content-length'] || 0); stream = true }
    sizes.set(url.pathname, { bytes, stream })
  })
  return async () => {
    const timed = await page.evaluate(() => [
      { path: '/', start: 0 },
      ...performance.getEntriesByType('resource').map(e => ({ path: new URL(e.name).pathname, start: e.startTime })),
    ])
    return timed.filter(t => sizes.has(t.path)).map(t => ({ ...t, ...sizes.get(t.path) }))
  }
}

// a first visit: nothing stored. The first frame is the first animation frame that runs once the
// game exists; the sheets are asked for two frames after that (src/render/billboards.ts)
const mark = () => {
  const raf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = (cb) => raf((t) => { cb(t); if (window.fairholm && window.firstFrameAt === undefined) window.firstFrameAt = performance.now() })
}
const ctx = await browser.newContext(phone)
await ctx.addInitScript(mark)
const page = await ctx.newPage()
const requests = watch(page)
await page.goto(`http://localhost:${PORT}/`)
await page.waitForFunction(() => window.firstFrameAt !== undefined, null, { timeout: 60000 })
await page.waitForTimeout(4000)
const firstFrame = await page.evaluate(() => window.firstFrameAt)
const boot = await requests()
await ctx.close()

// a later visit with a saved game waiting (the schema 2 save the tests keep): what a settlement's
// screen fetches when it first opens
const save = readFileSync('tests/fixtures/save-schema2-main-d7ffd8f.json', 'utf8')
const ctx2 = await browser.newContext(phone)
await ctx2.addInitScript(({ key, save }) => { if (!localStorage.getItem(key)) localStorage.setItem(key, save) }, { key: STORAGE_KEY, save })
const page2 = await ctx2.newPage()
const requests2 = watch(page2)
await page2.goto(`http://localhost:${PORT}/`)
await page2.waitForFunction(() => !!window.fairholm && !!window.fairholm.state, null, { timeout: 60000 })
await page2.waitForTimeout(3000)
const opened = await page2.evaluate(() => {
  const a = window.fairholm
  const st = a.state.settlements.find(x => x.owner === 0)
  if (!st) return null
  a.open({ kind: 'settlement', id: st.id })
  return performance.now()
})
await page2.waitForTimeout(2500)
const later = await requests2()

const kb = (n) => (n / 1024).toFixed(1).padStart(7) + ' kB'
const list = (title, rows) => {
  console.log(`\n${title}`)
  let total = 0
  for (const r of rows) { console.log(`  ${kb(r.bytes)}  ${r.path}${r.stream ? '  (streamed; its whole length)' : ''}`); total += r.bytes }
  console.log(`  ${kb(total)}  in ${rows.length} requests`)
  return total
}
const initial = list('Before the first frame (the initial payload)', boot.filter(r => r.start <= firstFrame))
list('After the first frame, with nothing touched', boot.filter(r => r.start > firstFrame))
if (opened !== null) list('On first opening a settlement\'s screen', later.filter(r => r.start > opened))
else console.log('\nThe saved game has no settlement to open.')
console.log(`\ninitial payload ${kb(initial).trim()} against a budget of about 800 kB`)

await browser.close()
await new Promise(done => server.httpServer.close(done))
