// Diplomacy's screens, looked at on phones. Build brief docs/builds/diplomacy-and-conquest.md,
// sections 6, 11 and 14: every new sheet and card shot on a phone, 393 by 742 at a device pixel ratio
// of two, and the main ones again at 320 wide. Modelled on scripts/interface-pictures.mjs.
//
// One game, reached by play: a standard map on standard terms, founded and played on by the
// competent policy (src/sim/policy.ts) to turn 60. Then it is given what the machine players leave
// out, because they do not explore: one of the player's colonists is stood where it can see each
// rival's first settlement and one Crew settlement of each crop, and every meeting that follows is
// answered through the game's own action, a turn apart, as a player would. After the meetings a gift
// is sent, a demand is answered, and a few things play would take a hundred turns to bring about are
// set by hand and said so below: crowding and undercutting that have worn for a while, a raid laid at
// the player's door, a kept agreement in the tally, and a rival pushed to its warning.
//
// This is phase 1's set. Later phases add their own screens to it, and phase 6 adds landscape, the
// 20 pixel root font and a device pixel ratio of three.
//
// Run with:  CHROMIUM=/opt/pw-browsers/chromium node scripts/shots-diplomacy.mjs
//            ONLY=meeting shoots only the pictures whose name contains that (or any of a list
//            separated by commas); OUT names another folder; LANDSCAPE=1 adds a phone held sideways
//
// JPEG at quality 85. Slow under a software renderer. Run it on its own, never beside another rig or
// the smoke test.

import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdirSync } from 'node:fs'

const OUT = process.env.OUT || 'shots/diplomacy/phase-1'
const SEED = process.env.SEED || 'fairholm-diplomacy'
const ONLY = process.env.ONLY || ''
const PORT = 5208
mkdirSync(OUT, { recursive: true })

const VIEWS = [
  { name: '393x742', width: 393, height: 742, dpr: 2, every: true },
  { name: '320x640', width: 320, height: 640, dpr: 2 },
  // a phone held sideways, only when asked for with LANDSCAPE=1: phase 6 shoots it as a matter of course
  ...(process.env.LANDSCAPE ? [{ name: '844x390', width: 844, height: 390, dpr: 2 }] : []),
]

const server = await createServer({ server: { port: PORT, strictPort: true }, logLevel: 'silent' })
await server.listen()
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})

const problems = []
const note = (line) => console.log(line)
const wanted = (name) => !ONLY || ONLY.split(',').some(k => name.includes(k))

async function open(view) {
  const ctx = await browser.newContext({ viewport: { width: view.width, height: view.height }, deviceScaleFactor: view.dpr, isMobile: true, hasTouch: true })
  const page = await ctx.newPage()
  page.on('pageerror', e => problems.push(`PAGEERROR ${view.name}: ${e.message}\n${(e.stack || '').split('\n').slice(0, 3).join('\n')}`))
  page.on('console', m => { if (m.type() === 'error') problems.push(`console.error ${view.name}: ${m.text()}`) })
  page.on('requestfailed', r => problems.push(`request failed ${view.name}: ${r.url()}`))
  await page.goto(`http://localhost:${PORT}/`)
  await page.waitForFunction(() => !!window.fairholm && window.fairholm.state, null, { timeout: 60000 })
  await page.waitForTimeout(500)
  return { ctx, page }
}

/** Wait until the renderer has nothing left to draw, and every picture in the sheet has loaded. */
async function idle(page) {
  await page.waitForFunction(() => { const sc = window.fairholm.scene; return !sc.loopRunning && !sc.cam.glideTarget && !sc.moving }, null, { timeout: 30000 }).catch(() => {})
  await page.waitForFunction(() => [...document.querySelectorAll('#sheet img, #queuebar img')].every(i => i.complete && i.naturalWidth > 0), null, { timeout: 15000 }).catch(() => problems.push('a portrait did not load'))
  await page.waitForTimeout(500)
}

/** Whether anything in the sheet reaches past the edge, or has its words cut off by a box that hides
 *  what spills out of it, and whether any picture failed to load. As interface-pictures.mjs has it. */
