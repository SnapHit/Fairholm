// The ship overhead, its sleepers and people's faces, pictured on a phone at the sizes the build
// brief asks for (docs/builds/first-forty-turns.md section 6): the top strip with the ship's mark,
// who to wake, the arrival, the hold, the market, the people of a settlement, somebody's own sheet
// and the dispatch. Says whether the top strip or a choice runs off the screen.
//
//   node scripts/ship-shots.mjs <folder> [seed]

import { mkdirSync } from 'node:fs'
import { boot, fresh } from './first-forty-rig.mjs'

const [out = '/home/claude/build/scratch/ship/shots', seed = 'new-1'] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const SIZES = (process.env.SIZES ?? '320x640,360x740,393x742,430x932,844x390').split(',').map(x => x.split('x').map(Number))
let bad = 0
for (const [width, height] of SIZES) {
  const rig = await boot({ width, height, port: 5312 })
  const { page } = rig
  await fresh(page, seed)
  await page.evaluate(async () => { const a = window.fairholm; await a.autoplayOpening(); a.closeSheet(); a.deselect() })
  await page.waitForTimeout(6500)
  const name = `${width}x${height}`
  const check = (what) => page.evaluate((what) => {
    const W = document.getElementById('app').clientWidth
    const problems = []
    for (const q of ['#hud .status > *', '#hud .status .clock > *', '#sheet.open .answer', '#toast.show', '#queuebar .btn']) for (const el of document.querySelectorAll(q)) {
      const r = el.getBoundingClientRect()
      if (r.width && (r.right > W + 1 || r.left < -1)) problems.push(`${q} runs off the screen`)
      if (q.includes('answer') && el.scrollWidth > el.clientWidth + 1) problems.push('a choice is cut off')
    }
    const ship = document.querySelector('#hud .fig.ship')?.getBoundingClientRect()
    const purse = document.querySelector('#hud .purse')?.getBoundingClientRect()
    const turn = document.querySelector('#hud .clock .fig')?.getBoundingClientRect()
    if (ship && purse && ship.right > purse.left && ship.top < purse.bottom && purse.top < ship.bottom) problems.push('the ship lies over the purse')
    const goal = document.querySelector('#hud .intent')
    if (goal && goal.scrollHeight > goal.clientHeight + 2) problems.push('the goal is cut off')
    return { what, ship: ship ? Math.round(ship.width) : null, sameLine: ship && turn ? Math.abs(ship.top - turn.top) < 6 : null, goal: goal?.textContent, problems }
  }, what)
  const shot = async (what) => {
    await page.waitForTimeout(700)
    const m = await check(what)
    if (m.problems.length) bad++
    console.log(name, JSON.stringify(m))
    await rig.shot(`${out}/${name}-${what}.jpg`)
  }
  const act = (f) => page.evaluate(f)
  const answers = async () => { for (let k = 0; k < 4; k++) await act(() => { const a = window.fairholm; if (a.meetingOpen() !== null) a.answerMeeting(0) }) }
  const steps = async (stopAt) => { for (let k = 0; k < 8; k++) { await answers(); const done = await page.evaluate((stopAt) => { const a = window.fairholm; const b = a.next.button; if (!b || (stopAt && b.label.startsWith(stopAt))) return true; if (b.does.kind === 'choose' || b.does.kind === 'card') { const c = a.next.card.choices[0]; if (!c) return true; a.dispatch(c.action, c.label) } else if (b.does.kind === 'show') return true; else a.takeStep(); a.closeSheet(); return false }, stopAt); if (done) break } }
  // the founding turn: the building and the boat
  await steps('Choose who')
  await act(() => { window.fairholm.closeSheet(); window.fairholm.deselect() })
  await shot('1-top-strip')
  await act(() => window.fairholm.endTurn()); await page.waitForTimeout(900)
  await steps('Choose who')
  await act(() => { const a = window.fairholm; a.closeSheet(); a.deselect(); a.takeStep() })
  await shot('2-who-to-wake')
  await act(() => { const a = window.fairholm; const c = a.next.card.choices[0]; a.dispatch(c.action, c.label); a.closeSheet() })
  await act(() => window.fairholm.endTurn())
  await shot('3-arrival')
  await page.waitForTimeout(2500)
  await steps('Send')
  await shot('4-first-cargo')
  await act(() => { const a = window.fairholm; a.open({ kind: 'market', settlement: a.state.settlements.find(x => x.owner === 0).id }) })
  await shot('5-market')
  await act(() => { const a = window.fairholm; a.open({ kind: 'consign', settlement: a.state.settlements.find(x => x.owner === 0).id, good: 'food' }) })
  await shot('6-send-food')
  await act(() => { const a = window.fairholm; a.closeSheet(); a.takeStep(); a.closeSheet(); a.endTurn() })
  await shot('7-what-it-is-for')
  await act(() => { const a = window.fairholm; a.open({ kind: 'settlementDetail', id: a.state.settlements.find(x => x.owner === 0).id }) })
  await shot('8-people')
  await act(() => { const a = window.fairholm; const st = a.state.settlements.find(x => x.owner === 0); a.open({ kind: 'workers', settlement: st.id, colonist: st.colonists.length - 1 }) })
  await shot('9-somebody')
  await act(() => { const a = window.fairholm; a.open({ kind: 'dispatch' }) })
  await shot('10-dispatch')
  await act(() => { const a = window.fairholm; a.open({ kind: 'glossary', key: 'ship' }) })
  await shot('11-what-the-ship-is')
  // the last turns of the ship: the warning in the goal line and its card
  await act(() => { const a = window.fairholm; a.closeSheet(); a.state.ship.until = a.state.turn + 2; a.refresh() })
  await shot('12-leaving')
  if (rig.errs.length) { console.log('errors', rig.errs); bad++ }
  await rig.close()
}
console.log(bad ? `${bad} problems` : 'nothing runs off the screen')
process.exit(bad ? 1 : 0)
