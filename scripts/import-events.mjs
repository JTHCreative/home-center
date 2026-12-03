#!/usr/bin/env node
/**
 * import-events — merge events (typically read off the whiteboard's "Upcoming
 * Events" list by Claude) into the Calendar page's shared state.
 *
 * Writes the `calendar-events` document in Firestore, the same doc the app's
 * useLocalState hook reads (src/lib/storage.js), in the timeframe shape the
 * Calendar page uses (src/pages/Calendar.jsx).
 *
 *   node scripts/import-events.mjs events.json [--dry-run]
 *
 * Like import-goals, the merge is additive and idempotent: an event already on
 * the calendar on that date is left alone, so re-importing a corrected photo
 * only adds what's new.
 *
 * Input JSON — a list of events, optionally wrapped in `{ "events": [...] }`:
 *
 *   [
 *     { "date": "2026-11-30", "title": "Living Trust", "time": "14:30",
 *       "category": "Financial" },
 *     { "date": "2026-12-04", "title": "Papa Hui's B-day",
 *       "category": "Birthday", "members": ["Papa Hui"] }
 *   ]
 *
 * An event with no `time` is all-day. `category` and `members` are matched by
 * name against the categories and household members already stored, so neither
 * is ever invented — an unknown name is reported and the event falls back to
 * "Other" / no members.
 */
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Add minutes to a HH:MM string, clamped to the same day (mirrors Calendar.jsx). */
const addMinutes = (t, delta) => {
  const [h, m] = String(t || '').split(':').map(Number)
  const mins = Math.min(23 * 60 + 59, (h || 0) * 60 + (m || 0) + delta)
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
}

/**
 * mergeEvents — fold incoming events into `events`.
 *
 * An event is matched by title on the same date: the calendar holds plenty of
 * same-named events across the year (several "Christmas"), so the date is part
 * of the identity. A match is left untouched — its time, category, members and
 * notes may well have been refined in the app since. Everything else is added.
 *
 * `categories` and `members` are the app's stored lists; names are resolved
 * against them and anything unrecognized is reported rather than created.
 *
 * Returns the new events array plus a report. Never mutates.
 */
export function mergeEvents(events, incoming, { categories = [], members = [] } = {}) {
  const report = { added: [], skipped: [], unknownCategories: [], unknownMembers: [] }
  const next = [...events]

  const catId = (name) => {
    if (!name) return 'other'
    const hit = categories.find((c) => norm(c.name) === norm(name) || c.id === name)
    if (hit) return hit.id
    if (!report.unknownCategories.includes(name)) report.unknownCategories.push(name)
    return 'other'
  }
  const memberIds = (names) =>
    (names || [])
      .map((n) => {
        const hit = members.find((m) => norm(m.name) === norm(n))
        if (hit) return hit.id
        if (!report.unknownMembers.includes(n)) report.unknownMembers.push(n)
        return null
      })
      .filter(Boolean)

  for (const raw of incoming) {
    const title = String(raw?.title || '').trim()
    const startDate = String(raw?.date || raw?.startDate || '').trim()
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) continue

    const clash = next.find(
      (e) => (e.startDate || e.date) === startDate && norm(e.title) === norm(title),
    )
    if (clash) {
      report.skipped.push({ title, date: startDate })
      continue
    }

    const time = raw.time ? String(raw.time).trim() : null
    const endDate = String(raw.endDate || startDate).trim()
    const event = {
      id: randomUUID(),
      title,
      allDay: !time,
      startDate,
      // The app ignores these while allDay is set, but the editor reads them
      // the moment someone unticks "All day", so keep them sensible.
      startTime: time || '09:00',
      endDate,
      endTime: time ? addMinutes(time, 60) : '10:00',
      category: catId(raw.category),
      members: memberIds(raw.members),
      notes: String(raw.notes || '').trim(),
    }
    next.push(event)
    report.added.push({ title, date: startDate, allDay: event.allDay, time })
  }
  return { events: next, report }
}

/** Human-readable summary of a merge, for the terminal. */
export function formatReport(report, { dryRun } = {}) {
  const out = [`${dryRun ? 'Would add' : 'Added'} to the calendar:`]
  for (const e of report.added) {
    out.push(`    + ${e.date}  ${e.allDay ? '(all-day)' : e.time}  ${e.title}`)
  }
  for (const e of report.skipped) out.push(`    = ${e.date}  ${e.title} (already there)`)
  if (!report.added.length && !report.skipped.length) out.push('    (nothing)')
  for (const c of report.unknownCategories) {
    out.push(`\n  !! no category named "${c}" — those events fell back to Other`)
  }
  for (const m of report.unknownMembers) {
    out.push(`\n  !! no household member named "${m}" — left off the event`)
  }
  out.push(`\n${report.added.length} added, ${report.skipped.length} already there.`)
  return out.join('\n')
}

// --- CLI ---------------------------------------------------------------------
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const file = args.find((a) => !a.startsWith('--'))

  if (!file) {
    console.error('usage: node scripts/import-events.mjs <events.json> [--dry-run]')
    process.exit(1)
  }

  const payload = JSON.parse(readFileSync(file, 'utf8'))
  const incoming = Array.isArray(payload) ? payload : payload.events || []

  const { doc, getDoc, setDoc, terminate } = await import('firebase/firestore')
  const { db } = await import('../src/lib/firebase.js')
  const read = async (key) => {
    const snap = await getDoc(doc(db, 'appState', key))
    return snap.exists() && snap.data().json ? JSON.parse(snap.data().json) : null
  }

  const events = (await read('calendar-events')) || []
  const categories = (await read('calendar-categories')) || []
  const members = (await read('meals-members')) || []

  const merged = mergeEvents(events, incoming, { categories, members })
  console.log(formatReport(merged.report, { dryRun }))

  if (!dryRun) {
    await setDoc(doc(db, 'appState', 'calendar-events'), { json: JSON.stringify(merged.events) })
  } else {
    console.log('\n(dry run — nothing written)')
  }

  await terminate(db)
}
