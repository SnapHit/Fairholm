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
// the main ones again at 320 wide and with the phone held sideways. PHASE=3 shoots phase 3's, war and
// conquest, into shots/diplomacy/phase-3: declaring war with an aim, the war meter on a party's sheet
// and in who you know, a siege on the map, the card of a settlement asking for terms, the sheet of
// one that has fallen, peace terms at the table, a coalition in who you know, and a rising. PHASE=4
// shoots phase 4's, the Crew's two roads and the ultimatum before war, into shots/diplomacy/phase-4: the
// Crew settlement's sheet with take or trade, an offer to it, a guide, a warden posted, a settlement
// asking to join and joined, a raid planned, its odds on the map and its result, the others
// answering, a demand for tribute, a raid on outlying ground, a settlement taken and the story it
// tells, and an ultimatum as a card, on its party's sheet and at the table. The default is phase 5's,
// the Company and the declaration, into shots/diplomacy/phase-5: the assessor's demand as it comes up
// by itself and as a card, with its counter-offers; time bought; the Company's cut and its bounty in
// the dispatch with his face; the declaration's sheet before and after, with who stands with you;
// pledged ships lying off the Landing; the wardens of a settlement that joined, on the map and on
// their card; and a kept settlement whose gates would open to a wave, and then do. Phase 6 adds the
// 20 pixel root font and a device pixel ratio of three.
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

const PHASE = process.env.PHASE || '5'
const OUT = process.env.OUT || `shots/diplomacy/phase-${PHASE === '6art' ? '6-art' : PHASE === '6' ? '6-polish' : PHASE}`
/** Whether a phase's set is shot: its own number, or phase 6, the polish, which shoots every phase's. */
const runs = (n) => PHASE === n || PHASE === '6'
const SEED = process.env.SEED || 'fairholm-diplomacy'
const ONLY = process.env.ONLY || ''
const PORT = 5208
mkdirSync(OUT, { recursive: true })

