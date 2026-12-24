// A phone sized browser on this worktree's own dev server, for the shot rigs of the first forty turns
// build (docs/builds/first-forty-turns.md). One rig at a time: the machine has two cores.
//
//   const rig = await boot({ width: 393, height: 742, seed: 'new-3' })
//   await rig.orange()   // press the orange button, as somebody new would
//   await rig.close()

import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { fingers } from './touch.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export async function boot({ width = 393, height = 742, seed = 'new-0', port = 5311, rootFont = null, query = '' } = {}) {
  const server = await createServer({ root, configFile: resolve(root, 'vite.config.ts'), server: { port, strictPort: true }, logLevel: 'silent' })
  await server.listen()
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', e => errs.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()) })
  await page.goto(`http://localhost:${port}/?seed=${encodeURIComponent(seed)}${query}`, { waitUntil: 'commit' })
  await page.waitForFunction(() => !!window.fairholm?.state, null, { timeout: 90000 })
  if (rootFont) await page.addStyleTag({ content: `html { font-size: ${rootFont}px !important; }` })
  const finger = fingers(await ctx.newCDPSession(page), page, { holdMs: await page.evaluate(async () => (await import('/src/ui/theme.ts')).HOLD_MS) })
  const settle = async (ms = 500) => {
    await page.waitForFunction(() => !window.fairholm.scene.cam.glideTarget && !window.fairholm.scene.moving, null, { timeout: 20000 }).catch(() => {})
    await page.waitForTimeout(ms)
  }
  const shot = (path) => page.screenshot({ path, type: path.endsWith('.png') ? 'png' : 'jpeg', ...(path.endsWith('.png') ? {} : { quality: 82 }) })
  const close = async () => { await browser.close(); await server.close() }
  return { page, finger, settle, shot, close, errs }
}

/** A new game on a named seed, on a first game's terms, as the page would begin one. */
export async function fresh(page, seed) {
  await page.evaluate(async (seed) => {
    const { createGame } = await import('/src/sim/actions.ts')
    const a = window.fairholm
    a.scene.finishMove()
    a.state = createGame(seed, {}, 7)
    a.undoStack = []; a.route = null; a.pick = null; a.sheetHistory = []
    a.scene.cam.view.selectedTile = null; a.scene.cam.view.activeUnit = null
    a.scene.rebuild(a.state, 'full')
    a.beginArrival()
  }, seed)
  await page.waitForTimeout(1500)
}

/** What somebody would read off the screen, as text, for a log beside the pictures. */
export function reading(page) {
  return page.evaluate(() => {
    const a = window.fairholm, s = a.state, m = s.settlements.filter(x => x.owner === 0)
    const text = (q) => document.querySelector(q)?.textContent?.replace(/\s+/g, ' ').trim() ?? null
    return {
      turn: s.turn, goal: text('#hud .intent'), bar: text('#queuebar'), orange: text('#queuebar .btn.primary'),
      over: document.querySelector('#overlay.show') ? text('#overlay') : null, sheet: a.sheetShowing() ? a.sheet.kind : null,
      toast: text('#toast.show'), people: m.map(x => x.colonists.length),
      jobs: m[0]?.colonists.map(c => c.job.good ?? c.job.line ?? c.job.kind).join(' ') ?? null,
      queue: m[0] ? m[0].buildQueue.map(b => b.line).join(' ') + (m[0].building ? ` [${m[0].building.id.line} ${m[0].building.frame}]` : '') : null,
      gold: Math.round(s.charters[0].gold),
    }
  })
}
