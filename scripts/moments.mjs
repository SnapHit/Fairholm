// The moments, filmed and checked. Build brief "the first forty turns", section 8: what a turn
// brought is seen when it happens, and then the map is still. This machine is too slow to record a
// second of play as it happens, so the moments' own clock is stepped a frame at a time and the frames
// are put together afterwards (src/ui/moments.ts, `clock`).
//
// It plays a first game by the orange button, as somebody new would, and writes to shots/moments/:
//
//   Fairholm moments.mp4   every moment as the game draws it, twice, with its name and its sounds
//   strip-<name>.jpg       eight frames of each, part way through, for looking at closely
//   checks.txt             what is printed below
//
// And it checks, and exits with an error when any fails:
//
//   - after every moment nothing is left playing, and no frame is drawn once the map has settled
//   - no shader program is compiled by any of them
//   - a touch part way through ends it at once, with the purse and the place's board at their figures
//   - under reduced motion nothing plays and the turn's phrase keeps its sounds
//   - what a frame of a moment costs: the time in `tick`, and the draw calls beside the map's own
//
// Run with:  CHROMIUM=/opt/pw-browsers/chromium node scripts/moments.mjs
//            QUICK=1 ...   the strips and the checks, no film
//            SEED=new-5 ZOOM=44 ...   another world, another zoom
//            ONLY=cargo,built ...     those moments alone, and none of the checks that follow them

import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { boot, fresh } from './first-forty-rig.mjs'

const PORT = 5650
const OUT = 'shots/moments'
const TMP = join(tmpdir(), 'fairholm-moments')
const QUICK = !!process.env.QUICK
const SEED = process.env.SEED ?? 'new-3'
const ZOOM = Number(process.env.ZOOM ?? 60)
const FPS = 30
const RATE = 48000
const W = Number(process.env.WIDTH ?? 360), H = Number(process.env.HEIGHT ?? 640)
mkdirSync(OUT, { recursive: true })
rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })

const lines = []
const say = (s) => { console.log(s); lines.push(s) }
const fails = []

const rig = await boot({ width: W, height: H, seed: SEED, port: PORT })
const { page } = rig
const raf = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))

// the moments are sent for after the first frame
await page.waitForFunction(() => !!window.fairholm.moments, null, { timeout: 60000 })
// the caption, the manual clock, and a count of the time spent in `tick`
await page.evaluate(() => {
  const a = window.fairholm
  const cap = document.createElement('div')
  cap.id = 'film-cap'
  cap.style.cssText = 'position:fixed;left:50%;bottom:27%;transform:translateX(-50%);z-index:40;pointer-events:none;padding:6px 14px;border-radius:999px;background:rgba(24,26,32,0.86);color:#e9e2cc;font:500 15px/1.3 var(--font);white-space:nowrap;display:none'
  document.body.append(cap)
  window.__film = { t: performance.now(), tick: { n: 0, ms: 0, worst: 0 } }
  const tick = a.scene.moments.tick
  a.scene.moments.tick = () => { const t0 = performance.now(); const r = tick(); const d = performance.now() - t0; if (r) { const k = window.__film.tick; k.n++; k.ms += d; k.worst = Math.max(k.worst, d) } return r }
})

// the same game every time: the world from the seed, and the play's own dice from a fixed number
await fresh(page, SEED)
await page.evaluate(() => window.fairholm.autoplayOpening())
await rig.settle(800)
// a rig may hear: the sounds a moment asks for are read back and laid under the film
await page.evaluate(async () => {
  const a = window.fairholm
  a.sound.allowInRigs = true
  a.sound.unlock()
  for (let i = 0; i < 100 && !a.sound.engine; i++) await new Promise(r => setTimeout(r, 50))
})

const home = () => page.evaluate((zoom) => {
  const a = window.fairholm, st = a.state.settlements.find(x => x.owner === 0), w = a.state.world.width
  a.closeSheet(); a.deselect?.(false); a.scene.cam.view.selectedTile = null
  // the place and the water its lander lies on, both in the picture
  const off = a.moments.map.offshore(a.state, st.tile)
  const x = (st.tile % w) + 0.5, z = Math.floor(st.tile / w) + 0.5
  a.scene.cam.glideTarget = null
  a.scene.cam.view.zoom = zoom
  a.scene.cam.view.cx = off ? x + (off[0] - x) * 0.4 : x
  a.scene.cam.view.cz = (off ? z + (off[1] - z) * 0.4 : z) + 0.6
  a.scene.cam.apply()
  a.scene.updateRings(a.state)
  a.scene.requestDraw()
}, ZOOM)