async function layout(page) {
  return page.evaluate(() => {
    const W = document.documentElement.clientWidth
    const hides = (cs) => ({ x: cs.overflowX === 'hidden' || cs.overflowX === 'clip', y: cs.overflowY === 'hidden' || cs.overflowY === 'clip' })
    const past = [], cut = []
    for (const el of document.querySelectorAll('#sheet.open .body *, #queuebar *')) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 && r.height === 0) continue
      // the portrait is cut at the waist by its band on purpose
      if (el.closest('.mt-portrait')) continue
      if (r.right > W + 1 || r.left < -1) past.push(`${el.className?.baseVal ?? el.className ?? el.tagName} ${Math.round(r.left)}..${Math.round(r.right)}`)
      const words = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())
      if (!words) continue
      const own = hides(getComputedStyle(el))
      let clipped = (own.x && el.scrollWidth > el.clientWidth + 1) || (own.y && el.scrollHeight > el.clientHeight + 1)
      for (let p = el.parentElement; p && !clipped && p.id !== 'sheet' && p.id !== 'app'; p = p.parentElement) {
        const h = hides(getComputedStyle(p))
        if (!h.x && !h.y) continue
        const q = p.getBoundingClientRect()
        if ((h.y && (r.bottom > q.bottom + 1 || r.top < q.top - 1)) || (h.x && (r.right > q.right + 1 || r.left < q.left - 1))) clipped = true
      }
      if (clipped) cut.push(`${el.className || el.tagName}: "${el.textContent.trim().slice(0, 28)}"`)
    }
    const small = []
    for (const el of document.querySelectorAll('#sheet.open .body button, #sheet.open .body .tappable')) {
      const r = el.getBoundingClientRect()
      if (r.height > 0 && r.height < 34) small.push(`${el.className}: ${Math.round(r.height)}px "${el.textContent.trim().slice(0, 16)}"`)
    }
    const broken = [...document.querySelectorAll('#sheet img, #queuebar img')].filter(i => !i.complete || i.naturalWidth === 0).map(i => i.getAttribute('src'))
    return { past: past.slice(0, 5), pastCount: past.length, cut: cut.slice(0, 6), cutCount: cut.length, small: small.slice(0, 4), broken }
  })
}

