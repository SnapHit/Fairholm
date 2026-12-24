// The first turns as somebody new would play them, one picture a step (the shots of
// docs/builds/first-forty-turns.md section 5 are made with this, into shots/first-forty): hold the ring while there is
// one, found where the card says, then press whatever the orange button is. Pictures and a log of
// what each screen said go to the folder named.
//
//   node scripts/first-forty-film.mjs <folder> [seed] [width] [height] [steps]

import { mkdirSync, writeFileSync } from 'node:fs'
import { boot, fresh, reading } from './first-forty-rig.mjs'

const [out = '/home/claude/build/scratch/film', seed = 'new-3', width = '393', height = '742', steps = '40'] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const rig = await boot({ width: Number(width), height: Number(height), rootFont: process.env.ROOT_FONT ? Number(process.env.ROOT_FONT) : null })
const { page, finger, settle } = rig
await fresh(page, seed)
const log = []
let n = 0
const snap = async (what) => {
  const r = await reading(page)
  // a number in front, then what it shows, so the folder reads in order
  const name = `${String(++n).padStart(2, '0')}-${what.replace(/"[^"]*$/, m => m).replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 44)}.jpg`
  await rig.shot(`${out}/${name}`)
  log.push({ name, what, ...r })
  console.log(name, what, '| T' + r.turn, '| goal:', r.goal, '| bar:', r.bar, r.sheet ? '| sheet ' + r.sheet : '', r.over ? '| OVER ' + r.over.slice(0, 80) : '')
}
await page.waitForTimeout(2500)
await snap('the opening lines')
await page.touchscreen.tap(Number(width) / 2, Number(height) * 0.4)
await page.waitForTimeout(1800); await settle()
await snap('after the first tap')
const upTo = Number(process.env.UP_TO ?? 16)
for (let k = 0; k < Number(steps); k++) {
  const r = await reading(page)
  if (r.turn >= upTo) break
  // whatever is put up to choose from, somebody new takes the first of
  const answer = page.locator('#overlay.show .btn, #overlay.show button, #sheet.open .answer').first()
  if ((r.over || r.sheet === 'step' || r.sheet === 'meeting' || r.sheet === 'find') && await answer.count()) {
    const said = (await answer.textContent())?.trim().slice(0, 40)
    await answer.tap(); await page.waitForTimeout(1200); await settle(400)
    await snap(`chose "${said}"`)
    continue
  }
  const b = page.locator('#queuebar .btn.primary').last()
  if (!(await b.count())) { await page.evaluate(() => window.fairholm.closeSheet()); await page.waitForTimeout(500); await snap('closed a sheet'); continue }
  const label = (await b.textContent())?.trim()
  if (label === 'Show me' || label === 'Show me where') {
    await b.tap(); await page.waitForTimeout(1500); await settle(500)
    await snap(`pressed "${label}"`)
    const c = await page.evaluate(() => { const e = document.querySelector('#coach.show .pulse')?.getBoundingClientRect(); return e && e.width ? [e.x + e.width / 2, e.y + e.height / 2] : null })
    if (c) { await finger.holdAndRelease(c[0], c[1]); await page.waitForTimeout(1800); await settle(700); await snap('held the ring and let go') }
    continue
  }
  await b.tap(); await page.waitForTimeout(label === 'Found here' ? 6500 : 1400); await settle(500)
  await snap(`pressed "${label}"`)
}
writeFileSync(`${out}/log.json`, JSON.stringify(log, null, 1))
console.log('errors', rig.errs)
await rig.close()