const programs = () => page.evaluate(() => window.fairholm.scene.renderer.info.programs.length)
/** Programs compiled while a lander's moment played: the lander, its shadow and its cloud are all
 *  that is made for one, and nothing else is laid again, so any program then is a moment's own.
 *  (A building going up lays the pictures again once, as any action does, and that can compile the
 *  silhouettes' program, which play lets go whenever no unit stands behind a building.) */
let compiled = 0

/** Whether the loop is at rest: nothing playing, and no frame drawn over most of a second. */
async function atRest(name) {
  await page.evaluate(() => { window.__film.t += 4000 })
  await raf()
  await page.waitForFunction(() => !window.fairholm.scene.moving && !window.fairholm.scene.cam.glideTarget, null, { timeout: 20000 }).catch(() => {})
  await page.waitForTimeout(700)
  const r = await page.evaluate(async () => {
    const a = window.fairholm
    const before = a.scene.renderer.info.render.frame
    await new Promise(r => setTimeout(r, 800))
    return { rest: a.moments.rest, frames: a.scene.renderer.info.render.frame - before, left: document.querySelectorAll('#moments > *').length }
  })
  if (!r.rest) fails.push(`${name}: something is still playing after it`)
  if (r.frames > 0) fails.push(`${name}: ${r.frames} frames were drawn with nothing happening`)
  if (r.left > 0) fails.push(`${name}: ${r.left} of its pictures were left on the page`)
  return r
}

const films = []

/** Film whatever `act` brings. `act` runs in the page; the moments' clock is then stepped a frame at
 *  a time. Returns what played. */
async function film(name, caption, act, arg) {
  await home()
  await rig.settle(350)
  await page.evaluate((caption) => {
    const a = window.fairholm
    const cap = document.getElementById('film-cap'); cap.textContent = caption; cap.style.display = ''
    window.__film.t = performance.now()
    a.moments.clock = () => window.__film.t
    a.moments.allowInRigs = true
    a.moments.played.length = 0
    a.moments.passed.length = 0
    window.__film.heard = a.sound.played.length
    window.__film.t0 = performance.now()
  }, caption)
  // (a turn filmed has been played once already without pictures, so what play compiles is not laid at theirs)
  const had = await programs()
  await page.evaluate(act, arg)
  // a move a turn began is drawn to its end: the film is of the moment, and the clock here is not the move's
  const got = await page.evaluate(() => {
    const a = window.fairholm
    a.scene.finishMove()
    const t0 = window.__film.t0
    return {
      played: a.moments.played.map(p => ({ kind: p.kind, at: Math.round(p.at - window.__film.t), ms: Math.round(p.ms) })),
      heard: a.sound.played.slice(window.__film.heard).map(e => ({ name: e.name, at: Math.max(0, (e.at - t0) / 1000) })),
      calls: a.scene.renderer.info.render.calls,
      passed: a.moments.passed.map(p => `${p.kind}: ${p.why}`),
    }
  })
  const ms = got.played.reduce((n, p) => Math.max(n, p.at + p.ms), 0)
  const n = Math.max(2, Math.ceil(ms / 1000 * FPS) + 2)
  const frames = []
  let calls = 0
  for (let i = 0; i < n; i++) {
    await page.evaluate((dt) => { window.__film.t += dt }, i === 0 ? 0 : 1000 / FPS)
    await raf()
    const f = join(TMP, `${name}-${String(i).padStart(3, '0')}.jpg`)
    await page.screenshot({ path: f, type: 'jpeg', quality: 92 })
    frames.push(f)
    calls = Math.max(calls, await page.evaluate(() => window.fairholm.scene.renderer.info.render.calls))
  }
  const rest = await atRest(name)
  const made = await programs() - had
  await page.evaluate(() => { const a = window.fairholm; a.moments.allowInRigs = false; document.getElementById('film-cap').style.display = 'none' })
  const stillCalls = await page.evaluate(() => { const a = window.fairholm; a.scene.draw(false); return a.scene.renderer.info.render.calls })
  if (got.passed.length) say(`${name}, passed over: ${got.passed.join('; ')}`)
  say(`${name}: ${got.played.map(p => `${p.kind} ${p.at} to ${p.at + p.ms} ms`).join(', ') || 'nothing played'}; heard ${got.heard.map(e => `${e.name} at ${Math.round(e.at * 1000)}`).join(', ') || 'nothing'}; ${calls} draw calls a frame against ${stillCalls} at rest; after it ${rest.rest ? 'at rest' : 'NOT at rest'}, ${rest.frames} frames drawn, ${made} programs compiled`)
  if (got.played.some(p => p.kind === 'cargo')) compiled += Math.max(0, made)
  if (got.played.length) {
    films.push({ name, caption, frames, heard: got.heard, ms })
    // eight frames across it, the part of the screen where it happens
    const pick = Array.from({ length: 8 }, (_, i) => frames[Math.min(frames.length - 1, Math.round(1 + (i / 7) * (ms / 1000 * FPS - 1)))])
    const top = got.played.some(p => p.kind === 'purse' || p.kind === 'light')
    const crop = top ? `iw:iw*1.1:0:0` : `iw:iw*0.92:0:ih*0.22`
    const rowH = Math.round(390 * (top ? 1.1 : 0.92))
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...pick.flatMap(f => ['-i', f]), '-filter_complex',
      `${pick.map((_, i) => `[${i}:v]crop=${crop},scale=390:-1[v${i}]`).join(';')};${pick.map((_, i) => `[v${i}]`).join('')}xstack=inputs=8:layout=${pick.map((_, i) => `${(i % 4) * 390}_${Math.floor(i / 4) * rowH}`).join('|')}`,
      '-q:v', '3', join(OUT, `strip-${name}.jpg`)])
  }
  return got.played.map(p => p.kind)
}

