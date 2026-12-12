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
// PHASE=1 shoots phase 1's set (meetings, who you know, a party's sheet, gifts) into
// shots/diplomacy/phase-1. PHASE=2 shoots phase 2's: the table, each kind of message card, an agent's
// report on a rival's sheet and the rivals' agreements in who you know, into shots/diplomacy/phase-2,
// the main ones again at 320 wide and with the phone held sideways. The default is phase 3's, war and
// conquest, into shots/diplomacy/phase-3: declaring war with an aim, the war meter on a party's sheet
// and in who you know, a siege on the map, the card of a settlement asking for terms, the sheet of
// one that has fallen, peace terms at the table, a coalition in who you know, and a rising. Phase 6 adds the 20 pixel root
// font and a device pixel ratio of three.
//
// Run with:  CHROMIUM=/opt/pw-browsers/chromium node scripts/shots-diplomacy.mjs
//            ONLY=meeting shoots only the pictures whose name contains that (or any of a list
//            separated by commas); OUT names another folder; LANDSCAPE=1 adds a phone held sideways;
//            VIEW=393 shoots only the sizes whose name contains that
//
// JPEG at quality 85. Slow under a software renderer. Run it on its own, never beside another rig or
// the smoke test.

import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdirSync } from 'node:fs'

const PHASE = process.env.PHASE || '3'
const OUT = process.env.OUT || `shots/diplomacy/phase-${PHASE}`
const SEED = process.env.SEED || 'fairholm-diplomacy'
const ONLY = process.env.ONLY || ''
const PORT = 5208
mkdirSync(OUT, { recursive: true })

const VIEWS = [
  { name: '393x742', width: 393, height: 742, dpr: 2, every: true },
  { name: '320x640', width: 320, height: 640, dpr: 2 },
  // a phone held sideways, only when asked for with LANDSCAPE=1: phase 6 shoots it as a matter of course
  ...(process.env.LANDSCAPE || PHASE !== '1' ? [{ name: '844x390', width: 844, height: 390, dpr: 2 }] : []),
  // VIEW=393 shoots only the sizes whose name contains that
].filter(v => !process.env.VIEW || v.name.includes(process.env.VIEW))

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

