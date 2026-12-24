// The bar at the foot of the screen where it is tightest (docs/builds/first-forty-turns.md section 5):
// a goal of two lines, a long settlement name, a chosen unit's card up with a step waiting, at 320 by
// 640, 393 by 742 and sideways, and with a root font of 20 pixels. Says whether anything in the bar
// is cut off or runs off the screen, and writes a picture of each.
//
//   node scripts/first-forty-layout.mjs <folder>

import { mkdirSync } from 'node:fs'
import { boot, fresh } from './first-forty-rig.mjs'

const out = process.argv[2] ?? '/home/claude/build/scratch/layout'
mkdirSync(out, { recursive: true })
const SIZES = [[320, 640, null], [393, 742, null], [844, 390, null], [393, 742, 20], [320, 640, 20]]
let bad = 0
for (const [width, height, rootFont] of SIZES) {
  const rig = await boot({ width, height, rootFont })
  const { page } = rig
  await fresh(page, 'new-3')
  await page.evaluate(async () => { const a = window.fairholm; await a.autoplayOpening(); a.closeSheet(); a.deselect() })
  await page.waitForTimeout(6500)
  const name = `${width}x${height}${rootFont ? '-root' + rootFont : ''}`
  /** Whether anything in the bar is clipped, overlaps the next thing, or hangs off the screen. */
  const measure = (what) => page.evaluate((what) => {
    const bar = document.getElementById('queuebar')
    const problems = []
    const W = document.getElementById('app').clientWidth, H = document.getElementById('app').clientHeight
    const br = bar.getBoundingClientRect()
    if (br.right > W + 1 || br.bottom > H + 1) problems.push('the bar runs off the screen')
    const btns = [...bar.querySelectorAll('.btn')]
    for (const b of btns) {
      const r = b.getBoundingClientRect()
      if (r.right > br.right + 1 || r.left < br.left - 1) problems.push(`"${b.textContent}" runs out of the bar`)
      if (b.scrollWidth > b.clientWidth + 1) problems.push(`"${b.textContent}" is cut off`)
      if (r.height < 40) problems.push(`"${b.textContent}" is only ${Math.round(r.height)} high`)
    }
    for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) {
      const a = btns[i].getBoundingClientRect(), b = btns[j].getBoundingClientRect()
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) problems.push(`"${btns[i].textContent}" lies over "${btns[j].textContent}"`)
    }
    const goal = document.querySelector('#hud .intent')
    if (goal && goal.scrollHeight > goal.clientHeight + 2) problems.push('the goal is cut off')
    return { what, bar: Math.round(br.height), orange: bar.querySelector('.btn.primary')?.textContent, end: !!bar.querySelector('.btn.end'), goal: goal?.textContent, problems }
  }, what)
  const shot = async (what) => {
    await page.waitForTimeout(500)
    const m = await measure(what)
    if (m.problems.length || !m.end) bad++
    console.log(name, JSON.stringify(m))
    await rig.shot(`${out}/${name}-${what}.jpg`)
  }
  // the longest name a settlement may have, and the goal that names it
  await page.evaluate(() => { const a = window.fairholm; a.dispatch({ t: 'renameSettlement', settlement: a.state.settlements.find(x => x.owner === 0).id, name: 'Saint Bartholomews Reach' }) })
  await shot('1-first-building')
  // the choices, then the boat's step with the boat itself chosen: its card, and the step under it
  await page.evaluate(() => { const a = window.fairholm; a.takeStep() })
  await shot('2-choices')
  await page.evaluate(() => { const a = window.fairholm; const c = a.next.card.choices[0]; a.dispatch(c.action, c.label); a.closeSheet(); a.select(a.state.units.find(u => u.owner === 0 && u.kind === 'lighter').id) })
  await shot('3-boat-chosen')
  // a goal of two lines with how far along it is, and a quiet bar
  await page.evaluate(() => { const a = window.fairholm; a.deselect(); a.takeStep(); const st = a.state.settlements.find(x => x.owner === 0); st.colonists.forEach(c => { if (c.job.kind === 'tile' && c.job.good === 'food') c.job = { kind: 'idle' } }); a.refresh() })
  await shot('4-two-line-goal')
  // somebody sent out, with the marked ground: the card, its actions and the step
  await page.evaluate(() => { const a = window.fairholm; const st = a.state.settlements.find(x => x.owner === 0); st.conditions.built = a.state.turn; st.buildQueue = []; st.building = null; a.state.goals.fed = 1; a.state.goals.coast = 1; a.refresh(); a.dispatch({ t: 'autoAssign', settlement: st.id }); for (let k = 0; k < 4 && a.next.button && a.next.button.label !== 'Send someone out'; k++) a.takeStep(); if (a.next.button?.label === 'Send someone out') a.takeStep() })
  await page.waitForTimeout(1500)
  await shot('5-sent-out')
  if (rig.errs.length) { console.log('errors', rig.errs); bad++ }
  await rig.close()
}
console.log(bad ? `${bad} screens with something wrong` : 'every screen fits')