// ---- a first game, by the orange button ---------------------------------------------------------------
const steps = (keepSend) => page.evaluate(async (keepSend) => {
  const a = window.fairholm
  for (let k = 0; k < 3; k++) {
    if (keepSend && /^Send \d+/.test(document.querySelector('#queuebar .btn.primary')?.textContent ?? '')) break
    if (a.next.button && a.next.button.does.kind !== 'hold') a.takeStep()
    const b = document.querySelector('#sheet.open .btn.primary, #sheet.open button.answer')
    if (b) b.click()
    await new Promise(r => setTimeout(r, 120))
  }
  a.closeSheet()
}, keepSend)
const keep = () => page.evaluate(() => { window.__snap = structuredClone(window.fairholm.state) })
const back = () => page.evaluate(() => {
  const a = window.fairholm, play = a.state.rng.play
  a.scene.finishMove(); a.moments.finish()
  a.state = window.__snap; a.state.rng.play = play
  a.undoStack = []; a.scene.rebuild(a.state, 'dynamic'); a.refresh()
})
/** End the turn without pictures, and say what it brought. */
const dry = () => page.evaluate(async () => {
  const B = await import('/src/ui/moments-brought.ts')
  const a = window.fairholm
  const mark = B.markState(a.state)
  a.endTurn()
  a.scene.finishMove()
  return B.brought(mark, a.state, null).map(b => b.kind + (b.kind === 'purse' ? (b.to > b.from ? '+' : '-') : ''))
})
const endTurn = () => { window.fairholm.endTurn() }