async function shoot(page, tag, name, more = false) {
  const full = `${tag}${name}`
  if (!wanted(full)) return
  await idle(page)
  await page.screenshot({ path: `${OUT}/${full}.jpg`, type: 'jpeg', quality: 85 })
  const l = await layout(page)
  note(`  ${full}: past the edge ${l.pastCount}${l.past.length ? ' (' + l.past.join('; ') + ')' : ''}; cut off ${l.cutCount}${l.cut.length ? ' (' + l.cut.join('; ') + ')' : ''}${l.small.length ? '; small controls: ' + l.small.join('; ') : ''}${l.broken.length ? '; BROKEN PICTURES: ' + l.broken.join(', ') : ''}`)
  if (l.pastCount || l.cutCount || l.broken.length) problems.push(`${full}: past ${l.pastCount}, cut ${l.cutCount}, broken ${l.broken.length}`)
  if (!more) return
  const scrolled = await page.evaluate(() => {
    const body = document.querySelector('#sheet.open .body')
    if (!body || body.scrollHeight <= body.clientHeight + 40) return false
    body.scrollTop = Math.round(body.clientHeight * 0.8)
    return true
  })
  if (!scrolled) return
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${OUT}/${full}-more.jpg`, type: 'jpeg', quality: 85 })
}

/** Make the game and put it in front of the player, with nobody met and the first scout out. */
async function begin(page) {
  return page.evaluate(async ({ seed }) => {
    const a = window.fairholm
    const actions = await import('/src/sim/actions.ts')
    const policy = await import('/src/sim/policy.ts')
    const units = await import('/src/sim/units.ts')
    const labour = await import('/src/sim/labour.ts')
    const worldgen = await import('/src/sim/worldgen.ts')
    a.opening?.dismiss()
    const s = actions.createGame(seed, { size: 'standard', shape: 'continent', difficulty: 'standard', firstGame: false }, 1)
    const home = () => s.settlements.find(x => x.owner === 0)
    const play = () => { policy.policyTurn(s, 'competent'); actions.applyAction(s, { t: 'endTurn' }) }
    for (let g = 0; g < 40 && !home(); g++) play()
    while (s.turn < 60) play()
    const w = s.world.width
    // the parties to meet, in the order the pictures want them: the three charters, then one Crew
    // settlement of each crop, the nearest of each to home
    const near = (tile) => worldgen.dist(w, tile, home().tile)
    const crops = ['flax', 'hemp', 'madder', 'bloom']
    const crew = crops.map(c => s.predecessors.filter(p => p.teaches === c).sort((p, q) => near(p.tile) - near(q.tile))[0]).filter(Boolean)
    const targets = [
      ...s.charters.filter(c => !c.player).map(c => ({ id: `charter:${c.id}`, tile: s.settlements.find(x => x.owner === c.id)?.tile })),
      ...crew.map(p => ({ id: `crew:${p.id}`, tile: p.tile })),
    ].filter(t => t.tile !== undefined)
    window.rig = { s, actions, policy, units, labour, worldgen, targets, home }
    /** Stand a colonist of the player's where it sees a tile, and let the game notice. */
    window.rig.scout = (tile) => {
      const spot = s.world.tiles.map((t, i) => i).find(i => worldgen.dist(w, i, tile) === 1 && worldgen.isLand(s.world.tiles[i])) ?? tile
      const u = units.makeUnit(s, 0, 'colonist', spot, labour.makeColonist(s, 'free'))
      u.order = { kind: 'reserve' }
      s.units.push(u)
      actions.applyAction(s, { t: 'setPace', pace: s.settings.pace })
      return u
    }
    /** Put the state in front of the player as a resumed game would be. */
    window.rig.show = () => {
      a.state = s
      a.undoStack = []
      a.route = null
      a.pick = null
      a.sheetHistory = []
      a.meetingShown = null
      a.scene.cam.view.selectedTile = null
      a.scene.cam.view.activeUnit = null
      a.scene.rebuild(s, 'full')
      a.scene.cam.glideTarget = null
      a.scene.cam.stop()
      a.scene.cam.centreOn(home().tile, 44)
      a.sheet = { kind: 'queue' }
      a.queueExpanded = false
      a.refresh()
    }
    // anyone met on the way here is forgotten, so the meetings come in the pictures' order
    s.diplomacy = undefined
    return { turn: s.turn, home: home().name, settlements: s.settlements.filter(x => x.owner === 0).length, crew: s.predecessors.length, targets: targets.map(t => t.id) }
  }, { seed: SEED })
}

/** Bring one party into sight and open its meeting in front of the player. Any other meeting that
 *  opens first (someone nearer, seen on the way) is answered by its first answer and a turn passed. */
async function meet(page, id) {
  return page.evaluate(async ({ id }) => {
    const { s, actions, targets, scout, show } = window.rig
    const led = await import('/src/sim/ledger.ts')
    const t = targets.find(x => x.id === id)
    const u = scout(t.tile)
    for (let k = 0; k < 20 && led.diplomacyOf(s).meeting !== id; k++) {
      if (led.diplomacyOf(s).meeting !== null) actions.applyAction(s, { t: 'answerMeeting', choice: 0 })
      else actions.applyAction(s, { t: 'endTurn' })
    }
    s.units = s.units.filter(x => x !== u)
    show()
    return led.diplomacyOf(s).meeting
  }, { id })
}

const answer = (page, choice) => page.evaluate((choice) => { window.fairholm.answerMeeting(choice) }, choice)
const openSheet = (page, spec) => page.evaluate((spec) => { const a = window.fairholm; a.closeSheet(); if (spec) a.open(spec) }, spec)

/** After the meetings: a gift, a demand answered, and what a hundred turns would have brought. */
async function stage(page) {
  return page.evaluate(async () => {
    const { s, actions, show } = window.rig
    const led = await import('/src/sim/ledger.ts')
    const dip = await import('/src/sim/diplomacy.ts')
    const ch = s.charters[0]
    ch.gold = Math.max(ch.gold, 420)
    // a gift to Vane and Marlow, and one to the first of the Crew met, through the game's action
    actions.applyAction(s, { t: 'gift', party: 'charter:2', gift: { gold: 150 } })
    const crew = Object.keys(s.diplomacy.parties).filter(k => k.startsWith('crew:') && s.diplomacy.parties[k].met !== null)
    actions.applyAction(s, { t: 'gift', party: crew[0], gift: { gold: 120 } })
    // the Company's first demand, by which it is met, refused
    s.company.demand = { turnOffered: s.turn, rise: 0.03, good: 'timber' }
    actions.applyAction(s, { t: 'endTurn' })
    actions.applyAction(s, { t: 'answerDemand', accept: false })
    // set by hand, as play would bring about given a hundred turns: crowding and undercutting worn in,
    // a raid laid at the player's door, and one agreement already run its length and kept
    led.record(s, 'charter:1').wear.crowding = 1.2
    led.record(s, 'charter:2').wear.undercut = 2
    led.record(s, 'charter:2').wear.crowding = 1
    s.charters[3].suspicion = 0.16
    s.diplomacy.kept = 1
    s.diplomacy.goodFaith = 2
    // something in the stores worth giving
    const st = window.rig.home()
    Object.assign(st.stock, { linen: 64, timber: 80, tooling: 22, cordage: 30, horses: 12, ore: 40 })
    ch.gold = 265
    show()
    return { crew, standings: dip.allParties(s).filter(id => led.hasMet(s, id)).map(id => `${id} ${dip.standing(s, id)} ${dip.standingWord(s, id)}`).join(', '), goodFaith: s.diplomacy.goodFaith }
  })
}

/** A rival pushed to its warning, for the card: Sable, by a line set by hand, and a turn ended. */
async function warn(page) {
  return page.evaluate(async () => {
    const { s, actions, show } = window.rig
    const led = await import('/src/sim/ledger.ts')
    led.record(s, 'charter:3').lines.push({ key: 'staged', text: 'Your raider took a Sable trader', weight: -6, kind: 'shipping', since: s.turn, until: s.turn + 40 })
    s.charters[0].gold = 600
    actions.applyAction(s, { t: 'endTurn' })
    show()
    return `${s.charters[3].relation}, ${led.recordOf(s, 'charter:3').warned === null ? 'NOT warned' : 'warned'}`
  })
}

for (const view of VIEWS) {
  const tag = view.every ? '' : `${view.name}-`
  const { ctx, page } = await open(view)
  const g = await begin(page)
  note(`${view.name}: turn ${g.turn}, ${g.home}, ${g.settlements} settlements, ${g.crew} settlements of the Crew; meeting ${g.targets.join(', ')}`)
  // the meetings, each shot as it opens by itself, and answered: a different answer each, so the
  // sheets afterwards have a line, maps, a recall, a story and a gift to show
  const answers = { 'charter:1': 0, 'charter:2': 1, 'charter:3': 0 }
  const names = { 'charter:1': 'harrow', 'charter:2': 'vane-marlow', 'charter:3': 'sable' }
  let n = 1
  for (const id of g.targets) {
    const open = await meet(page, id)
    if (open !== id) { problems.push(`${view.name}: the meeting with ${id} did not open (${open})`); continue }
    const crewAt = g.targets.filter(t => t.startsWith('crew:')).indexOf(id)
    const name = names[id] ?? `crew-${['flax', 'hemp', 'madder', 'bloom'][crewAt]}`
    const first = id === 'charter:1'
    if (view.every || first || crewAt === 0) await shoot(page, tag, `${String(n).padStart(2, '0')}-meeting-${name}`, first && view.every)
    if (first && view.every) {
      // the same meeting as the card at the top of the queue, and the bar that will not end the turn
      await openSheet(page, { kind: 'queue' })
      await shoot(page, tag, '01b-meeting-card')
      await openSheet(page, null)
      await shoot(page, tag, '01c-meeting-bar')
      await page.evaluate(() => window.fairholm.endTurn())
      await shoot(page, tag, '01d-end-turn-refused')
    }
    await answer(page, answers[id] ?? [2, 0, 1, 2][crewAt])
    n++
  }
  const st = await stage(page)
  note(`${view.name}: ${st.standings}; good faith ${st.goodFaith}`)
  const crewId = Number(st.crew[0].split(':')[1])
  const sheets = [
    ['10-known', { kind: 'known' }, true],
    ['11-party-harrow', { kind: 'party', party: 'charter:1' }, true],
    ['12-party-vane-marlow', { kind: 'party', party: 'charter:2' }, true],
    ['13-party-sable', { kind: 'party', party: 'charter:3' }, true],
    ['14-party-company', { kind: 'party', party: 'company' }, false],
    ['15-crew-settlement', { kind: 'predecessor', id: crewId }, true],
    ['16-gift-vane-marlow', { kind: 'gift', party: 'charter:2' }, false],
    ['17-gift-crew', { kind: 'gift', party: `crew:${crewId}` }, false],
  ]
  const narrow = ['10-known', '12-party-vane-marlow', '15-crew-settlement', '16-gift-vane-marlow']
  for (const [name, spec, more] of sheets) {
    if (!view.every && !narrow.includes(name)) continue
    if (!wanted(tag + name)) continue
    await openSheet(page, spec)
    await shoot(page, tag, name, more && view.every)
  }
  if (view.every) {
    const relation = await warn(page)
    note(`${view.name}: Sable ${relation}`)
    if (/NOT/.test(relation)) problems.push('the staged warning did not come')
    await openSheet(page, { kind: 'queue' })
    await shoot(page, tag, '18-warning-card')
    await openSheet(page, { kind: 'party', party: 'charter:3' })
    await shoot(page, tag, '19-party-sable-warned')
    await openSheet(page, { kind: 'menu' })
    await shoot(page, tag, '20-menu')
    // a game saved by the build before diplomacy (tests/fixtures, written by main at d7ffd8f), loaded
    // as the game loads any save: those it had seen are blank banners, and the one in sight is met
    // with the meeting once a turn has passed
    const old = await page.evaluate(async () => {
      const a = window.fairholm
      const save = await import('/src/io/save.ts')
      const led = await import('/src/sim/ledger.ts')
      const raw = await (await fetch('/tests/fixtures/save-schema2-main-d7ffd8f.json')).json()
      const s = save.fromSave(raw, Date.now())
      a.state = s
      a.undoStack = []
      a.meetingShown = null
      a.sheetHistory = []
      a.scene.cam.view.activeUnit = null
      a.scene.rebuild(s, 'full')
      a.scene.cam.stop()
      a.scene.cam.centreOn(s.settlements.find(x => x.owner === 0).tile, 44)
      a.sheet = { kind: 'queue' }
      a.queueExpanded = false
      a.refresh()
      return { turn: s.turn, schema: s.schemaVersion, met: Object.values(led.diplomacyOf(s).parties).filter(r => r.met !== null).length }
    })
    note(`${view.name}: the old save loads at turn ${old.turn}, schema ${old.schema}, ${old.met} met`)
    await openSheet(page, { kind: 'known' })
    await shoot(page, tag, '21-old-save-who-you-know')
    const after = await page.evaluate(async () => {
      const a = window.fairholm
      const led = await import('/src/sim/ledger.ts')
      a.closeSheet()
      for (let k = 0; k < 6 && led.diplomacyOf(a.state).meeting === null; k++) a.endTurn()
      a.scene.finishMove()
      return { turn: a.state.turn, meeting: led.diplomacyOf(a.state).meeting, failed: a.state.dispatch.filter(d => /system failed/.test(d.text)).length }
    })
    note(`${view.name}: played on to turn ${after.turn}; first meeting with ${after.meeting}; systems failed ${after.failed}`)
    if (!after.meeting || after.failed) problems.push('the old save did not play on to a meeting')
    await shoot(page, tag, '22-old-save-first-meeting')
  }
  await ctx.close()
}

console.log(problems.length ? '\nPROBLEMS:\n' + problems.join('\n').slice(0, 4000) : '\nno page errors, nothing past the edge or cut off')
await browser.close()
await server.close()
