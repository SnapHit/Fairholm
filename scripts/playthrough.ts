// A seeded small map played to the end by the competent policy, its dispatch saved as a report:
// what a whole game reads like, turn by turn, with the milestones at the top. The verification of
// the reachability run (DECISIONS.md 158); rerun after any tuning and read the difference.
//
// With STANCE=taker or STANCE=trader the competent policy takes one of the two roads with the Crew
// (build brief "diplomacy and conquest", sections 9 and 10), and the report gains what diplomacy
// came to: who was met, what became of each settlement of the Crew, what was agreed, and what the
// declaration paid out. Those two games are reports/playthrough-small-taker.txt and -trader.txt.
//
// Run with:  npx vite-node scripts/playthrough.ts
//            SEED=fairholm-playthrough OUT=reports/playthrough-small.txt npx vite-node scripts/playthrough.ts
//            STANCE=taker SEED=roads1-small OUT=reports/playthrough-small-taker.txt npx vite-node scripts/playthrough.ts
//            STANCE=trader SEED=roads1-small OUT=reports/playthrough-small-trader.txt npx vite-node scripts/playthrough.ts

import { writeFileSync } from 'node:fs'
import { createGame, applyAction } from '../src/sim/actions'
import { C } from '../src/sim/constants'
import { policyTurn, freshMilestones, noteMilestones, colonyWorth, type Stance } from '../src/sim/policy'
import { nationalResolve } from '../src/sim/grievance'
import { diplomacyOf, recordOf, agreementsWith, AGREED } from '../src/sim/ledger'
import { partyInfo, standing, standingWord, allParties } from '../src/sim/diplomacy'

const SEED = process.env.SEED ?? 'fairholm-playthrough'
const STANCE = (process.env.STANCE as Stance | undefined) ?? null
const OUT = process.env.OUT ?? (STANCE ? `reports/playthrough-small-${STANCE}.txt` : 'reports/playthrough-small.txt')
const s = createGame(SEED, { size: 'small', difficulty: 'standard' }, 7)
const m = freshMilestones()
const startPop = s.units.find(u => u.owner === 0 && u.kind === 'lander')?.aboard.length ?? 0
const turns = C.session.sizes.small.turns
const lines: string[] = []
/** The lines that are diplomacy's: meetings, deals, raids and joinings, wars, demands and the
 *  declaration, without the market, the builds and the spoilage between them. */