const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null
const want = new Set(ONLY ?? ['cargo', 'purse', 'somebody', 'built', 'turn', 'light', 'freight'])
const NAMES = {
  cargo: 'Cargo goes up to the ship', purse: 'The ship pays', somebody: 'Somebody new comes ashore', built: 'A building goes up',
  turn: 'What a turn brought, in order', light: 'The ship leaves', freight: 'A freight lander comes for cargo',
}
for (let i = 0; i < 26 && want.size > (want.has('turn') && !ONLY ? 1 : 0); i++) {
  const look = () => page.evaluate(() => { const a = window.fairholm; return { turn: a.state.turn, orange: document.querySelector('#queuebar .btn.primary')?.textContent ?? '', up: !!a.state.ship && a.state.ship.left === undefined } })
  let now = await look()
  if (want.has('cargo') && now.up) {
    // the steps on offer, as far as the one that sends something up
    await steps(true)
    now = await look()
    if (/^Send \d+/.test(now.orange)) {
      const played = await film('cargo', NAMES.cargo, () => { window.fairholm.takeStep() })
      if (played.includes('cargo')) want.delete('cargo')
    }
  }
  if (want.has('freight') && !now.up) {
    // once the ship has gone: whatever the Landing can spare, sent the long way
    await keep()
    const sent = await film('freight', NAMES.freight, () => {
      const a = window.fairholm, st = a.state.settlements.find(x => x.owner === 0)
      for (const g of Object.keys(st.stock)) if (st.stock[g] >= 10 && a.dispatch({ t: 'consign', settlement: st.id, good: g, amount: 10 }, 'Sent')) return
    })
    if (sent.includes('cargo')) want.delete('freight')
    await back()
  }
  await steps()
  await keep()
  const kinds = await dry()
  await rig.settle(250)
  const name = kinds.includes('light') ? 'light'
    : want.has('turn') && kinds.filter(k => k !== 'purse-').length >= 3 ? 'turn'
      : kinds.includes('built') && want.has('built') ? 'built'
        : kinds.includes('arrive') && want.has('somebody') ? 'somebody'
          : kinds.includes('purse+') && want.has('purse') && kinds.length === 1 ? 'purse' : null
  if (name && want.has(name)) {
    await back()
    await rig.settle(200)
    const played = await film(name, NAMES[name], endTurn)
    if (played.length) want.delete(name)
  }
  await page.evaluate(() => window.fairholm.closeSheet())
}
if (want.size) say(`not met in this world: ${[...want].join(', ')}`)
for (const must of ONLY ?? ['cargo', 'purse', 'somebody', 'built', 'light', 'freight']) if (want.has(must)) fails.push(`${must} was never played`)

// ---- no program compiled ---------------------------------------------------------------------------------
say(`shader programs compiled while a lander's moment played: ${compiled}`)
if (compiled > 0) fails.push(`${compiled} shader programs were compiled by a moment`)

// ---- what a frame costs -----------------------------------------------------------------------------------
const cost = await page.evaluate(() => window.__film.tick)
say(`a frame of a moment: ${(cost.ms / Math.max(1, cost.n)).toFixed(3)} ms in tick on average over ${cost.n} frames, ${cost.worst.toFixed(2)} at the worst (this machine, software rendering)`)
if (cost.ms / Math.max(1, cost.n) > 1.5) fails.push('a frame of a moment spends over 1.5 ms in tick')

// ---- a touch ends it ----------------------------------------------------------------------------------------
if (!ONLY) {
  await home(); await rig.settle(300)
  const r = await page.evaluate(async () => {
    const a = window.fairholm
    a.moments.allowInRigs = true
    window.__film.t = performance.now()
    a.moments.clock = () => window.__film.t
    const st = a.state.settlements.find(x => x.owner === 0)
    // a passage paid for: the purse runs down, and somebody walks up
    const gold = a.state.charters[0].gold
    a.state.charters[0].gold = Math.max(gold, 400)
    a.refresh()
    const people = st.colonists.length
    const ok = a.dispatch({ t: 'buyPassage' })
    window.__film.t += 300
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    const mid = { playing: !a.moments.rest, board: document.querySelector('#map-names .mine b')?.textContent, purse: document.querySelector('#hud .purse .u')?.textContent }
    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    const after = { rest: a.moments.rest, board: document.querySelector('#map-names .mine b')?.textContent, purse: document.querySelector('#hud .purse .u')?.textContent, left: document.querySelectorAll('#moments > *').length }
    a.moments.allowInRigs = false
    return { ok, people, now: st.colonists.length, gold: Math.round(a.state.charters[0].gold), mid, after }
  })
  say(`a touch part way through: playing ${r.mid.playing}, the board ${r.mid.board} and the purse ${r.mid.purse}; after it at rest ${r.after.rest}, the board ${r.after.board} and the purse ${r.after.purse} (the state has ${r.now} and ${r.gold})`)
  if (!r.ok || !r.mid.playing) fails.push('a passage paid for played nothing')
  if (!r.after.rest || r.after.left) fails.push('a touch did not end the moment')
  if (r.after.board !== String(r.now)) fails.push(`after a touch the board says ${r.after.board}, not ${r.now}`)
  if (r.after.purse !== String(r.gold)) fails.push(`after a touch the purse says ${r.after.purse}, not ${r.gold}`)
  await atRest('a touch')
}

