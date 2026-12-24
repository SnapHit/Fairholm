// Headless browser smoke test against the acceptance checks in build-specification section 15.
// Run with: node scripts/smoke.mjs   (needs playwright's chromium installed)
// Screenshots land in ./shots unless OUT says otherwise; CHROMIUM points at a browser if
// playwright's own download is missing. scripts/shots.mjs is the companion that looks at the
// layout and the settlement screen rather than the acceptance checks.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdirSync } from 'node:fs'
import { fingers } from './touch.mjs'
const OUT = process.env.OUT || 'shots'
mkdirSync(OUT, { recursive: true })
const server = await createServer({ server: { port: 5179, strictPort: true }, logLevel: 'silent' })
await server.listen()
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const errors = []
async function newPage(viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const page = await ctx.newPage()
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')))
  page.on('console', m => { if (m.type() === 'error') errors.push('console.error: ' + m.text()) })
  return { ctx, page }
}
const results = []
const check = (name, ok, note = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${note ? ' (' + note + ')' : ''}`) }

// The boot is timed by the page's own clock, from the start of its navigation to the moment the game
// is there and has drawn its first frames (the app draws as it is made). It used to be timed by this
// script's clock round `page.goto` and a poll, which adds the page's load event and the driver's
// own round trips to a browser busy rendering in software: measured on five loads, the game was
// there at 1.0 to 1.5 seconds by the page's clock while this script's clock read 1.8 to 3.9. That
// difference, not the game, is what passed on one run and failed on the next (DECISIONS.md 237)
let { ctx, page } = await newPage({ width: 390, height: 844 })
await page.addInitScript(() => {
  window.__bootMs = null
  const id = setInterval(() => {
    const a = window.fairholm
    if (a && a.state && a.scene.renderer.info.render.frame > 0) { window.__bootMs = Math.round(performance.now()); clearInterval(id) }
  }, 5)
})
await page.goto('http://localhost:5179/', { waitUntil: 'commit' })
await page.waitForFunction(() => !!window.fairholm && window.fairholm.state && window.__bootMs !== null, null, { timeout: 30000 })
const bootMs = await page.evaluate(() => window.__bootMs)
// the player's finger, as real touches through the devtools protocol (scripts/touch.mjs)
const finger = fingers(await ctx.newCDPSession(page), page, { holdMs: await page.evaluate(async () => (await import('/src/ui/theme.ts')).HOLD_MS) })
check('1 coastline within about a second', bootMs < 2500, bootMs + ' ms to boot')
await page.waitForTimeout(800)
// 2: the game opens at sea, in fog, with the lines over the shot; nothing is offered
const pre = await page.evaluate(() => {
  const s = window.fairholm.state
  return {
    turn: s.turn, lander: !!s.units.find(u => u.owner === 0 && u.kind === 'lander'), settlements: s.settlements.filter(x => x.owner === 0).length,
    lines: document.querySelectorAll('#opening .line').length, sheet: window.fairholm.sheet.kind, chooser: document.querySelectorAll('.card.tappable').length,
    explored: s.world.tiles.filter(t => t.explored).length / s.world.tiles.length,
  }
})
check('2 opens at sea in fog with the lines, nothing offered', pre.turn === 1 && pre.lander && pre.settlements === 0 && pre.lines === 5 && pre.chooser === 0 && pre.explored < 0.25, JSON.stringify(pre))
await page.screenshot({ path: `${OUT}/shot-arrival.png` })
// the first tap anywhere takes the lines away and starts the music
await page.touchscreen.tap(195, 300)
await page.waitForTimeout(1200)
// the lines are gone the moment the tap lands; the element follows after its fade, on a timer a
// loaded machine can hold up, so the check reads the state and not the timer
const tapped = await page.evaluate(() => ({ showing: window.fairholm.opening ? window.fairholm.opening.showing : false, fading: !!document.querySelector('#opening.gone'), gone: !document.querySelector('#opening'), music: window.fairholm.music.position > 0 || window.fairholm.music.playing }))
check('2 the first tap dismisses the lines', !tapped.showing && (tapped.gone || tapped.fading), JSON.stringify(tapped))
// one move, by the player's own gestures as real touches: a tap on the lander, which brings its
// card up in the queue bar's place, then a press and hold on the water toward the coast, a turn's
// sailing along the way, which shows the course and moves nothing, then letting go, which sails it
const landerAt = () => page.evaluate(() => {
  const a = window.fairholm, s = a.state, w = s.world.width
  const l = s.units.find(u => u.owner === 0 && u.kind === 'lander')
  return l ? a.scene.cam.worldToScreen((l.tile % w) + 0.5, Math.floor(l.tile / w) + 0.5) : null
})
// a tap anywhere on the lander's picture chooses it; up to three taps, in case one lands while the
// camera is still settling
const landerChosen = () => page.evaluate(() => { const a = window.fairholm; return a.scene.cam.view.activeUnit === a.state.units.find(u => u.owner === 0 && u.kind === 'lander')?.id })
let lp = null
for (let k = 0; k < 3; k++) {
  if (await landerChosen()) break
  lp = await landerAt()
  await page.touchscreen.tap(lp[0], lp[1])
  await page.waitForFunction(() => document.getElementById('queuebar').classList.contains('carded'), null, { timeout: 2000 }).catch(() => {})
}
await page.waitForFunction(() => !window.fairholm.scene.cam.glideTarget && !window.fairholm.scene.moving, null, { timeout: 10000 }).catch(() => {})
await page.waitForTimeout(400)
// The heading: straight at the nearest land, read from the world as a player who guessed right would
// have guessed it, as far as one turn's sailing goes. (It used to be the first leg of the machine's
// way to the best site, which on some worlds runs along the coast out of sight of it, so the move
// sighted no land.) The map is put where the lander and the end of that leg both stand clear of the
// band along each edge of the free map where a held finger scrolls it (feel brief section 4): held
// in that band the map moves under the still finger and the course follows it, so the end plotted
// when the hold engaged was not the end when the finger lifted, and the lander stopped a tile past
const aim = await page.evaluate(async () => {
  const a = window.fairholm, s = a.state, w = s.world.width
  const { C } = await import('/src/sim/constants.ts')
  const { findPath } = await import('/src/sim/units.ts')
  const lander = s.units.find(u => u.owner === 0 && u.kind === 'lander')
  const far = (p, q) => Math.max(Math.abs(p % w - q % w), Math.abs(Math.floor(p / w) - Math.floor(q / w)))
  let land = -1
  for (let t = 0; t < s.world.tiles.length; t++) if (s.world.tiles[t].terrain !== 'water' && (land < 0 || far(t, lander.tile) < far(land, lander.tile))) land = t
  if (land < 0) return { skipped: 'no land' }
  // the water beside that land, and the way to it as the game plans it on what the player knows
  let shore = -1
  for (let t = 0; t < s.world.tiles.length; t++) if (s.world.tiles[t].terrain === 'water' && far(t, land) === 1 && (shore < 0 || far(t, lander.tile) < far(shore, lander.tile))) shore = t
  const path = shore >= 0 ? findPath(s, lander, lander.tile, shore) : null
  if (!path || !path.length) return { skipped: 'no way to the coast' }
  const k = Math.min(lander.moves, path.length)
  const end = path[k - 1]
  // the camera between the two, close enough in that both are inside the band
  const mid = Math.round((Math.floor(lander.tile / w) + Math.floor(end / w)) / 2) * w + Math.round(((lander.tile % w) + (end % w)) / 2)
  a.scene.cam.stop()
  a.scene.cam.centreOn(mid, 40)
  a.scene.draw(false)
  a.refresh()
  const free = a.freeArea()
  const band = C.feel.edgeScrollPx + 8
  const [sx, sy] = a.scene.cam.worldToScreen((end % w) + 0.5, Math.floor(end / w) + 0.5)
  const inside = sx >= free.left + band && sx <= free.right - band && sy >= free.top + band && sy <= free.bottom - band
  return { best: inside ? { sx, sy, k } : null, end, toLand: far(land, lander.tile), card: document.getElementById('queuebar').classList.contains('carded'), active: a.scene.cam.view.activeUnit, land: s.world.tiles.filter(t => t.explored && t.terrain !== 'water').length }
})
await page.waitForFunction(() => !window.fairholm.scene.cam.glideTarget && !window.fairholm.scene.moving, null, { timeout: 10000 }).catch(() => {})
await page.waitForTimeout(300)
let sailed = { skipped: aim.skipped }
if (!aim.skipped && aim.best) {
  const before = await page.evaluate(() => window.fairholm.state.units.find(u => u.owner === 0 && u.kind === 'lander').tile)
  // the hold shows the course and moves nothing
  // whether a move is drawn travelling, caught as it starts: a short move can be over before a
  // software renderer has drawn more than a frame or two
  await page.evaluate(() => { window.__sawMoving = false; const sc = window.fairholm.scene; const real = sc.animateMoves.bind(sc); sc.animateMoves = (...args) => { const r = real(...args); if (sc.moving) window.__sawMoving = true; return r } })
  await finger.press(aim.best.sx, aim.best.sy)
  // the camera at rest under the still finger before the course is read
  await page.waitForFunction(() => !window.fairholm.scene.cam.glideTarget, null, { timeout: 5000 }).catch(() => {})
  const plotted = await page.evaluate(() => { const a = window.fairholm; return { ok: !!a.route?.ok, end: a.route?.end, tile: a.state.units.find(u => u.owner === 0 && u.kind === 'lander').tile, moved: window.__sawMoving, drawn: document.getElementById('route')?.style.display !== 'none' } })
  // letting go sails it
  await finger.release()
  await page.waitForFunction(() => window.__sawMoving, null, { timeout: 10000 }).catch(() => {})
  await page.waitForFunction(() => !window.fairholm.scene.moving, null, { timeout: 20000 }).catch(() => {})
  sailed = await page.evaluate((k) => ({ travelling: window.__sawMoving, tilesOut: k, landBefore: 0, landAfter: window.fairholm.state.world.tiles.filter(t => t.explored && t.terrain !== 'water').length, tileAfter: window.fairholm.state.units.find(u => u.owner === 0 && u.kind === 'lander')?.tile, cardAfter: document.getElementById('queuebar').classList.contains('carded'), toast: document.querySelector('#toast')?.textContent }), aim.best.k)
  sailed.plotted = { ...plotted, stillAt: plotted.tile === before }
  sailed.landBefore = aim.land
} else if (!aim.skipped) sailed = { error: 'the end of the leg is not clear of the edges', card: aim.card, plotted: {} }
check('2 a hold shows the course without moving, and letting go sails it, drawn travelling, sighting land', !!sailed.skipped || (sailed.plotted.ok && sailed.plotted.stillAt && !sailed.plotted.moved && sailed.travelling && sailed.tileAfter === sailed.plotted.end && sailed.landBefore === 0 && sailed.landAfter > 0), JSON.stringify(sailed))
// the rest of the voyage: the machine sails the lander to the coast and founds, through the game's own actions
const foundedOn = await page.evaluate(() => window.fairholm.autoplayOpening())
await page.waitForTimeout(400)
const landed = await page.evaluate(() => ({ turn: window.fairholm.state.turn, settlements: window.fairholm.state.settlements.filter(s => s.owner === 0).length, name: window.fairholm.state.settlements.find(s => s.owner === 0)?.name, boat: window.fairholm.state.units.some(u => u.owner === 0 && u.kind === 'lighter'), lander: window.fairholm.state.units.some(u => u.owner === 0 && u.kind === 'lander'), queue: window.fairholm.queue.shown.map(g => g.title) }))
check('2 the voyage founds within a few turns, the lander consumed and the boat left', foundedOn >= 1 && foundedOn <= 6 && landed.settlements === 1 && landed.boat && !landed.lander && landed.name === 'The Landing', `founded on turn ${foundedOn}; ${JSON.stringify(landed.queue)}`)
await page.screenshot({ path: `${OUT}/shot-landed.png` })
await page.evaluate(() => window.fairholm.closeSheet())
// 3: tiles tappable at working zoom, not at overview
const tapTest = await page.evaluate(async () => {
  const a = window.fairholm
  const picking = await import('/src/render/picking.ts')
  a.scene.cam.view.zoom = 44; a.scene.cam.apply()
  a.scene.draw(false)
  const st = a.state.settlements.find(x => x.owner === 0)
  const w = a.state.world.width
  // a tile near the settlement with nothing drawn over its middle: a tap on a picture is a tap on
  // what is drawn, feel brief section 3, so the tile is tested where only the tile is
  const pics = { units: a.scene.unitPictures, settlements: a.scene.settlementPictures, shown: a.scene.drawnClose, cover: a.scene.pictureCover.bind(a.scene) }
  let target = null, sx = 0, sy = 0
  for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [-2, 2], [2, -2], [-2, -2], [3, 0], [0, 3]]) {
    const t = st.tile + dz * w + dx
    ;[sx, sy] = a.scene.cam.worldToScreen((t % w) + 0.5, Math.floor(t / w) + 0.5)
    const p = picking.pick(a.state, a.scene.cam, sx, sy, a.scene.unitPositions, pics, 44)
    if (p.unit === null && p.settlement === null && p.predecessor === null && p.tile === t && !a.state.units.some(u => u.tile === t && u.owner === 0)) { target = t; break }
  }
  a.tap(sx, sy)
  const working = target !== null && a.scene.cam.view.selectedTile === target
  a.scene.cam.view.zoom = 16; a.scene.cam.apply()
  a.scene.cam.view.selectedTile = null
  // and here too the tap is where only ground is: a boat, a name or a neighbour under it is chosen
  // at any zoom, as it should be, and so is a name just beside it (BOARD_REACH in src/ui/theme.ts)
  let ox = 0, oy = 0
  for (const [dx, dz] of [[3, 3], [-3, 3], [3, -3], [-3, -3], [5, 0], [-5, 0], [0, 6], [6, 6], [-6, 6]]) {
    ;[ox, oy] = a.scene.cam.worldToScreen((st.tile % w) + dx + 0.5, Math.floor(st.tile / w) + dz + 0.5)
    const p = picking.pick(a.state, a.scene.cam, ox, oy, a.scene.unitPositions, pics, 44)
    if (p.unit === null && p.settlement === null && p.predecessor === null && a.places.at(ox, oy, 12) === null) break
  }
  a.tap(ox, oy)
  const overview = a.scene.cam.view.selectedTile === null
  a.scene.cam.view.zoom = 44; a.scene.cam.apply()
  a.deselect()
  return { working, overview, target }
})
check('3 tiles tappable at working zoom, not at overview', tapTest.working && tapTest.overview, JSON.stringify(tapTest))
// 4: assign a worker, output next turn
const assign = await page.evaluate(() => {
  const a = window.fairholm
  const st = a.state.settlements.find(x => x.owner === 0)
  const idle = st.colonists.findIndex(c => c.job.kind === 'idle')
  const before = st.stock.timber
  a.open({ kind: 'settlementDetail', id: st.id })
  a.open({ kind: 'workers', settlement: st.id, colonist: Math.max(0, idle) })
  const n = document.querySelectorAll('#sheet .line.tappable').length
  return { idle, before, options: n }
})
/** Answer any first meeting that is open, by its first answer, as a player would before ending the
 *  turn: with one open the orange button reads Answer and ends nothing (DECISIONS.md 210), so a turn
 *  with a meeting open is not a quiet turn. Returns how many were answered. */
const answerMeetings = () => page.evaluate(() => { const a = window.fairholm; let n = 0; while (a.meetingOpen() !== null && n < 6) { a.answerMeeting(0); n++ } a.closeSheet(); return n })
/** Take the next step for as long as the orange button offers one, as a player who presses it would
 *  (DECISIONS.md 291): one tap where it is an action, the first of the choices where it puts some up,
 *  and where it only shows where to hold, the move it shows, made through the game's own move. Ends
 *  when the orange button is End turn, or after a few steps. Returns the words of the steps taken. */
const takeSteps = () => page.evaluate(async () => {
  const a = window.fairholm
  const taken = []
  for (let k = 0; k < 8; k++) {
    while (a.meetingOpen() !== null) a.answerMeeting(0)
    const b = a.next.button
    if (!b) break
    taken.push(b.label)
    const before = JSON.stringify([a.state.settlements.map(x => [x.buildQueue, x.colonists.map(c => c.job)]), a.state.units.map(u => [u.tile, u.order, u.path.length]), a.state.charters[0].gold, a.sheet.kind])
    if (b.does.kind === 'show') { if (!(await a.moveTo(b.does.unit, b.does.tile))) break }
    else if (b.does.kind === 'choose' || b.does.kind === 'card') { const c = a.next.card?.choices[0]; if (!c || !a.dispatch(c.action, c.label)) break }
    else if (b.does.kind === 'act' && b.does.action.t === 'found') { if (!(await a.found(b.does.action.unit, b.does.action.tile, true))) break }
    else a.takeStep()
    a.closeSheet()
    if (JSON.stringify([a.state.settlements.map(x => [x.buildQueue, x.colonists.map(c => c.job)]), a.state.units.map(u => [u.tile, u.order, u.path.length]), a.state.charters[0].gold, a.sheet.kind]) === before) break
  }
  a.deselect()
  return taken
})
/** End the turn with a tap on End turn, and wait until the turn has moved on. While the opening is
 *  led the orange button may be the next step, with End turn beside it, plain and always there. */
const tapEndTurn = async () => {
  await answerMeetings()
  const before = await page.evaluate(() => window.fairholm.state.turn)
  await page.locator('#queuebar .btn.end').tap()
  await page.waitForFunction((t) => window.fairholm.state.turn > t, before, { timeout: 5000 }).catch(() => {})
  await page.waitForFunction(() => !window.fairholm.scene.moving, null, { timeout: 10000 }).catch(() => {})
}
await page.locator('#sheet .line.tappable').first().tap()
await page.waitForTimeout(200)
const assigned = await page.evaluate(() => { const st = window.fairholm.state.settlements.find(x => x.owner === 0); return st.colonists.map(c => c.job.kind + (c.job.good ? ':' + c.job.good : '')) })
await page.evaluate(() => window.fairholm.closeSheet())
await tapEndTurn()
const after = await page.evaluate(() => { const st = window.fairholm.state.settlements.find(x => x.owner === 0); return { turn: window.fairholm.state.turn, produced: st.lastProduced, stock: st.stock } })
check('4 worker assigned, output next turn', after.turn === foundedOn + 1 && Object.values(after.produced).some(v => v > 0), JSON.stringify({ assigned, produced: after.produced }))
// 5: a quiet turn is one tap. Any first meeting is answered first and the next steps are taken, as
// the orange button offers them (the first building, the boat); then nothing needs the player, the
// orange button is read to be End turn, and one tap on it moves the turn on by one
const met = await answerMeetings()
const steps = await takeSteps()
await page.waitForTimeout(300)
const quiet = await page.evaluate(() => ({ turn: window.fairholm.state.turn, label: document.querySelector('#queuebar .btn.primary')?.textContent, meeting: window.fairholm.meetingOpen() }))
await page.locator('#queuebar .btn.primary').tap()
await page.waitForFunction((t) => window.fairholm.state.turn > t, quiet.turn, { timeout: 5000 }).catch(() => {})
const t3 = await page.evaluate(() => window.fairholm.state.turn)
check('5 a turn is one tap', quiet.label === 'End turn' && quiet.meeting === null && t3 === quiet.turn + 1 && steps.length > 0, JSON.stringify({ ...quiet, after: t3, meetingsAnswered: met, steps }))
// 6: consign and watch the price fall
const consignRes = await page.evaluate(() => {
  const a = window.fairholm
  const st = a.state.settlements.find(x => x.owner === 0)
  st.stock.timber = 200
  const before = a.state.market.tables[0].timber.price
  a.open({ kind: 'consign', settlement: st.id, good: 'timber' })
  return { before, text: document.querySelector('#sheet .preview')?.textContent }
})
await page.evaluate(() => { const s = document.querySelector('#sheet input[type=range]'); s.value = '200'; s.dispatchEvent(new Event('input')) })
await page.locator('#sheet .btn.primary').tap()
await page.waitForTimeout(200)
const afterC = await page.evaluate(() => ({ price: window.fairholm.state.market.tables[0].timber.price, log: window.fairholm.state.dispatch.slice(-1)[0]?.text, toast: document.querySelector('#toast')?.textContent }))
check('6 consign walks the price down', afterC.price < consignRes.before, `${consignRes.before} -> ${afterC.price}; ${afterC.log}`)
// play a run of turns via the UI
for (let i = 0; i < 12; i++) await tapEndTurn()
const mid = await page.evaluate(() => ({ turn: window.fairholm.state.turn, queue: window.fairholm.queue.shown.map(g => g.title), pop: window.fairholm.state.settlements.find(x => x.owner === 0).colonists.length, gold: window.fairholm.state.charters[0].gold, word: window.fairholm.state.charters[0].word }))
console.log('mid game', JSON.stringify(mid))
await page.screenshot({ path: `${OUT}/shot-midgame.png` })
// 7: save and reload
const savedTurn = mid.turn
await page.evaluate(() => window.fairholm.save())
await page.reload()
await page.waitForFunction(() => !!window.fairholm && window.fairholm.state, null, { timeout: 30000 })
await page.waitForTimeout(500)
const resumed = await page.evaluate(() => ({ turn: window.fairholm.state.turn, screen: document.querySelector('#overlay.show') !== null, text: document.querySelector('#overlay .screen')?.textContent?.slice(0, 200) }))
check('7 save and reload resumes', resumed.turn === savedTurn && resumed.screen, `turn ${resumed.turn}`)
await page.screenshot({ path: `${OUT}/shot-return.png` })
await page.locator('#overlay .btn.primary').tap()
// 8: export/import round trip
const rt = await page.evaluate(async () => {
  const a = window.fairholm
  const mod = await import('/src/io/save.ts')
  const text = await mod.exportText(a.state)
  const save = await mod.importText(text)
  const s2 = mod.fromSave(save, Date.now())
  const same = JSON.stringify(s2.settlements) === JSON.stringify(a.state.settlements) && s2.turn === a.state.turn && JSON.stringify(s2.world.tiles) === JSON.stringify(a.state.world.tiles)
  return { len: text.length, same }
})
check('8 export/import round-trips', rt.same, `${rt.len} chars`)
// 9: portrait and landscape
await page.setViewportSize({ width: 844, height: 390 })
await page.waitForTimeout(400)
const land = await page.evaluate(() => ({
  landscape: document.getElementById('app').classList.contains('landscape'),
  canvasW: document.getElementById('map').clientWidth,
  canvasH: document.getElementById('map').clientHeight,
  w: window.innerWidth, h: window.innerHeight,
  barVisible: document.getElementById('queuebar').clientHeight > 20,
}))
check('9 portrait and landscape, map edge to edge in both', land.landscape && land.canvasW === land.w && land.canvasH === land.h && land.barVisible, JSON.stringify(land))
await page.screenshot({ path: `${OUT}/shot-landscape.png` })
await page.setViewportSize({ width: 390, height: 844 })
// 10: background and restore
const ctxLoss = await page.evaluate(async () => {
  const a = window.fairholm
  const gl = a.scene.renderer.getContext()
  const ext = gl.getExtension('WEBGL_lose_context')
  if (!ext) return { skipped: true }
  ext.loseContext()
  await new Promise(r => setTimeout(r, 200))
  ext.restoreContext()
  await new Promise(r => setTimeout(r, 800))
  a.scene.draw(false)
  return { skipped: false, calls: a.scene.renderer.info.render.calls, lost: a.scene.renderer.getContext().isContextLost() }
})
check('10 background and restore without losing context', ctxLoss.skipped || (!ctxLoss.lost && ctxLoss.calls > 0), JSON.stringify(ctxLoss))
// 11: turns run on by themselves while nothing new needs the player (DECISIONS.md 190): the lighter
// sent a long way, End turn pressed once, and the turns carry on without another tap until something
// new turns up, such as the lighter arriving and awaiting orders. Rigs drive their own turns, so
// this check is the one place a run is let happen under automation
/** Send the lighter a long way over water that has been seen, every tile of the way, so that it
 *  finds no coast in the fog to stop it, and say how far. */
const sendBoat = () => page.evaluate(async () => {
  const a = window.fairholm, s = a.state
  const { findPath } = await import('/src/sim/units.ts')
  a.closeSheet()
  const boat = s.units.find(u => u.owner === 0 && u.kind === 'lighter')
  if (!boat) return { ok: false, why: 'no lighter' }
  const w = s.world.width
  // Kept clear, where the sea allows, of everyone else's ships and settlements: a ship that comes on
  // a raider stops and asks, and one that sights someone new brings a first meeting. Either is the
  // run stopping as it should, but after one turn, before it has been seen to run
  const far = (p, q) => Math.max(Math.abs(p % w - q % w), Math.abs(Math.floor(p / w) - Math.floor(q / w)))
  const ships = s.units.filter(u => u.owner !== 0).map(u => u.tile)
  const places = [...s.settlements.filter(x => x.owner !== 0).map(x => x.tile), ...s.predecessors.map(p => p.tile)]
  // the farthest known water it can reach by a way that is known water the whole length of it, so
  // no coast found in the fog stops it. A world whose known sea is too small for three turns'
  // sailing has the sea about the boat shown first: this checks the turns, not the fog
  const farthest = (clear) => {
    let best = null
    for (let t = 0; t < s.world.tiles.length; t++) {
      const tile = s.world.tiles[t]
      // (a big river is a way for a boat too, and exploring takes one up it)
      if ((tile.terrain !== 'water' && tile.river !== 2) || !tile.explored) continue
      const p = findPath(s, boat, boat.tile, t)
      if (!p || p.length > 30 || !p.every(k => s.world.tiles[k].explored && (s.world.tiles[k].terrain === 'water' || s.world.tiles[k].river === 2) && clear(k))) continue
      if (!best || p.length > best.len) best = { t, len: p.length }
    }
    return best
  }
  const strict = (k) => ships.every(o => far(k, o) > 3) && places.every(o => far(k, o) > 3)
  const loose = (k) => ships.every(o => far(k, o) > 2)
  let best = farthest(strict)
  if (!best || best.len < 10) {
    for (let t = 0; t < s.world.tiles.length; t++) if ((s.world.tiles[t].terrain === 'water' || s.world.tiles[t].river === 2) && far(t, boat.tile) <= 15) s.world.tiles[t].explored = true
    best = farthest(strict)
  }
  if (!best || best.len < 7) best = farthest(loose)
  if (!best || best.len < 7) best = farthest(() => true)
  if (!best || best.len < 7) return { ok: false, why: 'no water far enough', best }
  a.turns.allowInRigs = true
  await a.moveTo(boat.id, best.t)
  return { ok: true, boat: boat.id, len: best.len, turn: s.turn }
})
// A run is let happen up to ten times, where it was four until the ship's year gave the first turns
// something new on most of them (DECISIONS.md 321). Each begins with any first meeting answered and the lighter
// sent off again, End turn pressed once by code (so no touch stops the run it starts), and ends when
// the turn has stood still for four seconds. What the check asks is unchanged: that some run carries
// on for two turns or more by itself, and that when it stops it has stopped, with the reason in the
// queue. A run cut short after one turn by something new that needed the player (a child come of
// age, a first meeting, a raider) is the second half of the check working, and the next is tried
let runSetup = { ok: false, why: 'not tried' }
let runOn = {}
const runs = []
for (let attempt = 0; attempt < 10; attempt++) {
  await answerMeetings()
  // while the opening is led a run lasts only while somebody is on the way and no next step waits
  // (DECISIONS.md 296), so the steps on offer are taken first, as a player would take them
  await takeSteps()
  await page.waitForFunction(() => !window.fairholm.scene.moving && !window.fairholm.scene.beaching, null, { timeout: 15000 }).catch(() => {})
  runSetup = await sendBoat()
  if (!runSetup.ok) break
  await page.waitForFunction(() => !window.fairholm.scene.moving, null, { timeout: 10000 }).catch(() => {})
  await page.waitForTimeout(400)
  const seen = await page.evaluate(() => { const a = window.fairholm; a.turns.stop(); const keys = [...a.queue.shown, ...a.queue.folded].flatMap(g => g.items.map(it => it.key)); a.endTurn(); return keys })
  let last = -1, still = 0
  for (let i = 0; i < 120 && still < 8; i++) {
    await page.waitForTimeout(500)
    const t = await page.evaluate(() => window.fairholm.state.turn)
    still = t === last ? still + 1 : 0
    last = t
  }
  runOn = await page.evaluate(({ start, boat, seen }) => {
    const a = window.fairholm
    const keys = [...a.queue.shown, ...a.queue.folded].flatMap(g => g.items.map(it => it.key))
    a.turns.allowInRigs = false
    a.turns.stop()
    return { start, turn: a.state.turn, armed: a.turns.state.armed, arrived: keys.includes(`unitIdle:${boat}`), fresh: keys.filter(k => !seen.includes(k)), meeting: a.meetingOpen() }
  }, { start: runSetup.turn, boat: runSetup.boat, seen })
  runs.push(`${runOn.turn - runOn.start} turns, stopped by ${runOn.fresh.join(' ') || (runOn.meeting ? 'a first meeting' : 'nothing new')}`)
  if (runOn.turn >= runSetup.turn + 2) break
}
check('11 turns run on while nothing new needs the player, and stop when something does',
  runSetup.ok && runOn.turn >= runSetup.turn + 2 && !runOn.armed && (runOn.fresh.length > 0 || runOn.meeting !== null), JSON.stringify({ ...runOn, runs, ...(runSetup.ok ? {} : { setup: runSetup }) }))
const perf = await page.evaluate(() => ({ calls: window.fairholm.scene.renderer.info.render.calls, tris: window.fairholm.scene.renderer.info.render.triangles }))
console.log('draw calls', JSON.stringify(perf))
console.log(results.join('\n'))
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n').slice(0, 4000) : 'no page errors')
await browser.close(); await server.close()
