/**
 * Regression tests for the import-events merge. Pure functions only — no
 * network, no Firestore, no dependencies:
 *
 *   node scripts/import-events.test.mjs
 */
import { mergeEvents, formatReport } from './import-events.mjs'

let fails = 0
const check = (name, cond, extra) => {
  if (!cond) { fails++; console.log(`FAIL ${name}`, extra ?? '') } else console.log(`ok   ${name}`)
}

const CATS = [
  { id: 'other', name: 'Other' },
  { id: 'health', name: 'Health' },
  { id: 'cat-bday', name: 'Birthday' },
  { id: 'cat-hol', name: 'Holiday' },
]
const MEMBERS = [
  { id: 'm-kitty', name: 'Kitty' },
  { id: 'm-papa', name: 'Papa Hui' },
]
const opts = { categories: CATS, members: MEMBERS }

// --- 1. a plain all-day event -----------------------------------------------
let r = mergeEvents([], [{ date: '2026-12-04', title: "Papa Hui's B-day", category: 'Birthday', members: ['Papa Hui'] }], opts)
let e = r.events[0]
check('event added', r.events.length === 1 && r.report.added.length === 1)
check('all-day when no time given', e.allDay === true)
check('times still filled in for the editor', e.startTime === '09:00' && e.endTime === '10:00')
check('dates set', e.startDate === '2026-12-04' && e.endDate === '2026-12-04')
check('category resolved by name', e.category === 'cat-bday')
check('member resolved by name', e.members.join() === 'm-papa')
check('has a uuid', e.id.length === 36)

// --- 2. a timed event gets an hour ------------------------------------------
e = mergeEvents([], [{ date: '2026-11-30', title: 'Living Trust', time: '14:30' }], opts).events[0]
check('timed event is not all-day', e.allDay === false && e.startTime === '14:30')
check('one hour long by default', e.endTime === '15:30')
check('late event clamped to the same day',
  mergeEvents([], [{ date: '2026-12-01', title: 'Late', time: '23:30' }], opts).events[0].endTime === '23:59')

// --- 3. same title, different dates are different events ---------------------
const existing = [
  { id: 'x1', title: 'Christmas', startDate: '2026-12-25', endDate: '2026-12-25', allDay: true, category: 'cat-hol', members: [] },
]
r = mergeEvents(existing, [
  { date: '2026-12-25', title: 'christmas!', category: 'Holiday' },
  { date: '2025-12-25', title: 'Christmas', category: 'Holiday' },
], opts)
check('same title same date is skipped', r.report.skipped.length === 1)
check('same title another year is added', r.report.added.length === 1 && r.events.length === 2)
check('loose title match on the skip', r.report.skipped[0].title === 'christmas!')

// --- 4. re-importing the same list is a no-op --------------------------------
const list = [
  { date: '2026-12-05', title: 'Tree Lighting / SPCA Volunteer Night' },
  { date: '2026-12-11', title: 'APC Christmas Lunch' },
]
const first = mergeEvents([], list, opts)
const second = mergeEvents(first.events, list, opts)
check('re-import adds nothing', second.events.length === 2 && second.report.added.length === 0)
check('ids preserved on re-import', second.events[0].id === first.events[0].id)

// --- 5. legacy { date } events on the calendar still match -------------------
r = mergeEvents([{ id: 'old', title: 'Date Night', date: '2026-11-29' }], [{ date: '2026-11-29', title: 'Date Night' }], opts)
check('legacy shape matched, not duplicated', r.events.length === 1 && r.report.skipped.length === 1)

// --- 6. unknown names are reported, never invented ---------------------------
r = mergeEvents([], [{ date: '2026-12-03', title: 'Dinner', category: 'Nope', members: ['Ghost', 'Kitty'] }], opts)
check('unknown category falls back to Other', r.events[0].category === 'other' &&
  r.report.unknownCategories.join() === 'Nope')
check('unknown member dropped, known one kept', r.events[0].members.join() === 'm-kitty' &&
  r.report.unknownMembers.join() === 'Ghost')

// --- 7. rubbish in, nothing out; input untouched -----------------------------
const before = JSON.stringify(existing)
r = mergeEvents(existing, [
  { date: '2026-12-09' }, { title: 'No date' }, { date: 'soon', title: 'Bad date' }, null,
], opts)
check('entries without a title or a real date are dropped', r.events.length === 1 && r.report.added.length === 0)
check('input array not mutated', JSON.stringify(existing) === before)

console.log('\n--- sample report ---')
console.log(formatReport(first.report, { dryRun: true }))
console.log(fails ? `\n${fails} FAILURES` : '\nall passed')
process.exit(fails ? 1 : 0)