// ---- reduced motion -------------------------------------------------------------------------------------------
if (!ONLY) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const r = await page.evaluate(() => {
    const a = window.fairholm
    a.moments.allowInRigs = true
    a.moments.played.length = 0
    a.state.charters[0].gold = Math.max(a.state.charters[0].gold, 400)
    a.refresh()
    const ok = a.dispatch({ t: 'buyPassage' })
    const was = a.moments.mark()
    a.moments.allowInRigs = false
    return { ok, played: a.moments.played.length, rest: a.moments.rest, mark: was === null, purse: document.querySelector('#hud .purse .u')?.textContent, gold: Math.round(a.state.charters[0].gold) }
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  say(`under reduced motion: ${r.played} moments played, the purse ${r.purse} at once (the state has ${r.gold})`)
  if (r.played || !r.rest || !r.mark) fails.push('under reduced motion something played')
  if (r.purse !== String(r.gold)) fails.push('under reduced motion the purse did not change at once')
}

// ---- the film ----------------------------------------------------------------------------------------------------
if (!QUICK && films.length) {
  const LEAD = 0.7, TRAIL = 1.0
  const list = []
  const events = []
  let at = 0
  for (const f of films) for (let again = 0; again < 2; again++) {
    list.push(`file '${f.frames[0]}'\nduration ${LEAD.toFixed(4)}`)
    for (const e of f.heard) events.push({ name: e.name, at: at + LEAD + e.at, seed: 7 + events.length })
    for (const frame of f.frames) list.push(`file '${frame}'\nduration ${(1 / FPS).toFixed(4)}`)
    list.push(`file '${f.frames[f.frames.length - 1]}'\nduration ${TRAIL.toFixed(4)}`)
    at += LEAD + f.frames.length / FPS + TRAIL
  }
  list.push(`file '${films[films.length - 1].frames[films[films.length - 1].frames.length - 1]}'`)
  const seconds = at
  // the sounds, through the game's own graph, where each moment asked for them
  const b64 = await page.evaluate(async ({ events, seconds, RATE }) => {
    const E = await import('/src/ui/sound-engine.ts')
    const V = await import('/src/ui/sound-voices.ts')
    const { C } = await import('/src/sim/constants.ts')
    const S = C.feel.sound
    const ctx = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE)
    const g = E.buildGraph(ctx)
    g.level.gain.value = 1
    for (const e of events) {
      const r = V.seeded(e.seed)
      E.start(ctx, g.bus, e.name, E.bufferOf(ctx, V.voice(e.name, r)), e.at, 1 + (r() * 2 - 1) * S.strayRate, (r() * 2 - 1) * S.strayDb)
    }
    const out = await ctx.startRendering()
    const l = out.getChannelData(0), rr = out.getChannelData(1)
    const both = new Float32Array(l.length * 2)
    both.set(l); both.set(rr, l.length)
    const bytes = new Uint8Array(both.buffer)
    let s = ''
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(s)
  }, { events, seconds, RATE })
  const f32 = new Float32Array(new Uint8Array(Buffer.from(b64, 'base64')).buffer)
  const chs = [f32.subarray(0, f32.length / 2), f32.subarray(f32.length / 2)]
  const n = chs[0].length
  const wav = Buffer.alloc(44 + n * 4)
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 4, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22)
  wav.writeUInt32LE(RATE, 24); wav.writeUInt32LE(RATE * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 4, 40)
  // the film is for a phone's speaker with no music under it, so the sounds are lifted to be heard alone
  for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) wav.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(chs[k][i] * 4 * 32767))), 44 + (i * 2 + k) * 2)
  writeFileSync(join(TMP, 'film.wav'), wav)
  writeFileSync(join(TMP, 'frames.txt'), list.join('\n') + '\n')
  const out = join(OUT, 'Fairholm moments.mp4')
  const made = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', join(TMP, 'frames.txt'), '-i', join(TMP, 'film.wav'),
    '-vf', `fps=${FPS},scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,format=yuv420p`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-c:a', 'aac', '-b:a', '160k',
    '-t', seconds.toFixed(3), '-movflags', '+faststart', out], { encoding: 'utf8' })
  if (made.status !== 0) { console.error(made.stderr); fails.push('the film could not be made') }
  else say(`wrote ${out}: ${seconds.toFixed(1)} seconds, ${films.map(f => f.name).join(', ')}`)
  if (seconds > 60) fails.push(`the film is ${seconds.toFixed(1)} seconds, over a minute`)
}

if (rig.errs.length) fails.push(`the page said: ${rig.errs.join(' | ')}`)
say(fails.length ? `FAILED:\n  ${fails.join('\n  ')}` : 'all of it held')
writeFileSync(join(OUT, 'checks.txt'), lines.join('\n') + '\n')
await rig.close()
process.exit(fails.length ? 1 : 0)