const VIEWS = [
  { name: '393x742', width: 393, height: 742, dpr: 2, every: true },
  { name: '320x640', width: 320, height: 640, dpr: 2 },
  // a phone held sideways, only when asked for with LANDSCAPE=1: phase 6 shoots it as a matter of course
  ...(process.env.LANDSCAPE || PHASE !== '1' ? [{ name: '844x390', width: 844, height: 390, dpr: 2 }] : []),
  // the polish (section 11): the main ones again with a 20 pixel root font, and at a device pixel
  // ratio of three, where a portrait that is soft would show it
  ...(PHASE === '6' ? [{ name: '393x742-font20', width: 393, height: 742, dpr: 2, font: 20 }, { name: '393x742-dpr3', width: 393, height: 742, dpr: 3 }] : []),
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
  if (view.font) await page.addStyleTag({ content: `html { font-size: ${view.font}px }` })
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
      // the portrait is cut at the waist by its band on purpose; the settlement screen's street and shelf scroll
      // sideways; and words said only to a screen reader are hidden on purpose
      if (el.closest('.mt-portrait') || el.closest('.settlement') || el.classList?.contains('sr')) continue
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

for (const view of runs('1') ? VIEWS : []) {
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

for (const view of runs('2') ? VIEWS : []) {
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

for (const view of runs('3') ? VIEWS : []) {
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

// ---- phase 4: the Crew, take or trade, and the ultimatum before war -------------------------------

for (const view of runs('4') ? VIEWS : []) {
  const tag = view.every ? '' : `${view.name}-`
  const { ctx, page } = await open(view)
  const g = await begin(page)
  note(`${view.name}: turn ${g.turn}, ${g.home}, ${g.settlements} settlements, ${g.crew} settlements of the Crew`)
  // Harrow by the answer that agrees a line, the other two bluntly, and each settlement of the Crew
  // asked to trade
  for (const id of g.targets) {
    const open = await meet(page, id)
    if (open !== id) { problems.push(`${view.name}: the meeting with ${id} did not open (${open})`); continue }
    await answer(page, id === 'charter:1' ? 0 : 1)
  }
  const main = (name) => view.every || ['70', '71', '73', '74', '75', '76a', '78', '79a', '80a', '81a', '82a'].some(n => name.startsWith(n))
  const queue = async (name, group) => {
    if (!main(name)) return
    await openSheet(page, { kind: 'queue' })
    await page.evaluate((group) => {
      const b = document.querySelector('#sheet.open .body')
      const cards = [...b.querySelectorAll('.card')]
      const c = cards.find(x => group && x.textContent.includes(group)) ?? cards.find(x => x.querySelector('.badge')) ?? cards[0]
      if (c) b.scrollTop = Math.max(0, c.offsetTop - 8)
    }, group)
    await shoot(page, tag, name)
  }
  const sheet = async (name, spec, unit = null, more = false) => {
    if (!main(name)) return
    await page.evaluate(({ spec, unit }) => { const a = window.fairholm; a.closeSheet(); a.scene.cam.view.activeUnit = unit; a.open(spec) }, { spec, unit })
    await shoot(page, tag, name, more && view.every)
  }
  // what play would have by the middle of a game, set by hand: stores, a purse, and what the colony
  // makes; and four settlements of the Crew, calm, each for its own part in the pictures
  const staged = await rig(page, async (R) => {
    const { s } = R
    R.autoAnswer = true
    R.crew = R.crew || await import('/src/sim/crew.ts')
    R.rng = R.rng || await import('/src/sim/rng.ts')
    R.settlement = R.settlement || await import('/src/sim/settlement.ts')
    R.labourM = R.labour
    const w = s.world.width
    const st = R.home()
    st.buildings.storage = 3
    Object.assign(st.stock, { linen: 140, cordage: 60, dye: 40, timber: 90, tooling: 22, horses: 40, arms: 60, flax: 40, hemp: 30, madder: 30, bloom: 30 })
    st.lastProduced = { ...st.lastProduced, linen: 6, cordage: 3, dye: 2 }
    s.charters[0].gold = 640
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
    for (const p of s.predecessors) { p.alarm = 0; p.closed = false }
    const crew = R.targets.filter(t => t.id.startsWith('crew:')).map(t => s.predecessors[Number(t.id.split(':')[1])])
    R.land = (tile) => R.worldgen.neighbours8(w, s.world.height, tile).filter(n => R.worldgen.isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain' && !s.settlements.some(y => y.tile === n) && !s.predecessors.some(q => q.tile === n))
    R.soldier = (kind, tile, quality = 'raw') => { const u = R.units.makeUnit(s, 0, kind, tile, R.labour.makeColonist(s, 'free')); u.order = { kind: 'reserve' }; u.quality = quality; s.units.push(u); return u }
    /** A settlement of the player's founded by hand so many tiles from a place, with ground seen round it. */
    R.outpost = (near, name, at = 4) => {
      for (let r = at; r < at + 4; r++) for (let i = 0; i < s.world.tiles.length; i++) {
        if (R.worldgen.dist(w, i, near) !== r || R.settlement.foundingProblem(s, i) !== null || R.land(i).length < 5) continue
        const x = R.settlement.foundSettlement(s, i, 0, [R.labour.makeColonist(s, 'free'), R.labour.makeColonist(s, 'free'), R.labour.makeColonist(s, 'contracted')], name)
        x.nameChosen = true
        x.orders.reviewed = true
        for (const n of [i, ...R.worldgen.neighbours8(w, s.world.height, i)]) for (const m of [n, ...R.worldgen.neighbours8(w, s.world.height, n)]) s.world.tiles[m].explored = true
        R.settlement.syncWorkedTiles(s)
        return x
      }
      return null
    }
    /** Take an action on the game with luck that makes it come out a given way: tried on copies first. */
    R.lucky = (action, ok) => {
      for (let k = 1; k < 300; k++) {
        const t = structuredClone(s)
        t.rng.play = R.rng.playRng(k * 7919)
        try { R.actions.applyAction(t, action) } catch (e) { return String(e.message) }
        if (ok(t)) { s.rng.play = R.rng.playRng(k * 7919); R.actions.applyAction(s, action); return 'done' }
      }
      return 'never came out that way'
    }
    // the settlement raided is one whose wardens are on foot; the one whose speaker leads them (madder,
    // mounted) is the one made to pay and then taken
    R.A = crew[0].id; R.B = crew[1].id; R.Cc = crew[3 % crew.length].id; R.D = crew[2].id
    // A, courted: an agent four turns in, a gift they remember, and a standing purchase
    const A = s.predecessors[R.A]
    A.agent = true
    A.agentSince = s.turn - 4
    R.actions.applyAction(s, { t: 'gift', party: `crew:${R.A}`, gift: { gold: 120 } })
    R.actions.applyAction(s, { t: 'crewPurchase', crew: R.A, good: 'linen' })
    // B, trusted, with a settlement of the player's four tiles off that grows what they grow
    const B = s.predecessors[R.B]
    R.led.remember(s, `crew:${R.B}`, 'staged', 'A season of fair dealing', 3, 60)
    const post = R.outpost(B.tile, 'Tarn', 4)
    if (post) { post.stock[B.teaches] = 24; post.stock.food = 30; R.post = post.id }
    s.charters[0].gold = 640
    return `A ${A.name} (${A.teaches}), B ${B.name} (${B.teaches}), C ${s.predecessors[R.Cc].name}, D ${s.predecessors[R.D].name}; Tarn ${post ? 'founded' : 'NOT FOUNDED'}; standing A ${R.dip.standing(s, 'crew:' + R.A)}`
  })
  note(`${view.name}: ${staged}`)
  if (/NOT FOUNDED/.test(staged)) problems.push('no ground for the outpost near B')
  const ids = await page.evaluate(() => ({ A: window.rig.A, B: window.rig.B, C: window.rig.Cc, D: window.rig.D, post: window.rig.post }))

  // 70: the Crew settlement's sheet, with take or trade (mockup 6)
  await sheet('70-crew-take-or-trade', { kind: 'predecessor', id: ids.A }, null, true)
  // the two roads themselves, at every size: on a small phone they are a scroll below the head
  await page.evaluate(() => { const b = document.querySelector('#sheet.open .body'); const r = b?.querySelector('.road.trade'); if (r) b.scrollTop = Math.max(0, r.offsetTop - 60) })
  await shoot(page, tag, '70b-crew-take-or-trade-roads')
  // 71: an offer to a settlement that trusts the player: a purchase, a guide, a warden, a gift
  await sheet('71-crew-offer', { kind: 'crewOffer', crew: ids.B }, null, true)

  // 77: a guide. The country round them put back under fog first, as it would be for a colony that
  // had not walked it, then the guide taken through the game's own action
  const guide = await rig(page, (R) => {
    const { s } = R
    const B = s.predecessors[R.B]
    const w = s.world.width
    const near = (i) => s.settlements.some(x => x.owner === 0 && R.worldgen.dist(w, x.tile, i) <= 2)
    for (let i = 0; i < s.world.tiles.length; i++) if (R.worldgen.dist(w, i, B.tile) <= 10 && R.worldgen.dist(w, i, B.tile) > 1 && !near(i)) s.world.tiles[i].explored = false
    R.actions.applyAction(s, { t: 'gift', party: `crew:${R.B}`, gift: { gold: 60 } })
    return `sites ${R.crew.guideSites(s, B).join(',')}; cost ${R.crew.guideCost(s, B)}; ${R.crew.guideProblem(s, B) ?? 'can be had'}; tile ${B.tile}`
  })
  note(`${view.name}: the guide: ${guide}`)
  const bTile = Number(/tile (\d+)/.exec(guide)[1])
  if (main('77a')) { await mapAt(page, bTile, 26); await shoot(page, tag, '77a-guide-before') }
  const guided = await rig(page, (R) => { try { R.actions.applyAction(R.s, { t: 'guide', crew: R.B }); return R.s.dispatch[R.s.dispatch.length - 1].text } catch (e) { return 'REFUSED: ' + e.message } })
  note(`${view.name}: ${guided}`)
  if (/REFUSED/.test(guided)) problems.push(`the guide: ${guided}`)
  if (main('77b')) { await mapAt(page, bTile, 26); await shoot(page, tag, '77b-guide-after') }

  // 78: protection. A warden posted at Tarn, through the game's own action, and Tarn's screen
  if (ids.post !== undefined) {
    const posted = await rig(page, (R) => { try { R.actions.applyAction(R.s, { t: 'protection', crew: R.B, settlement: R.post }); return R.s.dispatch[R.s.dispatch.length - 1].text } catch (e) { return 'REFUSED: ' + e.message } })
    note(`${view.name}: ${posted}`)
    if (/REFUSED/.test(posted)) problems.push(`protection: ${posted}`)
    await sheet('78a-protection-warden-posted', { kind: 'settlement', id: ids.post })
    await sheet('78b-crew-with-a-warden-out', { kind: 'predecessor', id: ids.B }, null, true)
  }

  // 79: joining. The agent's time and their standing brought to where they ask, and a turn ended
  const asked = await rig(page, (R) => {
    const { s } = R
    const A = s.predecessors[R.A]
    A.agentSince = s.turn - R.crew.joiningAgentTurns(s)
    R.led.remember(s, `crew:${R.A}`, 'staged', 'Years of fair dealing', 3, 60)
    R.actions.applyAction(s, { t: 'endTurn' })
    const j = R.crew.joining(s, A, R.dip.standing(s, 'crew:' + R.A))
    return `${j.met} of ${j.of}; word ${s.diplomacy.messages.map(m => `${m.party} ${m.what}`).join(', ') || 'none'}`
  })
  note(`${view.name}: joining: ${asked}`)
  if (!/join/.test(asked)) problems.push('the settlement did not ask to join')
  await queue('79a-card-asks-to-join', 'asks to join')
  await sheet('79b-crew-asking', { kind: 'predecessor', id: ids.A })
  const joined = await rig(page, (R) => {
    const { s } = R
    const m = s.diplomacy.messages.find(x => x.what === 'join')
    if (!m) return 'NO WORD'
    R.actions.applyAction(s, { t: 'answerWord', message: m.id, choice: 0 })
    R.joined = s.predecessors[R.A].gone?.settlement
    return `${s.dispatch.filter(d => /has joined you/.test(d.text)).pop()?.text}; settlement ${R.joined}`
  })
  note(`${view.name}: ${joined}`)
  const joinedId = Number(/settlement (\d+)/.exec(joined)?.[1] ?? -1)
  if (joinedId >= 0) {
    await sheet('79c-joined-settlement', { kind: 'settlement', id: joinedId })
    await queue('79d-card-company-due', 'wants its due')
    await sheet('79e-crew-joined', { kind: 'predecessor', id: ids.A })
    await rig(page, (R) => { const m = R.s.diplomacy.messages.find(x => x.what === 'joinDue'); if (m) R.actions.applyAction(R.s, { t: 'answerWord', message: m.id, choice: 0 }) })
  }

  // 72 to 74: a raid. An outrider beside the third settlement, the raid planned from its sheet, its
  // odds on the map, and its result
  const rider = await rig(page, (R) => {
    const { s } = R
    const p = s.predecessors[R.Cc]
    for (const q of s.predecessors) { q.alarm = 0; q.closed = false }
    const u = R.soldier('outrider', R.land(p.tile)[0])
    R.rider = u.id
    return `${u.id} tile ${p.tile}`
  })
  const riderId = Number(rider.split(' ')[0]), cTile = Number(/tile (\d+)/.exec(rider)[1])
  await sheet('72a-take-with-a-unit-beside', { kind: 'predecessor', id: ids.C }, riderId, true)
  await rig(page, (R) => { R.actions.applyAction(R.s, { t: 'planCrew', crew: R.Cc, intent: 'raid' }) })
  if (view.every) {
    await page.evaluate(({ id, unit }) => { const a = window.fairholm; a.closeSheet(); a.scene.cam.view.activeUnit = unit; a.open({ kind: 'predecessor', id }); const b = document.querySelector('#sheet.open .body'); const r = b.querySelector('.road.take'); if (r) b.scrollTop = Math.max(0, r.offsetTop - 60) }, { id: ids.C, unit: riderId })
    await shoot(page, tag, '72b-raid-planned')
  }
  if (main('73')) {
    await mapAt(page, cTile)
    await page.evaluate(({ unit, tile }) => { const a = window.fairholm; const u = a.state.units.find(x => x.id === unit); a.select(unit); a.plot(u, tile) }, { unit: riderId, tile: cTile })
    await shoot(page, tag, '73-raid-odds-on-the-map')
    await page.evaluate(() => { const a = window.fairholm; a.open({ kind: 'unit', id: a.scene.cam.view.activeUnit }) })
    if (view.every) await shoot(page, tag, '73b-raid-odds-on-the-unit-sheet')
  }
  const raided = await rig(page, (R) => {
    const out = R.lucky({ t: 'attack', unit: R.rider, tile: R.s.predecessors[R.Cc].tile }, t => (t.predecessors[R.Cc].raids ?? 0) === 1)
    return `${out}: ${R.s.dispatch.filter(d => /raided/.test(d.text)).pop()?.text ?? 'NO RAID'}`
  })
  note(`${view.name}: ${raided}`)
  if (/NO RAID/.test(raided)) problems.push('the raid did not come off')
  if (main('74')) {
    await page.evaluate(({ id, unit }) => { const a = window.fairholm; a.closeSheet(); a.scene.cam.view.activeUnit = unit; a.open({ kind: 'predecessor', id }); const b = document.querySelector('#sheet.open .body'); const r = b.querySelector('.road.take'); if (r) b.scrollTop = Math.max(0, r.offsetTop - 60) }, { id: ids.C, unit: riderId })
    await shoot(page, tag, '74-raid-result')
  }
  await sheet('74a-raided-settlement-head', { kind: 'predecessor', id: ids.C }, riderId)
  await sheet('74b-raid-in-the-dispatch', { kind: 'dispatch' })
  // 75: the others answering: what another settlement holds against the player now
  await page.evaluate(({ id }) => { const a = window.fairholm; a.closeSheet(); a.scene.cam.view.activeUnit = null; a.open({ kind: 'predecessor', id }) }, { id: ids.B })
  if (main('75')) {
    await page.evaluate(() => { const b = document.querySelector('#sheet.open .body'); const l = [...b.querySelectorAll('.section-title')].find(x => /Why they feel/.test(x.textContent)); if (l) b.scrollTop = Math.max(0, l.offsetTop - 330) })
    await shoot(page, tag, '75-the-others-answer')
  }
  await sheet('75b-the-others-answer-head', { kind: 'predecessor', id: ids.B })
  await sheet('75c-who-you-know', { kind: 'known' }, null, true)

  // 76: tribute. The rider beside the fourth settlement: the demand, and what they pay
  const tribute = await rig(page, (R) => {
    const { s } = R
    const p = s.predecessors[R.D]
    if (p.id === R.Cc) return 'ONLY THREE'
    p.alarm = 0
    const u = s.units.find(x => x.id === R.rider)
    u.tile = R.land(p.tile)[0]
    u.moves = 1
    return `${R.crew.wouldPay(s, u, p) ? 'they would pay' : 'they would not'}; ${R.crew.tributeProblem(s, u, p) ?? 'can be demanded'}`
  })
  note(`${view.name}: tribute: ${tribute}`)
  if (!/ONLY THREE/.test(tribute)) {
    await page.evaluate(({ id, unit }) => { const a = window.fairholm; a.closeSheet(); a.scene.cam.view.activeUnit = unit; a.open({ kind: 'predecessor', id }); const b = document.querySelector('#sheet.open .body'); const r = b.querySelector('.road.take'); if (r) b.scrollTop = Math.max(0, r.offsetTop - 60) }, { id: ids.D, unit: riderId })
    if (main('76a')) await shoot(page, tag, '76a-tribute-demand')
    const paid = await rig(page, (R) => { try { R.actions.applyAction(R.s, { t: 'demandTribute', unit: R.rider, crew: R.D }); R.actions.applyAction(R.s, { t: 'endTurn' }); return R.s.dispatch.filter(d => /will pay|would not pay/.test(d.text)).pop()?.text } catch (e) { return 'REFUSED: ' + e.message } })
    note(`${view.name}: ${paid}`)
    if (view.every) {
      await page.evaluate(({ id, unit }) => { const a = window.fairholm; a.closeSheet(); a.scene.cam.view.activeUnit = unit; a.open({ kind: 'predecessor', id }); const b = document.querySelector('#sheet.open .body'); const r = b.querySelector('.road.take'); if (r) b.scrollTop = Math.max(0, r.offsetTop - 60) }, { id: ids.D, unit: riderId })
      await shoot(page, tag, '76b-tribute-paid')
      const dTile = await page.evaluate(() => window.rig.s.predecessors[window.rig.D].tile)
      await mapAt(page, dTile)
      await shoot(page, tag, '76c-tribute-on-the-map')
    }
  }

  // 80: a raid on outlying ground. A settlement of the player's three tiles from the one raided,
  // which is hostile now, working ploughed ground with nobody under arms inside
  const lying = await rig(page, (R) => {
    const { s } = R
    const p = s.predecessors[R.Cc]
    const x = R.outpost(p.tile, 'Marsh End', 3)
    if (!x) return 'NOT FOUNDED'
    R.marsh = x.id
    const w = s.world.width
    const lab = R.labour
    const tile = lab.workableTiles(s, x).find(t => t !== x.tile && R.worldgen.dist(w, t, p.tile) <= 3 && R.worldgen.isLand(s.world.tiles[t]))
    for (const c of x.colonists) c.job = { kind: 'idle' }
    if (tile !== undefined) { x.colonists[0].job = { kind: 'tile', tile, good: 'food' }; s.world.tiles[tile].improved = true }
    R.settlement.syncWorkedTiles(s)
    for (const c of x.colonists.slice(1)) { c.job = lab.defaultJob(s, x); R.settlement.syncWorkedTiles(s) }
    x.stock.arms = 20
    x.stock.food = 30
    p.rode = s.turn - 7
    return `${x.name} tile ${x.tile}, works ${tile}; ${p.name} ${R.dip.standingWord(s, 'crew:' + p.id)}; open ${R.crew.openGround(s, p).length}`
  })
  note(`${view.name}: outlying ground: ${lying}`)
  if (!/NOT FOUNDED/.test(lying)) {
    await queue('80a-card-ground-open-to-riders', 'lies open to')
    const rode = await rig(page, (R) => { R.actions.applyAction(R.s, { t: 'endTurn' }); return R.s.dispatch.filter(d => /rode against/.test(d.text)).pop()?.text ?? 'NO RIDE' })
    note(`${view.name}: ${rode}`)
    if (/NO RIDE/.test(rode)) problems.push('the wardens did not ride')
    await sheet('80b-riders-in-the-dispatch', { kind: 'dispatch' })
    if (view.every) { await mapAt(page, Number(/tile (\d+)/.exec(lying)[1])); await shoot(page, tag, '80c-hostile-on-the-map') }
  }

  // 81: a settlement taken, and the story it tells now. The fourth settlement, its wardens beaten
  // and then its people, by luck made to come out that way
  const taken = await rig(page, (R) => {
    const { s } = R
    const p = s.predecessors[R.D].gone ? null : s.predecessors[R.D]
    if (!p || p.id === R.Cc) return 'NOTHING TO TAKE'
    const u = s.units.find(x => x.id === R.rider)
    u.quality = 'sworn'
    u.tile = R.land(p.tile)[0]
    R.actions.applyAction(s, { t: 'planCrew', crew: p.id, intent: 'take' })
    let out = ''
    for (let k = 0; k < 12 && !p.gone; k++) {
      u.moves = 1
      const before = p.beaten?.n ?? 0
      out = R.lucky({ t: 'attack', unit: u.id, tile: p.tile }, t => !!t.predecessors[p.id].gone || (t.predecessors[p.id].beaten?.n ?? 0) > before)
    }
    return `${out}: ${p.gone ? `taken, settlement ${p.gone.settlement}` : 'NOT TAKEN'}`
  })
  note(`${view.name}: ${taken}`)
  if (/taken, settlement/.test(taken)) {
    await sheet('81a-the-story-told', { kind: 'dispatch' })
    await sheet('81b-crew-taken', { kind: 'predecessor', id: ids.D })
    await sheet('81c-taken-settlement', { kind: 'settlement', id: Number(/settlement (\d+)/.exec(taken)[1]) })
    await sheet('81d-who-you-know', { kind: 'known' }, null, true)
  }

  // 82: an ultimatum. A settlement founded inside the line agreed with Harrow, through the game's own
  // action, and the turn ended: no war, and word with a price and six turns
  const ult = await rig(page, async (R) => {
    const { s } = R
    R.ult = R.ult || await import('/src/sim/ultimatum.ts')
    const w = s.world.width
    const harrow = s.settlements.find(x => x.owner === 1)
    const line = R.led.inForce(s, 'charter:1', 'line')
    if (!line) return 'NO LINE'
    const site = s.world.tiles.map((t, i) => i).find(i => R.worldgen.dist(w, i, harrow.tile) >= 4 && R.worldgen.dist(w, i, harrow.tile) <= 6 && R.settlement.foundingProblem(s, i) === null && R.land(i).length >= 4)
    if (site === undefined) return 'NO SITE'
    const u = R.units.makeUnit(s, 0, 'colonist', site, R.labour.makeColonist(s, 'free'))
    s.units.push(u)
    R.actions.applyAction(s, { t: 'found', unit: u.id, name: 'Overreach' })
    const x = s.settlements.find(y => y.tile === site)
    x.colonists.push(R.labour.makeColonist(s, 'free'), R.labour.makeColonist(s, 'free'))
    for (const c of x.colonists) { c.job = R.labour.defaultJob(s, x); R.settlement.syncWorkedTiles(s) }
    x.stock.food = 30
    const r = R.led.record(s, 'charter:1')
    r.lines = r.lines.filter(l => l.key !== 'meeting')
    r.wear = {}
    s.charters[0].gold = 420
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
    R.actions.applyAction(s, { t: 'endTurn' })
    const m = R.ult.openUltimatum(s, 'charter:1')
    return m ? `${m.gold} gold, ${m.tiles.length} tiles, until ${m.until} (turn ${s.turn}); relation ${s.charters[1].relation}; standing ${R.dip.standing(s, 'charter:1')}` : `NO ULTIMATUM: standing ${R.dip.standing(s, 'charter:1')}, relation ${s.charters[1].relation}`
  })
  note(`${view.name}: the ultimatum: ${ult}`)
  if (/^NO/.test(ult)) problems.push(`the ultimatum did not come: ${ult}`)
  else {
    await queue('82a-card-ultimatum', 'sends an ultimatum')
    await sheet('82b-party-ultimatum', { kind: 'party', party: 'charter:1' }, null, true)
    if (main('82c')) {
      await page.evaluate(() => { const a = window.fairholm; a.closeSheet(); a.openTable('charter:1', { give: [{ kind: 'goods', good: 'linen', amount: 20 }], ask: [], both: [] }) })
      await shoot(page, tag, '82c-table-ultimatum', view.every)
    }
    const paid = await rig(page, (R) => {
      const { s } = R
      const m = R.ult.openUltimatum(s, 'charter:1')
      R.actions.applyAction(s, { t: 'answerWord', message: m.id, choice: 0 })
      for (let k = 0; k < 3; k++) R.actions.applyAction(s, { t: 'endTurn' })
      return `${s.dispatch.filter(d => /stops short of war/.test(d.text)).pop()?.text}; relation ${s.charters[1].relation}; standing ${R.dip.standing(s, 'charter:1')}`
    })
    note(`${view.name}: ${paid}`)
    if (/relation war/.test(paid)) problems.push('paying the ultimatum did not stop the war')
    await sheet('82d-party-after-paying', { kind: 'party', party: 'charter:1' }, null, true)
  }
  await ctx.close()
}

// ---- phase 5: the Company and the declaration ------------------------------------------------------

for (const view of runs('5') ? VIEWS : []) {
  const tag = view.every ? '' : `${view.name}-`
  const { ctx, page } = await open(view)
  const g = await begin(page)
  note(`${view.name}: turn ${g.turn}, ${g.home}, ${g.settlements} settlements, ${g.crew} settlements of the Crew`)
  // Harrow by the answer that agrees a line, the other two bluntly, and each settlement of the Crew
  // asked to trade
  for (const id of g.targets) {
    const open = await meet(page, id)
    if (open !== id) { problems.push(`${view.name}: the meeting with ${id} did not open (${open})`); continue }
    await answer(page, id === 'charter:1' ? 0 : 1)
  }
  const main = (name) => view.every || ['90', '90b', '92', '94', '95', '96', '97', '97b', '99a', '99b'].some(n => name.startsWith(n + '-'))
  const queue = async (name, group) => {
    if (!main(name)) return
    await openSheet(page, { kind: 'queue' })
    await page.evaluate((group) => {
      const b = document.querySelector('#sheet.open .body')
      const cards = [...b.querySelectorAll('.card')]
      const c = cards.find(x => group && x.textContent.includes(group)) ?? cards.find(x => x.querySelector('.badge')) ?? cards[0]
      if (c) b.scrollTop = Math.max(0, c.offsetTop - 8)
    }, group)
    await shoot(page, tag, name)
  }
  const sheet = async (name, spec, more = false) => {
    if (!main(name)) return
    await page.evaluate(({ spec }) => { const a = window.fairholm; a.closeSheet(); a.scene.cam.view.activeUnit = null; a.open(spec) }, { spec })
    await shoot(page, tag, name, more && view.every)
  }
  /** The dispatch, scrolled to its first line that says something. */
  const dispatch = async (name, words) => {
    if (!main(name)) return
    await page.evaluate(({ words }) => {
      const a = window.fairholm
      a.closeSheet()
      a.open({ kind: 'dispatch' })
      const b = document.querySelector('#sheet.open .body')
      const cards = [...b.querySelectorAll('.card')]
      const hits = cards.filter(x => words.some(k => x.textContent.includes(k)))
      const c = hits[0]
      if (c) b.scrollTop = Math.max(0, c.offsetTop - 60)
    }, { words })
    await shoot(page, tag, name)
  }

  // what play would have by the middle of a game, set by hand: stores and a purse. Then the
  // Company's first demand, which a turn's end brings to the player the way play does
  const staged = await rig(page, async (R) => {
    const { s } = R
    R.autoAnswer = true
    R.crew = R.crew || await import('/src/sim/crew.ts')
    R.rng = R.rng || await import('/src/sim/rng.ts')
    R.war = R.war || await import('/src/sim/war.ts')
    R.company = R.company || await import('/src/sim/company.ts')
    R.settlement = R.settlement || await import('/src/sim/settlement.ts')
    const w = s.world.width
    const st = R.home()
    st.buildings.storage = 3
    Object.assign(st.stock, { linen: 36, cordage: 14, dye: 12, timber: 60, tooling: 22, horses: 40, arms: 60, flax: 20 })
    s.charters[0].gold = 340
    s.company.charge = 0.05
    s.company.demandsAccepted = 0
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
    for (const p of s.predecessors) { p.alarm = 0; p.closed = false }
    R.land = (tile) => R.worldgen.neighbours8(w, s.world.height, tile).filter(n => R.worldgen.isLand(s.world.tiles[n]) && s.world.tiles[n].terrain !== 'mountain' && !s.settlements.some(y => y.tile === n) && !s.predecessors.some(q => q.tile === n && !q.gone))
    R.soldier = (owner, kind, tile, quality = 'raw') => { const u = R.units.makeUnit(s, owner, kind, tile, owner === 0 ? R.labour.makeColonist(s, 'free') : null); u.order = owner === 0 ? { kind: 'reserve' } : null; u.quality = quality; s.units.push(u); return u }
    R.lucky = (action, ok) => {
      for (let k = 1; k < 300; k++) {
        const t = structuredClone(s)
        t.rng.play = R.rng.playRng(k * 7919)
        try { R.actions.applyAction(t, action) } catch (e) { return String(e.message) }
        if (ok(t)) { s.rng.play = R.rng.playRng(k * 7919); R.actions.applyAction(s, action); return 'done' }
      }
      return 'never came out that way'
    }
    R.second = (id, name, pop) => {
      const first = s.settlements.find(x => x.owner === id)
      for (let r = 3; r < 9; r++) for (let i = 0; i < s.world.tiles.length; i++) {
        if (R.worldgen.dist(w, i, first.tile) !== r || R.settlement.foundingProblem(s, i) !== null || R.land(i).length < 5) continue
        const x = R.settlement.foundSettlement(s, i, id, [], name)
        x.abstractPop = pop
        x.nameChosen = true
        x.seen = { turn: s.turn, pop, buildings: { ...x.buildings } }
        for (const n of [i, ...R.worldgen.neighbours8(w, s.world.height, i)]) for (const m of [n, ...R.worldgen.neighbours8(w, s.world.height, n)]) s.world.tiles[m].explored = true
        return x
      }
      return null
    }
    const crew = R.targets.filter(t => t.id.startsWith('crew:')).map(t => s.predecessors[Number(t.id.split(':')[1])])
    // the settlement that joins is the one whose speaker leads the wardens (madder, mounted), with one
    // that is on foot beside it in the pictures; the one raided is another
    R.J = crew[2].id; R.K = crew[0].id; R.Rd = crew[1].id
    // the first demand: the Company is not yet met, and is met at it
    delete s.diplomacy.parties.company
    s.company.demand = { turnOffered: s.turn, rise: 0.03, good: 'linen' }
    R.actions.applyAction(s, { t: 'endTurn' })
    s.company.demand.turnOffered = s.turn
    R.led.record(s, 'company').met = s.turn
    window.fairholm.demandShown = null
    return `demand open, first ${R.company.firstDemand(s)}; choices ${R.company.demandChoices(s).map(c => c.label).join(', ')}`
  })
  note(`${view.name}: ${staged}`)

  // 90: the assessor's demand, as it comes up by itself the first time
  const up = await page.evaluate(() => window.fairholm.sheet.kind)
  if (up !== 'demand') problems.push(`${view.name}: the first demand's sheet did not come up by itself (${up})`)
  if (main('90-')) await shoot(page, tag, '90-assessor-demand', view.every)
  // 90b: and as the card at the top of the queue, with the same answers
  await queue('90b-card-demand', 'The Company demands')
  // 91: time bought, through the sheet's own button. The demand waits, and the sheet says what is left
  await page.evaluate(() => { const a = window.fairholm; a.closeSheet(); a.open({ kind: 'demand' }) })
  await page.evaluate(() => { [...document.querySelectorAll('#sheet .mt-answers .answer')].find(b => /Buy time/.test(b.textContent))?.click() })
  const bought = await page.evaluate(() => `${window.fairholm.state.company.demand?.extended ?? 'NOT BOUGHT'}, sheet ${window.fairholm.sheet.kind}`)
  note(`${view.name}: time bought: ${bought}`)
  if (/NOT/.test(bought)) problems.push('time was not bought from the sheet')
  if (view.every) await shoot(page, tag, '91-demand-time-bought', false, true)
  // 91b: a demand with nothing to counter it with: the stores bare and the purse short
  if (view.every) {
    await rig(page, (R) => { R.keep = { stock: { ...R.home().stock }, gold: R.s.charters[0].gold, others: R.s.settlements.filter(x => x.owner === 0).map(x => ({ id: x.id, stock: { ...x.stock } })) }; for (const x of R.s.settlements) if (x.owner === 0) for (const k of Object.keys(x.stock)) if (k !== 'food') x.stock[k] = 0; R.s.charters[0].gold = 20; delete R.s.company.demand.extended })
    await sheet('91b-demand-no-counter', { kind: 'demand' })
    await rig(page, (R) => { for (const o of R.keep.others) Object.assign(R.s.settlements[o.id].stock, o.stock); R.s.charters[0].gold = R.keep.gold; R.s.company.demand.extended = 12 })
  }
  // part paid in goods, through the card's own answer
  const paid = await rig(page, (R) => {
    const { s } = R
    const c = R.company.demandChoices(s).find(x => x.label === 'Pay part in goods')
    if (!c) return 'NO GOODS COUNTER'
    R.actions.applyAction(s, c.action)
    return s.dispatch[s.dispatch.length - 1].text
  })
  note(`${view.name}: ${paid}`)
  if (/^NO/.test(paid)) problems.push('the goods counter was not offered')

  // the cut and the bounty. A raid on a settlement of the Crew that gets through, and a settlement
  // of Sable's that falls and is kept with the purse short, both by the game's own actions
  const took = await rig(page, (R) => {
    const { s } = R
    const p = s.predecessors[R.Rd]
    if (p.teaches === 'madder') p.teaches = 'flax'
    const u = R.soldier(0, 'outrider', R.land(p.tile)[0], 'sworn')
    R.actions.applyAction(s, { t: 'planCrew', crew: p.id, intent: 'raid' })
    const raid = R.lucky({ t: 'attack', unit: u.id, tile: p.tile }, t => (t.predecessors[p.id].raids ?? 0) === 1)
    s.units = s.units.filter(x => x !== u)
    for (const ch of s.charters.slice(1)) for (const x of s.settlements.filter(y => y.owner === ch.id)) x.abstractPop = Math.max(x.abstractPop, 9)
    const cross = s.settlements.find(x => x.owner === 3 && x.tile !== s.charters[3].landing) ?? R.second(3, 'Sable Cross', 7)
    cross.abstractPop = 7
    cross.seen = { turn: s.turn, pop: 7, buildings: { ...cross.buildings } }
    R.cross = cross.id
    R.actions.applyAction(s, { t: 'declareWar', party: 'charter:3', aim: { kind: 'take', settlement: cross.id } })
    R.garrison = R.soldier(0, 'militia', R.land(cross.tile)[0])
    R.war.settlementFalls(s, cross, 0, R.turn.makeContext(s), R.garrison)
    s.charters[0].gold = 60
    R.actions.applyAction(s, { t: 'fall', settlement: cross.id, choice: 'keep' })
    // a payment lands, and the Company keeps what it is still owed out of it
    const owed = s.diplomacy.owed
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
    return `raid ${raid}; ${cross.name} kept, owed ${owed}; bitter ${!!cross.bitter}`
  })
  note(`${view.name}: ${took}`)
  // 93: the Company's own sheet says what it is still owed
  if (view.every) await sheet('93-company-owed', { kind: 'party', party: 'company' }, true)
  await rig(page, (R) => {
    const { s } = R
    s.company.payments.push({ due: s.turn + 1, gold: Math.round(s.diplomacy.owed) + 140, word: 0 })
    // peace with Sable on the spot, so the pictures after are of the Company and not of that war
    R.actions.applyAction(s, { t: 'endTurn' })
    for (const m of [...s.diplomacy.messages]) R.led.closeMessage(s, m.id)
  })
  // 92: the dispatch: the demand paid in goods, the bounty and the cut, each with his face
  await dispatch('92-dispatch-cut-and-bounty', ['took its cut', 'paid its bounty'])
  if (view.every) await dispatch('92b-dispatch-demand-in-goods', ['paid part of the Company'])

  // what stands with the player when the charter is torn up, brought about by the game's actions
  // where it can be: a settlement of the Crew that joins, through its own word and the answer; a
  // pledge of ships, set by hand as a deal at the table would set it; and the kept settlement
  const ready = await rig(page, (R) => {
    const { s } = R
    const out = []
    for (const id of [R.J, R.K]) {
      const p = s.predecessors[id]
      const party = `crew:${id}`
      p.alarm = 0
      p.agent = true
      p.agentSince = s.turn - R.crew.joiningAgentTurns(s)
      R.led.record(s, party).lines = R.led.record(s, party).lines.filter(l => !l.key.startsWith('heard') && l.key !== 'company')
      R.led.remember(s, party, 'staged', 'Years of fair dealing', 12, 400)
      s.diplomacy.struck = null
    }
    R.actions.applyAction(s, { t: 'endTurn' })
    for (const id of [R.J, R.K]) {
      const m = R.led.openMessage(s, `crew:${id}`)
      if (!m) { out.push(`NO WORD from ${s.predecessors[id].name}: ${R.crew.joining(s, s.predecessors[id], R.dip.standing(s, 'crew:' + id)).lines.filter(l => !l.ok).map(l => l.text).join('; ')}`); continue }
      R.actions.applyAction(s, { t: 'answerWord', message: m.id, choice: 0 })
      s.charters[0].gold = Math.max(s.charters[0].gold, 400)
      const due = R.led.openMessage(s, 'company')
      if (due) R.actions.applyAction(s, { t: 'answerWord', message: due.id, choice: 0 })
      out.push(`${s.predecessors[id].name} joined`)
    }
    R.led.agree(s, 'charter:1', 'pledge', 0, { by: 'them', open: true })
    // the garrison of the kept settlement walks off, and a turn passes
    s.units = s.units.filter(u => u !== R.garrison)
    const cross = s.settlements[R.cross]
    if (!cross.bitter) cross.bitter = { until: s.turn + 44, from: 3, idle: 0 }
    cross.bitter.idle = 0
    s.company.fleetStrength = 18
    for (const x of s.settlements) if (x.owner === 0) x.resolve = 1
    s.charters[0].unlocked.fleet = true
    s.charters[0].gold = 480
    return out.join('; ') + `; ${cross.name} bitter, owner ${cross.owner}`
  })
  note(`${view.name}: ${ready}`)
  if (/NO WORD/.test(ready)) problems.push(`a settlement did not ask to join: ${ready}`)

  // 94: the declaration's sheet before it is made: who would stand with you, and what would not hold
  await sheet('94-declaration-before', { kind: 'declaration' }, true)
  if (main('94-')) {
    await page.evaluate(() => { const b = document.querySelector('#sheet.open .body'); const r = b?.querySelector('.stands-row'); if (r) b.scrollTop = Math.max(0, r.offsetTop - 80) })
    await shoot(page, tag, '94b-declaration-who-would-stand')
  }
  // declared, by the sheet's own button
  await page.evaluate(() => { const a = window.fairholm; a.closeSheet(); a.open({ kind: 'declaration' }) })
  await page.evaluate(() => { [...document.querySelectorAll('#sheet .btn')].find(b => /^Declare$/.test(b.textContent.trim()))?.click() })
  const declared = await page.evaluate(() => { const s = window.fairholm.state; return `${s.declaration?.declared ? 'declared' : 'NOT DECLARED'}; pledged ${JSON.stringify(s.declaration?.pledged ?? null)}; pool ${s.company.fleetPool?.length}; wardens ${s.units.filter(u => u.owner === 0 && (u.kind === 'warden' || u.kind === 'mountedWarden')).map(u => u.kind).join(',')}; ships ${s.units.filter(u => u.pledged !== undefined).map(u => u.tile).join(',')}` })
  note(`${view.name}: ${declared}`)
  if (/NOT DECLARED/.test(declared)) problems.push('the declaration was not made from its sheet')
  const at = await page.evaluate(() => {
    const s = window.fairholm.state, R = window.rig
    const ship = s.units.find(u => u.pledged !== undefined)
    const J = s.settlements[s.predecessors[R.J].gone.settlement], K = s.settlements[s.predecessors[R.K].gone.settlement]
    return { landing: R.home().tile, ship: ship?.tile ?? null, shipId: ship?.id ?? null, J: J.tile, K: K.tile, wardenJ: s.units.find(u => u.home === J.id)?.id ?? null, wardenK: s.units.find(u => u.home === K.id)?.id ?? null, cross: s.settlements[R.cross].tile }
  })
  // 95: the pledged ships, lying off the Landing the day the charter is torn up
  if (at.ship === null) problems.push('no pledged ship lies off the Landing')
  else {
    await mapAt(page, at.landing)
    if (main('95-')) await shoot(page, tag, '95-pledged-ships-off-the-landing')
    if (view.every) {
      await page.evaluate((tile) => window.fairholm.lookAt(tile), at.ship)
      await shoot(page, tag, '95b-pledged-ship-card')
      await page.evaluate((id) => { const a = window.fairholm; a.deselect(); a.open({ kind: 'unit', id }) }, at.shipId)
      await shoot(page, tag, '95c-pledged-ship-sheet')
    }
  }
  // 96: the dispatch of that turn: the pledge kept, and the wardens sent, each with a face
  await dispatch('96-dispatch-declaration', ['kept the pledge', 'sent the wardens'])
  // 97: the wardens of a settlement that joined, as units on the map, and one chosen: its card
  if (at.wardenJ === null) problems.push('no warden was fielded')
  else {
    // a unit standing in a settlement is behind its buildings: the mounted warden is walked a tile
    // out by the game's own move, as a player would bring it out to meet a wave
    const out = await rig(page, (R) => {
      const { s } = R
      const u = s.units.find(x => x.home === s.predecessors[R.J].gone.settlement)
      const to = R.land(u.tile).find(n => !s.units.some(x => x.tile === n) && n % s.world.width < u.tile % s.world.width) ?? R.land(u.tile)[0]
      R.actions.applyAction(s, { t: 'moveUnit', unit: u.id, path: [to] })
      return `${u.kind} walked to ${u.tile}`
    })
    note(`${view.name}: ${out}`)
    await mapAt(page, at.J)
    if (main('97-')) await shoot(page, tag, '97-wardens-on-the-map')
    await page.evaluate((id) => { const a = window.fairholm; a.select(id) }, at.wardenJ)
    if (main('97b-')) await shoot(page, tag, '97b-warden-card')
    if (view.every) {
      await page.evaluate((id) => { const a = window.fairholm; a.open({ kind: 'unit', id }) }, at.wardenJ)
      await shoot(page, tag, '97c-mounted-warden-sheet')
      // a warden on foot, walked a tile out of its settlement by the game's own move, and chosen
      const walked = await rig(page, (R) => {
        const { s } = R
        const u = s.units.find(x => x.home === s.predecessors[R.K].gone.settlement)
        if (!u) return 'NO WARDEN ON FOOT'
        const to = R.land(u.tile).find(n => !s.units.some(x => x.tile === n))
        u.moves = 1
        R.actions.applyAction(s, { t: 'moveUnit', unit: u.id, path: [to] })
        return `${u.kind} at ${u.tile}, ${to}`
      })
      note(`${view.name}: ${walked}`)
      await mapAt(page, at.K)
      await page.evaluate((id) => { const a = window.fairholm; a.select(id) }, at.wardenK)
      await shoot(page, tag, '97d-warden-on-foot-card')
      await page.evaluate((id) => { const a = window.fairholm; a.open({ kind: 'unit', id }) }, at.wardenK)
      await shoot(page, tag, '97e-warden-sheet')
      await mapAt(page, at.K, 70)
      await shoot(page, tag, '97f-warden-close')
      await mapAt(page, at.J, 70)
      await shoot(page, tag, '97g-mounted-warden-close')
    }
  }
  // 98: the declaration's sheet after: who stands with you
  if (view.every) {
    await sheet('98-declaration-after', { kind: 'declaration' }, true)
    await page.evaluate(() => { const b = document.querySelector('#sheet.open .body'); const r = b?.querySelector('.stands-row'); if (r) b.scrollTop = Math.max(0, r.offsetTop - 80) })
    await shoot(page, tag, '98b-declaration-who-stands')
  }
  // 99a: the kept settlement with no garrison: its mark on the map and its card say the gates would open
  await mapAt(page, at.cross)
  if (view.every) await shoot(page, tag, '99-gates-would-open-on-the-map')
  await queue('99a-card-gates-would-open', 'would open its gates')
  // a wave, set down by hand where the fleet's own would be, comes ashore beside it as the turn ends
  const opened = await rig(page, (R) => {
    const { s } = R
    const cross = s.settlements[R.cross]
    const shore = R.land(cross.tile)[0]
    const d = s.declaration
    d.waves.push({ id: d.nextWaveId++, units: [{ kind: 'regulars', quality: 'raw' }, { kind: 'regulars', quality: 'raw' }, { kind: 'horse', quality: 'raw' }], target: shore, at: shore, turnsToLand: 1, landed: false, excluded: [] })
    R.actions.applyAction(s, { t: 'endTurn' })
    return `${cross.name}: owner ${cross.owner}; ${s.dispatch.filter(x => /opened its gates/.test(x.text)).pop()?.text ?? 'NO GATES OPENED'}`
  })
  note(`${view.name}: ${opened}`)
  if (/NO GATES/.test(opened)) problems.push('the gates did not open')
  // 99b: the dispatch says so, with the assessor's face; 99c: the place on the map, theirs again
  await dispatch('99b-dispatch-gates-opened', ['opened its gates'])
  if (view.every) { await mapAt(page, at.cross); await shoot(page, tag, '99c-gates-opened-on-the-map') }
  // 99d: who you know, with the Company as it stands after all this
  if (view.every) {
    await openSheet(page, { kind: 'known' })
    await page.evaluate(() => { const b = document.querySelector('#sheet.open .body'); b.scrollTop = b.scrollHeight })
    await shoot(page, tag, '99d-known-company')
  }
  await ctx.close()
}

// ---- phase 6, the art ---------------------------------------------------------------------------
// PHASE=6art shoots the art's gate (build brief section 11) into shots/diplomacy/phase-6-art: the map
// at working and at overview zoom, in deep summer (the year's daylight) and at the turn of the leaf
// (its low amber sun, the nearest the game has to dusk: the light is the season's, there is no clock),
// showing a settlement just founded, a grown one, a late one with a palisade and a wharf, a rival's and
// two of the Crew's, then the settlement screen with its ring and street, and the build order's
// catalogue. One small game, founded by the competent policy and then set by hand, because a late
// town is two hundred turns of play away: the Landing is given the people and buildings of a late
// town, two more settlements are founded beside it, one grown and one new, a rival's first settlement
// is grown to the middle era, one Crew settlement is walled, and a colonist is stood beside each of
// the others' so they are in sight. PAN=1 measures a scripted pan instead of shooting: ninety frames
// across the three settlements at working zoom, each drawn and read back, and prints the times.

async function artGame(page) {
  return page.evaluate(async ({ seed }) => {
    const a = window.fairholm
    const actions = await import('/src/sim/actions.ts')
    const policy = await import('/src/sim/policy.ts')
    const units = await import('/src/sim/units.ts')
    const labour = await import('/src/sim/labour.ts')
    const worldgen = await import('/src/sim/worldgen.ts')
    const settlement = await import('/src/sim/settlement.ts')
    a.opening?.dismiss()
    const s = actions.createGame(seed, { size: 'small', shape: 'continent', difficulty: 'standard', firstGame: false }, 1)
    const home = () => s.settlements.find(x => x.owner === 0)
    const play = () => { policy.policyTurn(s, 'competent'); actions.applyAction(s, { t: 'endTurn' }) }
    for (let g = 0; g < 40 && !home(); g++) play()
    while (s.turn < 16) play()
    const w = s.world.width, hgt = s.world.height
    const H = home()
    const near = (tile) => worldgen.dist(w, tile, H.tile)
    const people = (st, n) => { while (st.colonists.length < n) st.colonists.push(labour.makeColonist(s, 'free')) }
    // the late town
    people(H, 14)
    Object.assign(H.buildings, { carpenter: 2, smelter: 3, toolworks: 2, linenWorks: 3, storage: 3, meeting: 1, press: 1, school: 1, works: 2, wharf: 2, stable: 1, consignment: 1, agentOffice: 1 })
    H.building = null; H.buildQueue = []
    H.conditions['built'] = H.conditions['built'] ?? s.turn
    actions.applyAction(s, { t: 'autoAssign', settlement: H.id })
    // and some of them at work in its buildings, so the street shows people at its doors
    ;['smelter', 'smelter', 'carpenter', 'linenWorks', 'toolworks', 'school'].forEach((line, i) => { if (H.colonists[i]) H.colonists[i].job = { kind: 'building', line } })
    // two more beside it, on ground that would take a founding
    const sites = s.world.tiles.map((t, i) => i).filter(i => near(i) >= 3 && near(i) <= 5).sort((p, q) => near(p) - near(q))
    const made = []
    for (const want of ['grown', 'new']) {
      const tile = sites.find(i => settlement.foundingProblem(s, i) === null && worldgen.neighbours8(w, hgt, i).filter(n => s.world.tiles[n].terrain !== 'water').length >= 6)
      if (tile === undefined) break
      const st = settlement.foundSettlement(s, tile, 0, [labour.makeColonist(s, 'free')])
      if (!s.settlements.includes(st)) s.settlements.push(st)
      if (want === 'grown') {
        people(st, 8)
        Object.assign(st.buildings, { storage: 1, stable: 1, smelter: 1, school: 1 })
        st.building = { id: { line: 'toolworks', tier: 1 }, frame: 12, tooling: 0 }
        st.conditions['built'] = s.turn
        actions.applyAction(s, { t: 'autoAssign', settlement: st.id })
      }
      made.push(st)
    }
    // a rival's first settlement, grown to the middle era, and the two Crew settlements nearest home:
    // the nearest that grows Bloom, and the nearest other, walled
    const rival = s.settlements.filter(x => x.owner !== 0).sort((p, q) => near(p.tile) - near(q.tile))[0]
    if (rival) { rival.abstractPop = 9; rival.buildings.works = Math.max(1, rival.buildings.works); rival.buildings.storage = 1 }
    const crewAll = s.predecessors.slice().sort((p, q) => near(p.tile) - near(q.tile))
    const bloom = crewAll.find(p => p.teaches === 'bloom') ?? crewAll[0]
    const walled = crewAll.find(p => p !== bloom)
    if (walled) walled.works = 1
    // someone to see each of them by, and the ground about every subject known
    const stand = (tile) => {
      // beside it, straight above or to a side where there is ground, so the whole place is in sight
      const spot = [tile - w, tile - 1, tile + 1, tile + w].find(i => s.world.tiles[i] && worldgen.isLand(s.world.tiles[i])) ?? tile
      const u = units.makeUnit(s, 0, 'colonist', spot, labour.makeColonist(s, 'free'))
      u.order = { kind: 'reserve' }
      s.units.push(u)
    }
    const subjects = [H.tile, ...made.map(x => x.tile), rival?.tile, bloom?.tile, walled?.tile].filter(t => t !== undefined)
    for (const t of [rival?.tile, bloom?.tile, walled?.tile]) if (t !== undefined) stand(t)
    for (const t of subjects) for (let i = 0; i < s.world.tiles.length; i++) if (worldgen.dist(w, i, t) <= 9) s.world.tiles[i].explored = true
    for (const p of [bloom, walled]) if (p) p.scouted = true
    actions.applyAction(s, { t: 'setPace', pace: s.settings.pace })
    // every first meeting answered, so the pictures are of the map
    for (let k = 0; k < 12 && s.diplomacy?.meeting; k++) actions.applyAction(s, { t: 'answerMeeting', choice: 0 })
    window.rig = { s, actions, home }
    window.rig.show = (turn) => {
      if (turn) s.turn = turn
      a.state = s
      a.undoStack = []; a.route = null; a.pick = null; a.sheetHistory = []; a.meetingShown = null
      a.scene.cam.view.selectedTile = null; a.scene.cam.view.activeUnit = null
      a.scene.rebuild(s, 'full')
      a.scene.cam.glideTarget = null; a.scene.cam.stop()
      a.sheet = { kind: 'queue' }; a.queueExpanded = false
      a.refresh()
    }
    window.rig.show()
    const mid = (list) => { const xs = list.map(t => t % w), zs = list.map(t => Math.floor(t / w)); return Math.round((Math.min(...zs) + Math.max(...zs)) / 2) * w + Math.round((Math.min(...xs) + Math.max(...xs)) / 2) }
    return {
      turn: s.turn, home: H.id, grown: made[0]?.id, fresh: made[1]?.id,
      tiles: { late: H.tile, grown: made[0]?.tile, new: made[1]?.tile, rival: rival?.tile, 'crew-bloom': bloom?.tile, 'crew-walled': walled?.tile, three: mid([H.tile, ...made.map(x => x.tile)]) },
    }
  }, { seed: SEED })
}

for (const view of PHASE === '6art' ? VIEWS.filter(v => v.name !== '844x390') : []) {
  const tag = view.every ? '' : `${view.name}-`
  const { ctx, page } = await open(view)
  const g = await artGame(page)
  note(`${view.name}: turn ${g.turn}, subjects ${JSON.stringify(g.tiles)}`)
  // the year is twelve turns, three to a season: turn 17 is deep summer and turn 20 the turn of the leaf
  const lights = [['day', 17], ['dusk', 20]]
  const settle = async () => {
    await page.waitForFunction(() => { const sc = window.fairholm.scene; return sc.sheets.every(u => u.value && u.value.image && u.value.image.width > 1) }, null, { timeout: 30000 }).catch(() => problems.push('a sheet did not arrive'))
    await page.waitForTimeout(700)
  }
  if (process.env.PAN) {
    await page.evaluate((turn) => window.rig.show(turn), 17)
    await settle()
    const times = await page.evaluate(async ({ from, to }) => {
      const a = window.fairholm, sc = a.scene, w = a.state.world.width
      const gl = sc.renderer.getContext()
      const x0 = from % w, z0 = Math.floor(from / w), x1 = to % w, z1 = Math.floor(to / w)
      a.closeSheet()
      const px = new Uint8Array(4)
      const run = () => {
        const out = []
        for (let k = 0; k < 90; k++) {
          const t = k / 89
          sc.cam.view.cx = x0 + 0.5 + (x1 - x0) * t; sc.cam.view.cz = z0 + 0.5 + (z1 - z0) * t; sc.cam.view.zoom = 44; sc.cam.apply()
          const t0 = performance.now()
          sc.draw(true)
          // reading a pixel back is what makes the frame finish before the clock is read
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
          out.push(performance.now() - t0)
        }
        return out
      }
      run()
      const all = [...run(), ...run(), ...run()].sort((p, q) => p - q)
      const at = (q) => all[Math.min(all.length - 1, Math.floor(all.length * q))]
      return { frames: all.length, mean: all.reduce((p, q) => p + q, 0) / all.length, median: at(0.5), p95: at(0.95), worst: all[all.length - 1] }
    }, { from: g.tiles.late, to: g.tiles.new ?? g.tiles.grown })
    note(`  pan at working zoom, ${view.name}, drawn at the moving pixel ratio: ${times.frames} frames, mean ${times.mean.toFixed(2)} ms, median ${times.median.toFixed(2)} ms, 95th ${times.p95.toFixed(2)} ms, worst ${times.worst.toFixed(2)} ms`)
    await ctx.close()
    continue
  }
  for (const [light, turn] of lights) {
    await page.evaluate((turn) => window.rig.show(turn), turn)
    await settle()
    for (const [name, tile] of Object.entries(g.tiles)) {
      if (tile === undefined || tile === null) continue
      for (const [zname, zoom] of [['working', 44], ['overview', 16], ['detail', 72]]) {
        // the overview is of the whole neighbourhood: one of it per light, from the three together
        if (zname === 'overview' && name !== 'three') continue
        if (zname === 'detail' && (light !== 'day' || !view.every)) continue
        if (zname === 'working' && name === 'three' && !view.every) continue
        const full = `map-${zname}-${light}-${name}`
        if (!wanted(tag + full)) continue
        await mapAt(page, tile, zoom)
        await page.evaluate(() => { const b = document.getElementById('queuebar'); if (b) b.style.visibility = 'hidden' })
        await shoot(page, tag, full)
        await page.evaluate(() => { const b = document.getElementById('queuebar'); if (b) b.style.visibility = '' })
      }
    }
  }
  // the settlement screen: the ring and the street, for each of the three, by day
  await page.evaluate((turn) => window.rig.show(turn), 17)
  await settle()
  const screen = async (name, id, scroll = 0) => {
    if (id === undefined || !wanted(tag + name)) return
    await page.evaluate(({ id }) => { const a = window.fairholm; a.closeSheet(); a.open({ kind: 'settlement', id }) }, { id })
    await page.waitForTimeout(900)
    await page.waitForFunction(() => [...document.querySelectorAll('#sheet img')].every(i => i.complete), null, { timeout: 15000 }).catch(() => {})
    if (scroll) await page.evaluate((scroll) => { const t = document.querySelector('.st-town'); if (t) t.scrollLeft = scroll === -1 ? t.scrollWidth : t.clientWidth * scroll }, scroll)
    await page.waitForTimeout(400)
    await shoot(page, tag, name)
  }
  await screen('screen-late', g.home)
  await screen('screen-late-street-2', g.home, 0.8)
  await screen('screen-late-street-3', g.home, 1.6)
  await screen('screen-late-street-4', g.home, 2.4)
  await screen('screen-grown', g.grown)
  await screen('screen-grown-street-2', g.grown, 0.8)
  await screen('screen-new', g.fresh)
  for (const [name, spec] of [['sheet-build-order', { kind: 'build', settlement: g.home }], ['sheet-build-order-grown', { kind: 'build', settlement: g.grown }], ['sheet-everything-here', { kind: 'settlementDetail', id: g.home }], ['sheet-who-works', { kind: 'assignBuilding', settlement: g.home, line: 'smelter' }], ['sheet-hulls', { kind: 'hulls', settlement: g.home }]]) {
    if (!wanted(tag + name) || spec.settlement === undefined && spec.id === undefined) continue
    await openSheet(page, spec)
    await page.waitForTimeout(600)
    await shoot(page, tag, name, view.every)
  }
  await ctx.close()
}


console.log(problems.length ? '\nPROBLEMS:\n' + problems.join('\n').slice(0, 4000) : '\nno page errors, nothing past the edge or cut off')
await browser.close()
await server.close()