const road: string[] = []
const ROAD = /^You met |^You sent .* a gift|^You took .* offer|agreed: |has run its length|ultimatum|war on you|at war with|declared war|truce|siege|has fallen|^You kept |^You let the people|took its cut|raided |bounty|tribute|has joined you|asks to join|^You told .* not yet|posted a warden|sent a guide|will buy |demand|assessor|for the people who joined|charter is torn up|kept the pledge|put their ships|sent the wardens|opened its gates|recall fleet is spent|The Landing fell|wave of |landed .* units|sacked|An agent is stationed|: "|are tense toward|at peace with you again|stepped back from war|is yours\.|walked out|rode against|have armed the wardens|struck .* from your charter|silence as acceptance|warden .* (beaten|lost their horse)|have closed their gates|defence pact|good faith is the worse/
const dispatchSeen = new Set<object>()
/** Where each run of spoilage's line stands among the lines, by its settlement and the turn it began. */
const runs = new Map<string, number>()
const snapshots: string[] = []
/** Whose face a line of the dispatch is shown with in the game, named here in its place. */
const face = (party: string | undefined): string => {
  if (!party) return ''
  const info = partyInfo(s, party)
  return info ? `[${info.speaker}] ` : ''
}
const worth: string[] = []
const marks = [0.2, 0.5, 0.8, 1].map(f => Math.round(turns * f))
const firsts: Record<string, number> = {}
const first = (key: string, when: boolean) => { if (when && firsts[key] === undefined) firsts[key] = s.turn }
while (s.turn < turns) {
  policyTurn(s, 'competent', STANCE ? { stance: STANCE } : {})
  applyAction(s, { t: 'endTurn' })
  noteMilestones(s, m, startPop)
  // the dispatch is capped, so the lines are copied out as they appear
  for (const d of s.dispatch) if (!dispatchSeen.has(d)) {
    dispatchSeen.add(d)
    // a run of spoilage is one line that grows (DECISIONS.md 297): the line it replaces in the game's
    // own dispatch is replaced here too, so the report reads as the dispatch does
    if (d.run) { const key = `${d.settlement}:${d.run.since}`; const was = runs.get(key); if (was !== undefined) lines[was] = ''; runs.set(key, lines.length) }
    lines.push(`${String(d.turn).padStart(3)}  ${d.kind.padEnd(11)} ${face(d.party)}${d.text}${d.why ? `  (${d.why})` : ''}`)
    if (STANCE && (d.party !== undefined || ROAD.test(d.text)) && !/^Payment landed/.test(d.text)) road.push(`${String(d.turn).padStart(3)}  ${face(d.party)}${d.text}`)
  }
  if (marks.includes(s.turn)) worth.push(`turn ${s.turn}: ${colonyWorth(s)}`)
  first('agreement', diplomacyOf(s).agreements.length > 0)
  first('raid', s.predecessors.some(p => (p.raids ?? 0) > 0))
  first('joined', s.predecessors.some(p => p.gone?.how === 'joined'))
  first('taken', s.predecessors.some(p => p.gone?.how === 'taken'))
  first('war', Object.keys(diplomacyOf(s).wars).length > 0)
  if (s.turn % 25 === 0) {
    const mine = s.settlements.filter(x => x.owner === 0)
    snapshots.push(`turn ${s.turn}: ${mine.length} settlements, ${mine.reduce((a, st) => a + st.colonists.length, 0)} people, ${Math.round(s.charters[0].gold)} gold, resolve ${Math.round(nationalResolve(s) * 100)}%, fleet ${s.company.fleetStrength}, charge ${Math.round(s.company.charge * 100)}%, rivals ${s.charters.slice(1).map(c => c.relation).join('/')}, ${s.settlements.filter(x => x.owner > 0).length} rival settlements` + (s.declaration?.declared ? `, war: ${s.declaration.waves.length} waves, ${s.company.fleetPool?.length ?? 0} still to come` : ''))
  }
  if (s.declaration && (s.declaration.won || s.declaration.lost) && s.turn > (m.warOver ?? 0) + 3) break
}
worth.push(`the end, turn ${s.turn}: ${colonyWorth(s)}`)
const after = (t: number | null) => t === null || m.founded === null ? 'never' : `turn ${t} (${t - m.founded} after founding)`
const share = (t: number | null) => t === null ? 'never' : `turn ${t} (${Math.round(100 * t / turns)}% of the game)`
const when = (key: string) => firsts[key] === undefined ? 'never' : share(firsts[key])
/** What diplomacy came to, for a game played with a stance toward the Crew. */
function diplomacy(): string[] {
  const d = diplomacyOf(s)
  const met = allParties(s).filter(id => recordOf(s, id).met !== null)
  const who = met.map(id => {
    const info = partyInfo(s, id)!
    const r = recordOf(s, id)
    const p = info.kind === 'crew' ? s.predecessors[Number(id.split(':')[1])] : null
    const was = p?.gone ? (p.gone.how === 'joined' ? `joined you on turn ${p.gone.turn}` : `taken on turn ${p.gone.turn}`)
      : p ? `${standingWord(s, id)}${p.raids ? `, raided ${p.raids === 1 ? 'once' : `${p.raids} times`}` : ''}${p.agent ? ', your agent lives there' : ''}`
      : info.kind === 'charter' ? `${s.charters[Number(id.split(':')[1])].relation}, standing ${standing(s, id)}` : `standing ${standing(s, id)}`
    const terms = [...new Set(agreementsWith(s, id).map(a => a.term === 'purchase' ? `a standing purchase of ${a.good}` : a.term === 'floor' ? `the price of ${a.good} kept up` : AGREED[a.term]))]
    return `  ${(info.kind === 'crew' ? `${info.name} (${info.speaker}, the Crew)` : info.kind === 'charter' ? `${info.name} (${info.speaker})` : 'The Company (its assessor)').padEnd(38)} met turn ${String(r.met).padStart(3)}  ${was}${terms.length ? `; in force at the end: ${terms.join(', ')}` : ''}`
  })
  const dec = s.declaration
  const pledged = dec?.pledged?.map(p => `${s.charters[p.charter].name}, ${p.units} units stopped`).join('; ')
  const wardens = s.settlements.filter(x => x.crewOf?.fielded !== undefined).map(x => `${x.name} (${x.crewOf!.wardens ?? 1})`).join(', ')
  return [
    '',
    `Diplomacy (the ${STANCE}'s road with the Crew)`,
    ...who,
    `  good faith ${d.goodFaith}: ${d.kept} agreements kept to their end, ${d.broken} broken`,
    `  first agreement         ${when('agreement')}`,
    `  first raid on the Crew  ${when('raid')}`,
    `  a Crew settlement taken ${when('taken')}`,
    `  a Crew settlement joined ${when('joined')}`,
    `  first war with a charter ${when('war')}`,
    `  the Company's charge    ${Math.round(s.company.charge * 1000) / 10} per cent at the end, ${s.company.demandsAccepted} demands accepted, ${s.company.embargoed.length ? `struck from the charter: ${s.company.embargoed.join(', ')}` : 'nothing struck from the charter'}`,
    `  at the declaration      ${dec?.declared ? `pledged ships: ${pledged || 'none'}; wardens fielded: ${wardens || 'none'}${dec.intervened !== null && !dec.pledged?.length ? `; ${s.charters[dec.intervened].name} came unpledged` : ''}` : 'never declared'}`,
    `  worth (gold, stores at the Company's price, 150 a person): ${worth.join(', ')}`,
  ]
}
const head = [
  `Fairholm, a small map, standard terms, seed ${SEED}, played by ${STANCE ? `the ${STANCE}: the competent policy, which ${STANCE === 'taker' ? 'takes what the Crew hold' : 'trades with the Crew and courts them'}` : 'the competent policy'} (src/sim/policy.ts).`,
  `${s.turn} turns of ${turns}. ${s.declaration?.won ? 'The charter is torn up and the fleet is spent: won.' : s.declaration?.lost ? 'The Landing fell: lost.' : 'The game ran its course without a war.'}`,
  '',
  'Milestones',
  `  founded                 turn ${m.founded}`,
  `  first consignment       ${after(m.firstConsignment)}`,
  `  first new colonist      ${after(m.firstColonist)}`,
  `  first visible price fall ${after(m.firstPriceFall)}`,
  `  second settlement       ${after(m.secondSettlement)}`,
  `  tier two building       ${share(m.tierTwo)}`,
  `  tier three building     ${share(m.tierThree)}`,
  `  twenty-five people      ${share(m.popTwentyFive)}`,
  `  first Company demand    ${share(m.firstDemand)}`,
  `  a rival left peace      ${share(m.rivalLeftPeace)}`,
  `  declaration available   ${share(m.declarationOpen)}`,
  `  declared                ${share(m.declared)}`,
  `  war over                ${share(m.warOver)}${m.won === null ? '' : m.won ? ', won' : ', lost'}`,
  `  waves ${m.waves}, fleet ${m.fleet}, people ${m.pop}, settlements ${m.settlements}, rival settlements ${m.rivalSettlements}, signatories ${m.signatories}`,
  ...(STANCE ? diplomacy() : []),
  '',
  'Every twenty-five turns',
  ...snapshots.map(x => '  ' + x),
  ...(STANCE ? ['', 'The road, in the dispatch\'s own words: who was met, what was agreed, what was taken or who joined, every demand and the declaration.', "A name in brackets is whose face the line is shown with in the game. Each line's reason is in the whole dispatch below.", ...road.map(x => '  ' + x)] : []),
  '',
  STANCE ? 'The whole dispatch' : 'The dispatch',
]
writeFileSync(OUT, [...head, ...lines.filter(l => l !== '')].join('\n') + '\n')
console.log(head.slice(0, 44).join('\n'))
console.log(`${lines.filter(l => l !== '').length} dispatch lines written to ${OUT}`)