async function shoot(page, tag, name, more = false, toast = false) {
  const full = `${tag}${name}`
  if (!wanted(full)) return
  await idle(page)
  // a toast left from the step before is not part of the picture, unless the picture is of it
  await page.evaluate((keep) => { const el = document.getElementById('toast'); if (el) { el.style.transition = 'none'; if (!keep) el.classList.remove('show') } }, toast)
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

for (const view of PHASE === '1' ? VIEWS : []) {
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

// ---- phase 2: the table, word with a deadline, an agent's report, the rivals' own agreements --------

/** Run something in the page against the rig's game, with the simulation's modules to hand, and put
 *  the result in front of the player. */
async function rig(page, fn, arg) {
  return page.evaluate(async ({ src, arg }) => {
    const R = window.rig
    R.led = R.led || await import('/src/sim/ledger.ts')
    R.table = R.table || await import('/src/sim/table.ts')
    R.word = R.word || await import('/src/sim/word.ts')
    R.between = R.between || await import('/src/sim/between.ts')
    R.turn = R.turn || await import('/src/sim/turn.ts')
    R.dip = R.dip || await import('/src/sim/diplomacy.ts')
    const out = await (new Function('R', 'arg', `return (${src})(R, arg)`))(R, arg)
    // phase 3 stands soldiers about the map, who meet whoever they see: each is answered at once, so
    // the pictures are of the war and not of a first meeting
    if (R.autoAnswer) for (let k = 0; k < 8 && R.s.diplomacy?.meeting; k++) R.actions.applyAction(R.s, { t: 'answerMeeting', choice: 0 })
    R.show()
    return out
  }, { src: fn.toString(), arg })
}

for (const view of PHASE === '2' ? VIEWS : []) {
  const tag = view.every ? '' : `${view.name}-`
  const { ctx, page } = await open(view)
  const g = await begin(page)
  note(`${view.name}: turn ${g.turn}, ${g.home}, ${g.settlements} settlements; meeting ${g.targets.filter(t => t.startsWith('charter')).join(', ')}`)
  // the three charters met, each by an answer that leads to dealing: a line with Harrow, prices kept
  // friends with Vane and Marlow (who then owe an offer), and Sable asked who else is on this water
  for (const [id, choice] of [['charter:1', 0], ['charter:2', 0], ['charter:3', 2]]) {
    const open = await meet(page, id)
    if (open !== id) { problems.push(`${view.name}: the meeting with ${id} did not open (${open})`); continue }
    await answer(page, choice)
  }
  // what play would have in the stores and the purses by the middle of a game, set by hand
  await rig(page, (R) => {
    const { s } = R
    const st = R.home()
    st.buildings.storage = 3
    Object.assign(st.stock, { linen: 140, timber: 90, tooling: 22, cordage: 60, horses: 40, ore: 40, dye: 20 })
    s.charters[0].gold = 620
    for (const ch of s.charters.slice(1)) { ch.gold = 320; ch.strength = 9; for (const x of s.settlements.filter(y => y.owner === ch.id)) x.abstractPop = Math.max(x.abstractPop, 9) }
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
  })
  // the queue, scrolled so the first card from a party stands at the top of what shows
  const queue = async (name) => {
    await openSheet(page, { kind: 'queue' })
    await page.evaluate(() => { const b = document.querySelector('#sheet.open .body'); const c = [...b.querySelectorAll('.card')].find(x => x.querySelector('.badge')); if (c) b.scrollTop = Math.max(0, c.offsetTop - 8) })
    await shoot(page, tag, name)
    const more = await page.evaluate(() => { const b = document.querySelector('#sheet.open .body'); const cs = [...b.querySelectorAll('.card')].filter(x => x.querySelector('.badge')); if (cs.length < 2) return false; b.scrollTop = Math.max(0, cs[1].offsetTop - 8); return true })
    if (more) { await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/${tag}${name}-more.jpg`, type: 'jpeg', quality: 85 }) }
  }
  const main = (name) => view.every || ['31', '33', '36', '37', '40', '45', '47'].some(n => name.startsWith(n))

  // 30: an offer, as Vane and Marlow promised at the meeting. Linen is being made, so they would buy it
  const offer = await rig(page, (R) => {
    const { s } = R
    R.home().lastProduced = { ...R.home().lastProduced, linen: 20 }
    const deal = R.word.purchaseOffer(s, s.charters[2])
    const m = deal ? R.led.sendMessage(s, 'charter:2', { kind: 'offer', what: 'purchase', deal }) : null
    return m ? `${deal.give[0].amount} ${deal.give[0].good} a turn at ${deal.give[0].price}` : 'NONE'
  })
  note(`${view.name}: Vane and Marlow offer to buy ${offer}`)
  if (offer === 'NONE') problems.push('no purchase offer could be composed')
  if (main('30')) await queue('30-card-offer')
  // 31: their offer on the table, to change
  await page.evaluate(() => { const a = window.fairholm; const m = a.state.diplomacy.messages[0]; a.closeSheet(); a.openTable(m.party, m.deal) })
  if (main('31')) await shoot(page, tag, '31-table-their-offer')
  // accepted, through the card's own answer
  await page.evaluate(() => { const a = window.fairholm; a.closeSheet(); a.dispatch({ t: 'answerWord', message: a.state.diplomacy.messages[0].id, choice: 0 }, 'Accept') })
  // 32: an empty table
  await page.evaluate(() => { const a = window.fairholm; a.closeSheet(); a.openTable('charter:1') })
  if (main('32')) await shoot(page, tag, '32-table-empty')
  // 33: a deal being built, as the mockup has it: goods every turn and passage given, their pledge
  // asked, and the pledge is the one thing they will not give
  await page.evaluate(() => {
    const a = window.fairholm
    a.closeSheet()
    a.openTable('charter:2', { give: [{ kind: 'purchase', good: 'cordage', amount: 10, price: a.state.market.tables[0].cordage.price - 1 }, { kind: 'passage' }], ask: [{ kind: 'pledge' }], both: [] })
  })
  if (main('33')) await shoot(page, tag, '33-table-building', true)
  // 34 and 35: choosing a term for each side
  await page.evaluate(() => window.fairholm.open({ kind: 'term', party: 'charter:2', side: 'give' }))
  if (main('34')) await shoot(page, tag, '34-term-give', true)
  await page.evaluate(() => { const a = window.fairholm; a.back(); a.open({ kind: 'term', party: 'charter:2', side: 'ask' }) })
  if (main('35')) await shoot(page, tag, '35-term-ask')
  await page.evaluate(() => { const a = window.fairholm; a.back(); a.open({ kind: 'term', party: 'charter:2', side: 'both' }) })
  if (main('35')) await shoot(page, tag, '35b-term-both')
  // 36: the one tap that tips it taken, and the deal they would take
  await page.evaluate(() => { const a = window.fairholm; a.back(); [...document.querySelectorAll('#sheet .tip .btn')][0]?.click() })
  if (main('36')) await shoot(page, tag, '36-table-they-would-take-it')
  // proposed with the button itself, and the toast that says so, with its Undo
  await page.evaluate(() => { [...document.querySelectorAll('#sheet .table-acts .btn')][0]?.click() })
  if (main('36')) await shoot(page, tag, '36b-agreed', false, true)
  // 37: an agent placed with them at the table, and its report on their sheet
  await page.evaluate(() => { const a = window.fairholm; a.closeSheet(); a.open({ kind: 'party', party: 'charter:2' }); [...document.querySelectorAll('#sheet .party-acts .btn')].find(b => /Place an agent/.test(b.textContent))?.click() })
  if (main('37')) await shoot(page, tag, '37-table-agent')
  const placed = await page.evaluate(() => { const a = window.fairholm; [...document.querySelectorAll('#sheet .table-acts .btn')][0]?.click(); return !!a.state.diplomacy.parties['charter:2'].agent })
  if (!placed) problems.push(`${view.name}: the agent was not placed`)
  await rig(page, (R) => {
    const { s } = R
    // a few turns on, so they have made up their mind where to found; crowding and undercutting worn in
    s.charters[2].expansion = 0.62
    R.led.record(s, 'charter:2').wear.crowding = 1.2
    R.led.record(s, 'charter:2').wear.undercut = 0.8
    for (let i = 0; i < 3; i++) { R.home().stock.cordage = 60; R.home().stock.linen = 140; R.actions.applyAction(s, { t: 'endTurn' }) }
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
  })
  await openSheet(page, { kind: 'party', party: 'charter:2' })
  if (main('37')) await shoot(page, tag, '37b-party-agent-report', true)
  if (main('37')) {
    await page.evaluate(() => { const b = document.querySelector('#sheet.open .body'); const el = [...b.querySelectorAll('.section-title')].find(x => /agent reports/i.test(x.textContent)); if (el) b.scrollTop = el.offsetTop - 12 })
    await shoot(page, tag, '37c-agent-report')
    await page.evaluate(() => { const b = document.querySelector('#sheet.open .body'); const el = [...b.querySelectorAll('.section-title')].find(x => /in force/i.test(x.textContent)); if (el) b.scrollTop = el.offsetTop - 12 })
    await shoot(page, tag, '37d-in-force')
  }

  // 40 on: word with a deadline, one card a party. Each is sent by hand through the game's own
  // sender, because play takes a hundred turns to bring each about
  await rig(page, (R) => {
    const { s } = R
    const w = s.world.width
    const worked = s.settlements.filter(x => x.owner === 0).flatMap(st => st.colonists.filter(c => c.job.kind === 'tile').map(c => c.job.tile)).slice(0, 3)
    R.led.sendMessage(s, 'charter:1', { kind: 'demand', what: 'pullBack', tiles: worked })
    R.led.sendMessage(s, 'charter:3', { kind: 'accusation', what: 'raids' })
    void w
  })
  if (main('40')) await queue('40-cards-demand-accusation')
  await openSheet(page, { kind: 'party', party: 'charter:3' })
  if (main('41')) await shoot(page, tag, '41-party-word-waiting', true)
  // answered: pulled back, and denied. Then a price to keep up, and a call on a pact
  await rig(page, (R) => {
    const { s } = R
    for (const m of [...s.diplomacy.messages]) R.actions.applyAction(s, { t: 'answerWord', message: m.id, choice: 0 })
    R.led.sendMessage(s, 'charter:3', { kind: 'demand', what: 'floor', good: 'cordage', price: Math.ceil(s.market.tables[0].cordage.baseline * 0.75) })
    // a defence pact with Harrow, agreed at the table; then Sable goes to war with them, and they call on it
    R.led.remember(s, 'charter:1', 'staged', 'Years of a line kept', 7, 200)
    for (let k = 0; k < 2; k++) s.settlements.filter(x => x.owner === 1).forEach(x => { x.abstractPop = 4 })
    try { R.actions.applyAction(s, { t: 'propose', party: 'charter:1', deal: { give: [], ask: [], both: [{ kind: 'pact' }] } }) } catch (e) { R.pactError = e.message }
    R.between.goToWar(s, 3, 1, R.turn.makeContext(s))
    return R.pactError || 'pact agreed'
  }).then(r => note(`${view.name}: ${r}`))
  if (main('42')) await queue('42-cards-floor-call')
  // answered: agreed, and stood with them. Then Harrow asks the player to join its war with Vane, and
  // a pledge of ships is offered, and a truce by the charter now at war
  const later = await rig(page, (R) => {
    const { s } = R
    const out = []
    for (const m of [...s.diplomacy.messages]) { try { R.actions.applyAction(s, { t: 'answerWord', message: m.id, choice: 0 }) } catch (e) { out.push(e.message); R.led.closeMessage(s, m.id) } }
    // Sable, now at war with the player beside Harrow, offers a truce; Vane a pledge of ships
    for (let i = 0; i < 2; i++) { const u = R.units.makeUnit(s, 0, 'militia', R.home().tile, R.labour.makeColonist(s, 'free')); u.order = { kind: 'garrison', settlement: R.home().id }; s.units.push(u) }
    s.charters[3].strength = 3
    if (s.charters[3].relation === 'war') R.led.sendMessage(s, 'charter:3', { kind: 'offer', what: 'truce', deal: { give: [], ask: [], both: [{ kind: 'truce' }] } })
    R.led.sendMessage(s, 'charter:2', { kind: 'offer', what: 'pledge', deal: { give: [{ kind: 'gold', amount: Math.ceil(400 * R.table.acceptanceFactor(s, 'charter:2') / 10) * 10 }], ask: [{ kind: 'pledge' }], both: [] } })
    out.push(`relations ${s.charters.slice(1).map(c => c.relation).join(', ')}; between ${s.diplomacy.between.map(b => `${b.a}-${b.b} ${b.term}`).join(', ')}`)
    return out.join('; ')
  })
  note(`${view.name}: ${later}`)
  if (main('43')) await queue('43-cards-truce-pledge')
  // two offers at once are one card in the queue, and the list it opens has each with its answers
  if (main('43')) { await page.evaluate(() => { const a = window.fairholm; a.closeSheet(); a.open({ kind: 'queue' }); a.open({ kind: 'group', group: 'offer' }) }); await shoot(page, tag, '43b-offers-open', true) }
  // the truce taken; and Vane and Marlow at war with Harrow ask the player in
  await rig(page, (R) => {
    const { s } = R
    for (const m of [...s.diplomacy.messages]) { try { R.actions.applyAction(s, { t: 'answerWord', message: m.id, choice: m.what === 'truce' ? 0 : 1 }) } catch { R.led.closeMessage(s, m.id) } }
    R.between.goToWar(s, 2, 3, R.turn.makeContext(s))
    R.led.sendMessage(s, 'charter:2', { kind: 'offer', what: 'jointWar', against: 3, deal: { give: [], ask: [{ kind: 'gold', amount: 80 }], both: [{ kind: 'jointWar', against: 3 }] } })
  })
  if (main('44')) await queue('44-card-joint-war')
  // 45: who you know, with what is in force with each and what the others have agreed among themselves
  await rig(page, (R) => {
    const { s } = R
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
    // a second settlement taken by force, counted as an attack counts it, and a turn for the others to answer
    R.between.noteCapture(s); R.between.noteCapture(s)
    R.actions.applyAction(s, { t: 'endTurn' })
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
  })
  await openSheet(page, { kind: 'known' })
  if (main('45')) await shoot(page, tag, '45-known', true)
  if (main('45')) {
    await page.evaluate(() => { const b = document.querySelector('#sheet.open .body'); b.scrollTop = b.scrollHeight })
    await shoot(page, tag, '45b-known-the-others')
  }
  // 46: a standing purchase gone unfilled three turns, as its card
  await rig(page, (R) => {
    const { s } = R
    const a = s.diplomacy.agreements.find(x => x.term === 'purchase')
    if (a) a.missed = 3
    return a ? a.good : 'NONE'
  })
  if (main('46')) await queue('46-card-unfilled')
  // 47: a warning, which opens the table, where a deal may still stop it
  const warned = await rig(page, (R) => {
    const { s } = R
    for (const a of s.diplomacy.agreements) a.missed = 0
    R.led.remember(s, 'charter:2', 'staged', 'A season of undercutting', -14, 60, 'prices')
    R.actions.applyAction(s, { t: 'endTurn' })
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
    return `${s.charters[2].relation}, ${R.led.recordOf(s, 'charter:2').warned === null ? 'NOT warned' : 'warned'}`
  })
  note(`${view.name}: Vane and Marlow ${warned}`)
  if (main('47')) await queue('47-card-warning')
  await page.evaluate(() => { const a = window.fairholm; a.closeSheet(); a.openTable('charter:2', { give: [{ kind: 'gold', amount: 200 }], ask: [], both: [{ kind: 'line' }] }) })
  if (main('47')) await shoot(page, tag, '47b-table-from-warning')
  await ctx.close()
}

// ---- phase 3: war and conquest -----------------------------------------------------------------------

/** The map by itself, with a settlement in the middle of what shows, at working zoom. */
async function mapAt(page, tile, zoom = 44) {
  await page.evaluate(({ tile, zoom }) => {
    const a = window.fairholm
    a.closeSheet()
    a.scene.cam.view.activeUnit = null
    a.scene.cam.view.selectedTile = null
    a.scene.cam.stop()
    a.scene.cam.centreOn(tile, zoom)
    a.refresh()
    a.scene.requestDraw()
  }, { tile, zoom })
}

for (const view of PHASE === '3' ? VIEWS : []) {
  const tag = view.every ? '' : `${view.name}-`
  const { ctx, page } = await open(view)
  const g = await begin(page)
  note(`${view.name}: turn ${g.turn}, ${g.home}, ${g.settlements} settlements`)
  // the three charters met by the answers that agree nothing, so a declaration breaks nothing
  for (const [id, choice] of [['charter:1', 1], ['charter:2', 1], ['charter:3', 1]]) {
    const open = await meet(page, id)
    if (open !== id) { problems.push(`${view.name}: the meeting with ${id} did not open (${open})`); continue }
    await answer(page, choice)
  }
  const main = (name) => view.every || ['50', '52', '53', '56', '58', '62'].some(n => name.startsWith(n))
  const queue = async (name) => {
    await openSheet(page, { kind: 'queue' })
    await page.evaluate(() => { const b = document.querySelector('#sheet.open .body'); const c = [...b.querySelectorAll('.card')].find(x => x.querySelector('.badge')) ?? b.querySelector('.card'); if (c) b.scrollTop = Math.max(0, c.offsetTop - 8) })
    await shoot(page, tag, name)
  }
  // what play would have by the middle of a game, set by hand: stores, purses, and a second
  // settlement for Sable a few tiles from its first, which the player's people have seen
  const staged = await rig(page, async (R) => {
    const { s } = R
    R.autoAnswer = true
    R.war = R.war || await import('/src/sim/war.ts')
    R.conquest = R.conquest || await import('/src/sim/conquest.ts')
    R.settlement = R.settlement || await import('/src/sim/settlement.ts')
    R.military = R.military || await import('/src/sim/military.ts')
    const w = s.world.width
    const st = R.home()
    st.buildings.storage = 3
    Object.assign(st.stock, { linen: 140, timber: 90, tooling: 22, cordage: 60, horses: 40, ore: 40, arms: 60 })
    s.charters[0].gold = 620
    for (const ch of s.charters.slice(1)) { ch.gold = 320; ch.strength = 5; for (const x of s.settlements.filter(y => y.owner === ch.id)) x.abstractPop = Math.max(x.abstractPop, 9) }
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
    R.second = (id, name, pop) => {
      const first = s.settlements.find(x => x.owner === id)
      for (let r = 3; r < 9; r++) for (let i = 0; i < s.world.tiles.length; i++) {
        const t = s.world.tiles[i]
        if (R.worldgen.dist(w, i, first.tile) !== r || !R.worldgen.isLand(t) || t.terrain === 'mountain') continue
        if (R.settlement.foundingProblem(s, i) !== null) continue
        const land = R.worldgen.neighbours8(w, s.world.height, i).filter(n => R.worldgen.isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain')
        if (land.length < 5) continue
        const x = R.settlement.foundSettlement(s, i, id, [], name)
        x.abstractPop = pop
        x.nameChosen = true
        x.seen = { turn: s.turn, pop, buildings: { ...x.buildings } }
        for (const n of [i, ...R.worldgen.neighbours8(w, s.world.height, i)]) s.world.tiles[n].explored = true
        return x
      }
      return null
    }
    R.beside = (x) => R.worldgen.neighbours8(w, s.world.height, x.tile).filter(n => R.worldgen.isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain' && !s.settlements.some(y => y.tile === n))
    R.soldier = (owner, kind, tile) => { const u = R.units.makeUnit(s, owner, kind, tile, owner === 0 ? R.labour.makeColonist(s, 'free') : null); u.order = owner === 0 ? { kind: 'reserve' } : null; s.units.push(u); return u }
    const carrick = s.settlements.find(x => x.owner === 3 && x.tile !== s.charters[3].landing) ?? R.second(3, 'Sable Cross', 7)
    carrick.abstractPop = 7
    carrick.buildings.works = 0
    carrick.seen = { turn: s.turn, pop: 7, buildings: { ...carrick.buildings } }
    R.carrick = carrick.id
    return `${carrick.name}, ${carrick.abstractPop} people; Sable holds ${s.settlements.filter(x => x.owner === 3).length}`
  })
  note(`${view.name}: ${staged}`)

  // 50: a party's sheet at peace, with Declare war, and the sheet that names what the war is for
  await openSheet(page, { kind: 'party', party: 'charter:3' })
  await page.evaluate(() => { const b = document.querySelector('#sheet.open .body'); b.scrollTop = b.scrollHeight })
  if (view.every) await shoot(page, tag, '50a-party-declare-button')
  await page.evaluate(() => { [...document.querySelectorAll('#sheet .party-acts .btn')].find(b => /Declare war/.test(b.textContent))?.click() })
  if (main('50')) await shoot(page, tag, '50-declare-war-aims', true)
  // declared by a tap on the aim itself: the toast carries Undo, and the party's sheet has the war
  await page.evaluate(() => { const name = window.fairholm.state.settlements[window.rig.carrick].name; [...document.querySelectorAll('#sheet .term-row.aim')].find(b => b.textContent.startsWith(`To take ${name}`))?.click() })
  const declared = await page.evaluate(() => window.fairholm.state.charters[3].relation)
  if (declared !== 'war') problems.push(`${view.name}: war was not declared (${declared})`)
  await page.evaluate(() => { const b = document.querySelector('#sheet.open .body'); if (b) b.scrollTop = 0 })
  if (main('51')) await shoot(page, tag, '51-declared', false, true)

  // 52: a siege on the map. Two militia stood beside the place, as a hold and a release would stand
  // them, and two turns ended
  const siege = await rig(page, (R) => {
    const { s } = R
    const st = s.settlements[R.carrick]
    const at = R.beside(st)
    R.army = [R.soldier(0, 'militia', at[0]), R.soldier(0, 'militia', at[at.length > 2 ? 2 : 1])]
    for (let i = 0; i < 2; i++) { s.units = s.units.filter(u => u.owner !== 3 || u.kind === 'raider'); R.actions.applyAction(s, { t: 'endTurn' }) }
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
    return `${st.name} besieged by ${R.war.besiegerOf(s, st)}, hold ${R.war.holdOf(st)}, tile ${st.tile}`
  })
  note(`${view.name}: ${siege}`)
  const carrickTile = Number(/tile (\d+)/.exec(siege)[1])
  await mapAt(page, carrickTile)
  if (main('52')) await shoot(page, tag, '52-siege-on-the-map')
  if (view.every) { await mapAt(page, carrickTile, 26); await shoot(page, tag, '52b-siege-zoomed-out') }

  // 53: the war meter on the party's sheet, with what has moved it: a fight won, and one lost
  await rig(page, (R) => {
    const { s } = R
    const st = s.settlements[R.carrick]
    const spot = R.beside(st).find(n => !s.units.some(u => u.tile === n))
    R.war.moveMeter(s, 3, 1, `A fight won at ${st.name}`)
    R.war.moveMeter(s, 3, -1, 'A fight lost')
    R.war.moveMeter(s, 3, 1, 'A fight won')
    void spot
  })
  await openSheet(page, { kind: 'party', party: 'charter:3' })
  if (main('53')) await shoot(page, tag, '53-party-at-war', true)
  // 54: and in who you know
  await openSheet(page, { kind: 'known' })
  await page.evaluate(() => { const b = document.querySelector('#sheet.open .body'); const c = b.querySelector('.kn-war')?.closest('.known'); if (c) b.scrollTop = Math.max(0, c.offsetTop - 8) })
  if (main('54')) await shoot(page, tag, '54-known-at-war')

  // 55: the settlement asks for terms: its card
  const asked = await rig(page, (R) => {
    const { s } = R
    const st = s.settlements[R.carrick]
    for (let i = 0; i < 6 && R.war.asksTerms(s, st) !== 0; i++) { s.units = s.units.filter(u => u.owner !== 3 || u.kind === 'raider'); R.actions.applyAction(s, { t: 'endTurn' }) }
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
    return R.war.asksTerms(s, st) === 0 ? 'asks for terms' : 'DOES NOT ASK'
  })
  if (/NOT/.test(asked)) problems.push(`${view.name}: the settlement did not ask for terms`)
  if (main('55')) await queue('55-card-asks-for-terms')
  if (view.every) { await mapAt(page, carrickTile); await shoot(page, tag, '55b-asks-for-terms-on-the-map') }

  // 56: taken as it stands, by the card's own answer: the fall sheet comes up by itself over the place
  await page.evaluate((id) => { const a = window.fairholm; a.closeSheet(); a.dispatch({ t: 'takeSurrender', settlement: id }, 'Taken') }, await page.evaluate(() => window.rig.carrick))
  if (main('56')) await shoot(page, tag, '56-a-settlement-falls')
  // the same as its card in the queue
  if (view.every) { await queue('56b-card-fallen') }
  // held for the peace, by the sheet's third answer
  await page.evaluate(() => { const a = window.fairholm; a.closeSheet(); a.open({ kind: 'fall', settlement: window.rig.carrick }); [...document.querySelectorAll('#sheet .answer')].find(b => /Hold it for the peace/.test(b.textContent))?.click() })
  if (view.every) { await mapAt(page, carrickTile); await shoot(page, tag, '57-held-for-the-peace-on-the-map', false, true) }

  // 58: peace on terms. The aim is met, so they make peace on the player's terms: from the war box
  await openSheet(page, { kind: 'party', party: 'charter:3' })
  if (view.every) await shoot(page, tag, '58a-party-aim-met')
  await page.evaluate(() => { [...document.querySelectorAll('#sheet .war-acts .btn')][0]?.click() })
  if (main('58')) await shoot(page, tag, '58-peace-terms-at-the-table', true)
  // without the settlement asked for, it goes back with the peace, and the table says so
  if (view.every) {
    await page.evaluate(() => { [...document.querySelectorAll('#sheet .term-x')][0]?.click() })
    await page.evaluate(() => { const b = document.querySelector('#sheet.open .body'); b.scrollTop = b.scrollHeight })
    await shoot(page, tag, '58b-peace-handing-it-back')
  }
  // their own word of it: a turn on, they ask for peace on the player's terms
  await rig(page, (R) => {
    const { s } = R
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
    delete s.diplomacy.parties['charter:3'].marks.peaceAsked
    s.units = s.units.filter(u => u.owner !== 3 || u.kind === 'raider')
    R.actions.applyAction(s, { t: 'endTurn' })
  })
  if (main('59')) await queue('59-card-peace-on-your-terms')
  // accepted: the settlement is the player's, its people bitter, and there is a truce
  const peace = await page.evaluate(() => { const a = window.fairholm; const m = a.state.diplomacy.messages.find(x => x.party === 'charter:3'); a.closeSheet(); if (m) a.dispatch({ t: 'answerWord', message: m.id, choice: 0 }, 'Accept'); const st = a.state.settlements[window.rig.carrick]; return `${a.state.charters[3].relation}; ${st.name} owner ${st.owner}, bitter ${!!st.bitter}` })
  note(`${view.name}: ${peace}`)
  if (!/peace; .* owner 0, bitter true/.test(peace)) problems.push(`${view.name}: the peace did not hand the settlement over (${peace})`)
  if (view.every) { await mapAt(page, carrickTile); await shoot(page, tag, '60-kept-and-bitter-on-the-map', false, true) }
  // the settlement's own screen: full, so it is shot as it is, without the sheet's layout check
  if (view.every && wanted('60b-a-bitter-settlement')) { await page.evaluate(() => { const a = window.fairholm; a.closeSheet(); a.open({ kind: 'settlement', id: window.rig.carrick }) }); await idle(page); await page.screenshot({ path: `${OUT}/60b-a-bitter-settlement.jpg`, type: 'jpeg', quality: 85 }) }

  // 61: a rising. Its garrison walks out: the card counts the turns, and on the third it rises
  await rig(page, (R) => {
    const { s } = R
    const st = s.settlements[R.carrick]
    s.units = s.units.filter(u => !(u.owner === 0 && R.worldgen.dist(s.world.width, u.tile, st.tile) <= 1 && (u.kind === 'militia' || u.kind === 'outrider')))
    R.actions.applyAction(s, { t: 'endTurn' })
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
  })
  if (main('61')) await queue('61-card-no-garrison')
  if (view.every) { await mapAt(page, carrickTile); await shoot(page, tag, '61b-no-garrison-on-the-map') }
  const risen = await rig(page, (R) => {
    const { s } = R
    const st = s.settlements[R.carrick]
    for (let i = 0; i < 3 && st.owner === 0; i++) R.actions.applyAction(s, { t: 'endTurn' })
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
    return st.owner === 3 ? 'risen' : 'NOT risen'
  })
  if (/NOT/.test(risen)) problems.push(`${view.name}: the settlement did not rise`)
  if (main('61')) { await openSheet(page, { kind: 'dispatch' }); await shoot(page, tag, '61c-a-rising-in-the-dispatch') }

  // 62: a coalition. Two settlements of Vane and Marlow's taken and their people let go, inside 48
  // turns, through the game's own fall and choice; a turn on, the others sign a pact that names the player
  const pact = await rig(page, (R) => {
    const { s } = R
    const a = s.settlements.find(x => x.owner === 2 && x.tile !== s.charters[2].landing) ?? R.second(2, 'Vane Cross', 5)
    const b = R.second(2, 'Vane Ford', 4)
    R.actions.applyAction(s, { t: 'declareWar', party: 'charter:2', aim: { kind: 'take', settlement: a.id } })
    for (const st of [a, b]) {
      R.war.settlementFalls(s, st, 0, R.turn.makeContext(s), R.soldier(0, 'militia', R.beside(st)[0]))
      R.actions.applyAction(s, { t: 'fall', settlement: st.id, choice: 'free' })
    }
    R.actions.applyAction(s, { t: 'propose', party: 'charter:2', deal: R.conquest.yourTerms(s, 2) })
    R.actions.applyAction(s, { t: 'endTurn' })
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
    return s.diplomacy.between.filter(x => x.againstYou).map(x => `${x.a}-${x.b}`).join(', ') || 'NO PACT'
  })
  note(`${view.name}: pacts against the player: ${pact}`)
  if (/NO PACT/.test(pact)) problems.push(`${view.name}: no coalition was signed`)
  await openSheet(page, { kind: 'known' })
  if (view.every) await shoot(page, tag, '62a-known-after-conquest')
  await page.evaluate(() => { const b = document.querySelector('#sheet.open .body'); b.scrollTop = b.scrollHeight })
  if (main('62')) await shoot(page, tag, '62-coalition-in-who-you-know')
  if (view.every) { await openSheet(page, { kind: 'party', party: 'charter:1' }); await shoot(page, tag, '62b-party-what-they-heard', true) }

  // 63 on: a rival's war on the player. Harrow, by what it holds against the player's ground: its
  // warning says what it would go to war for; then its siege of a settlement of the player's
  if (view.every) {
    const warned = await rig(page, (R) => {
      const { s } = R
      R.led.remember(s, 'charter:1', 'staged', 'Your people fenced the river meadow', -6, 300, 'ground')
      s.charters[1].strength = 9
      R.actions.applyAction(s, { t: 'endTurn' })
      for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
      return `${s.charters[1].relation}, ${R.led.recordOf(s, 'charter:1').warned === null ? 'NOT warned' : 'warned'}`
    })
    note(`${view.name}: Harrow ${warned}`)
    await queue('63-card-warning-with-its-aim')
    const besieged = await rig(page, (R) => {
      const { s } = R
      for (let i = 0; i < 3 && s.charters[1].relation !== 'war'; i++) R.actions.applyAction(s, { t: 'endTurn' })
      const target = R.military.rivalTarget(s, 1)
      if (!target) return 'NO TARGET'
      const at = R.beside(target)
      s.units = s.units.filter(u => u.owner !== 1 || u.kind === 'raider')
      R.soldier(1, 'militia', at[0]); R.soldier(1, 'militia', at[at.length > 2 ? 2 : 1])
      // a garrison inside, so they sit down before it and do not storm
      target.buildings.works = 2
      const g = R.soldier(0, 'militia', target.tile); g.order = { kind: 'garrison', settlement: target.id }
      R.actions.applyAction(s, { t: 'endTurn' })
      for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
      R.target = target.id
      return `${target.name} tile ${target.tile}, besieged by ${R.war.besiegerOf(s, target)}, aim ${JSON.stringify(R.war.warWith(s, 1)?.theirAim)}`
    })
    note(`${view.name}: ${besieged}`)
    if (!/NO TARGET/.test(besieged)) {
      await mapAt(page, Number(/tile (\d+)/.exec(besieged)[1]))
      await shoot(page, tag, '64-besieged-on-the-map')
      await queue('64b-card-besieged')
      await openSheet(page, { kind: 'party', party: 'charter:1' })
      await shoot(page, tag, '65-party-their-war', true)
      // it falls to them and is held or taken; and they name their terms
      const fell = await rig(page, (R) => {
        const { s } = R
        const target = s.settlements[R.target]
        s.units = s.units.filter(u => !(u.owner === 0 && u.tile === target.tile))
        R.war.settlementFalls(s, target, 1, R.turn.makeContext(s), null, 'terms')
        delete s.diplomacy.parties['charter:1'].marks.peaceAsked
        R.actions.applyAction(s, { t: 'endTurn' })
        return `${target.name}: owner ${target.owner}, held by ${target.occupied?.by ?? '-'}; word ${s.diplomacy.messages.filter(m => m.party === 'charter:1').map(m => `${m.what} ${m.terms ?? ''}`).join(', ') || 'none'}`
      })
      note(`${view.name}: ${fell}`)
      await queue('66-card-their-terms')
      await openSheet(page, { kind: 'table', party: 'charter:1' })
      await shoot(page, tag, '66b-table-their-war', true)
    }
  }
  await ctx.close()
}

console.log(problems.length ? '\nPROBLEMS:\n' + problems.join('\n').slice(0, 4000) : '\nno page errors, nothing past the edge or cut off')
await browser.close()
await server.close()
