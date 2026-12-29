#!/usr/bin/env node
/**
 * import-goals — merge a list of goals (typically read off a photo of the
 * whiteboard by Claude) into the Goals page's shared state.
 *
 * Writes the `goals-sections` document in Firestore, the same doc the app's
 * useLocalState hook reads (src/lib/storage.js). Every screen pointed at the
 * project picks the change up live via onSnapshot — no rebuild, no deploy.
 *
 *   node scripts/import-goals.mjs goals.json [--week YYYY-MM-DD] [--fresh] [--dry-run]
 *
 * The merge is additive and idempotent: goals already showing in the target
 * week are left untouched (keeping their progress), so re-importing a corrected
 * photo only adds what's new. See mergeGoals below for the exact rules.
 *
 * Input JSON — a map of section title -> goals, optionally wrapped in
 * `{ "week": "...", "sections": { ... } }`:
 *
 *   {
 *     "Justin's Goals": [
 *       "Take out the trash",                          // checkbox
 *       { "title": "Gym", "target": 3 },               // tally, 3 boxes
 *       { "title": "Water", "daily": true },           // tally, 7 boxes (Su-Sa)
 *       { "title": "Garage", "children": ["Shelves", { "title": "Sweep", "children": ["Porch"] }] },
 *       { "title": "Call mom", "note": "Sunday evening" }
 *     ],
 *     "Kitty's Goals": [...],
 *     "Weekly Goals": [...]
 *   }
 */
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// --- Date helpers (mirror src/pages/Goals.jsx) -------------------------------
const iso = (d) => {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** ISO date of the Sunday starting `d`'s week — the app's week key. */
export const sundayOf = (d) => {
  const c = new Date(d)
  c.setHours(0, 0, 0, 0)
  c.setDate(c.getDate() - c.getDay())
  return c
}

// A goal shows in a week if it repeats, is a habit, or was stamped to that
// week (mirrors itemInWeek in src/lib/habits.js).
const itemInWeek = (it, weekKey) => it.habit || it.repeats !== false || it.week === weekKey

// --- Matching ----------------------------------------------------------------
// Titles are compared loosely so "Gym 3x", "gym", and "Gym!" collapse to one
// goal — the photo won't be transcribed identically twice.
const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/\[\s*\]/g, ' ') // stray checkboxes read off the photo
    .replace(/\b\d+\s*x\b/g, ' ') // "3x" — the count lives in `target`
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

// "Goals" and "Weekly" are on nearly every heading on the board, so they say
// nothing about which list is meant. Strip them and match on what's left: the
// board's "Justin's Weekly Goals" and the app's "Justin's Goals" both reduce to
// "justin", while the catch-all list reduces to nothing at all.
const core = (s) =>
  norm(s)
    .split(' ')
    .filter((w) => w && !['goal', 'goals', 'week', 'weekly'].includes(w))
    .join(' ')

/**
 * Resolve an incoming section key to an existing section: exact title first,
 * then on the distinctive part of the name, then loosely within it. Matching
 * the whole string loosely is what you want *not* to do — "Justin's Weekly
 * Goals" contains "Weekly", and would land his entire list in the wrong one.
 */
export function findSection(sections, key) {
  const want = norm(key)
  if (!want) return null
  const wantCore = core(key)
  return (
    sections.find((s) => norm(s.title) === want) ||
    sections.find((s) => core(s.title) === wantCore) ||
    (wantCore &&
      sections.find((s) => {
        const c = core(s.title)
        return c && (c.startsWith(wantCore) || wantCore.startsWith(c))
      })) ||
    (wantCore &&
      sections.find((s) => {
        const c = core(s.title)
        return c && (c.includes(wantCore) || wantCore.includes(c))
      })) ||
    null
  )
}

// Boxes actually drawn for a goal: a tally shows `target` of them, anything
// else is a single checkbox. Stored `target` is meaningless for non-tallies
// (the app defaults it to 7), so never compare it directly.
const boxes = (it) => (it.type === 'tally' ? Math.max(1, it.target || 1) : 1)

/**
 * Normalize sub-items (strings or `{ title, children }`). The app nests one
 * level under each sub-item, so anything deeper is dropped.
 */
function toKids(list, nested = false) {
  return (list || [])
    .map((c) => (typeof c === 'string' ? { title: c } : c || {}))
    .map((c) => ({ title: String(c.title || '').trim(), kids: nested ? [] : toKids(c.children, true) }))
    .filter((c) => c.title)
    .map(({ title, kids }) => ({
      id: randomUUID(),
      title,
      ...(kids.length ? { children: kids } : {}),
    }))
}

/**
 * Fold `incoming` sub-items into `current`: unknown ones are appended, known
 * ones gain any nested sub-items they lack. Returns the new list plus the
 * titles added ("Email > Larkin" for a nested one). Never mutates.
 */
function mergeKids(current, incoming) {
  const added = []
  const kids = [...current]
  for (const c of incoming) {
    const at = kids.findIndex((k) => norm(k.title) === norm(c.title))
    if (at === -1) {
      kids.push(c)
      added.push(c.title)
    } else if (c.children?.length) {
      const sub = mergeKids(kids[at].children || [], c.children)
      if (!sub.added.length) continue
      kids[at] = { ...kids[at], children: sub.kids }
      added.push(...sub.added.map((t) => `${c.title} > ${t}`))
    }
  }
  return { kids, added }
}

/** Normalize one incoming goal (string shorthand or object) to the app's shape. */
function toItem(raw, weekKey) {
  const src = typeof raw === 'string' ? { title: raw } : raw || {}
  const title = String(src.title || '').trim()
  if (!title) return null

  const children = toKids(src.children)

  // A daily goal is one box per day of the week. Checklists can't be daily.
  const daily = children.length === 0 && !!src.daily
  const target = daily ? 7 : Math.max(1, Number(src.target) || 1)
  // 2+ boxes on the whiteboard means a tally; a lone checkbox stays a checkbox.
  const type = children.length === 0 && target > 1 ? 'tally' : 'checkbox'

  return {
    id: randomUUID(),
    title,
    type,
    target,
    daily,
    // Imported goals belong to the week they were photographed for. Re-import
    // next week to carry one forward — that's what keeps the merge honest.
    repeats: false,
    week: weekKey,
    note: String(src.note || '').trim(),
    children,
    habit: false,
    habitMembers: [],
  }
}

/**
 * mergeGoals — fold incoming goals into `sections` for `weekKey`.
 *
 * A goal is matched by title anywhere in its section, whatever week it was
 * stamped to: if it's on the board again, it's the same goal coming round
 * again. Only genuinely new titles are ever added. Per incoming goal:
 *  - already showing in the target week -> untouched, so its checks and its
 *    habit/repeat flags survive;
 *  - last seen in an earlier week -> flipped to repeat weekly, so it shows up
 *    again without a second copy. Its id, and every week of checks behind it,
 *    is kept. (Repeating goals show in every week, past ones included — that's
 *    the app's own meaning of "Repeats weekly".) With `fresh`, a copy stamped
 *    to the target week is added instead and the old one is left alone: a goal
 *    that rolls over week to week stays a per-week entry rather than becoming
 *    a repeating one, which is how the board itself treats them.
 *  - box count changed on the board (Gym [][] -> Gym [][][]) -> target raised
 *    or lowered in place, keeping the checks;
 *  - written with sub-items it doesn't have yet -> those are appended to it,
 *    since a new sub-item is a new thing too (not for a tally, where sub-items
 *    would take over the goal's completion and hide its boxes);
 *  - no match at all -> appended, stamped to the target week.
 *
 * Returns the new sections array plus a per-section report. Never mutates.
 */
export function mergeGoals(sections, incoming, weekKey, { fresh = false } = {}) {
  const report = { week: weekKey, sections: [], unmatchedSections: [] }
  let next = sections.map((s) => ({ ...s, items: [...s.items] }))

  for (const [key, goals] of Object.entries(incoming)) {
    const section = findSection(next, key)
    if (!section) {
      report.unmatchedSections.push(key)
      continue
    }
    const line = {
      title: section.title,
      added: [],
      skipped: [],
      retargeted: [],
      recurring: [],
      copied: [],
      subitems: [],
    }

    for (const raw of Array.isArray(goals) ? goals : []) {
      const item = toItem(raw, weekKey)
      if (!item) continue

      // Match anywhere in the section, not just the target week: a goal that
      // resurfaces on the board is that goal coming round again, never a new
      // one. A recurring project ("EVS - Projects") gets a fresh copy most
      // weeks, so which copy to land on matters:
      //  - one already showing in the target week, if there is one;
      //  - else the latest copy up to that week, which carries where the work
      //    actually got to (the oldest would drag months-old sub-items back);
      //  - else the nearest copy planned after it, since a week mapped out in
      //    advance is not where this week's work belongs.
      const visible = section.items.findIndex(
        (it) => itemInWeek(it, weekKey) && norm(it.title) === norm(item.title),
      )
      const matches = section.items
        .map((it, i) => ({ it, i }))
        .filter(({ it }) => norm(it.title) === norm(item.title))
      const upTo = matches.filter(({ it }) => (it.week || '') <= weekKey)
      const latest = (list, keep) =>
        list.reduce((best, c) => (keep(c.it.week || '', best.it.week || '') ? c : best)).i
      const at =
        visible !== -1
          ? visible
          : upTo.length
            ? latest(upTo, (a, b) => a >= b)
            : matches.length
              ? latest(matches, (a, b) => a <= b)
              : -1

      // A goal that rolled over from an earlier week: under `fresh`, this week
      // gets its own copy carrying the board's sub-items, and the earlier one
      // is left exactly as it was — the board keeps a goal per week rather
      // than one repeating entry, so the import should too.
      if (fresh && at !== -1 && visible === -1) {
        line.copied.push({ title: item.title, since: section.items[at].week })
        section.items.push(item)
        continue
      }

      if (at === -1) {
        section.items.push(item)
        line.added.push(item.title)
        continue
      }

      const existing = section.items[at]
      const changes = {}

      // Bound to an earlier week, so it wouldn't show up in this one. Seeing it
      // on the board again makes it a weekly recurring goal — flip it to repeat
      // rather than add a second copy, keeping its id and its checks.
      if (!itemInWeek(existing, weekKey)) {
        changes.repeats = true
        line.recurring.push({ title: existing.title, since: existing.week })
      }
      // Sub-items and a tally are mutually exclusive in the app: sub-items take
      // over a goal's completion and hide its boxes. Rather than quietly turn a
      // tally into a checklist, leave it exactly as it is and say so — the goal
      // was probably read off the board without its boxes.
      const kids = item.children || []
      const conflict = kids.length > 0 && existing.type === 'tally'

      // A sub-item written under a goal that already exists is a new thing too,
      // so append the ones that aren't on it yet.
      const merged = mergeKids(existing.children || [], kids)
      if (merged.added.length && !conflict) {
        changes.children = merged.kids
        line.subitems.push({ title: existing.title, added: merged.added })
      } else if (merged.added.length) {
        line.subitems.push({ title: existing.title, skipped: merged.added })
      }

      // Box count changed on the board — adjust, keeping the checks.
      if (!conflict && boxes(item) !== boxes(existing)) {
        Object.assign(changes, { type: item.type, target: item.target, daily: item.daily })
        line.retargeted.push({ title: existing.title, from: boxes(existing), to: boxes(item) })
      }

      // Replaced, not mutated in place — the caller's objects stay untouched.
      if (Object.keys(changes).length) section.items[at] = { ...existing, ...changes }
      else line.skipped.push(existing.title)
    }
    report.sections.push(line)
  }
  return { sections: next, report }
}

/** Human-readable summary of a merge, for the terminal. */
export function formatReport(report, { dryRun } = {}) {
  const out = [`${dryRun ? 'Would import' : 'Imported'} into week of ${report.week}:`]
  for (const s of report.sections) {
    out.push(`\n  ${s.title}`)
    for (const t of s.added) out.push(`    + ${t}`)
    for (const r of s.recurring) {
      out.push(`    ^ ${r.title} (last seen week of ${r.since || '?'} — now repeats weekly)`)
    }
    for (const r of s.copied) {
      out.push(`    + ${r.title} (own copy for this week — last seen week of ${r.since || '?'})`)
    }
    for (const r of s.retargeted) out.push(`    ~ ${r.title} (${r.from} -> ${r.to} boxes)`)
    for (const r of s.subitems) {
      out.push(
        r.added
          ? `    + ${r.title} > ${r.added.join(', ')}`
          : `    !! ${r.title} is a tally — sub-items not added: ${r.skipped.join(', ')}`,
      )
    }
    for (const t of s.skipped) out.push(`    = ${t} (already there)`)
    if (
      !s.added.length &&
      !s.recurring.length &&
      !s.copied.length &&
      !s.retargeted.length &&
      !s.subitems.length &&
      !s.skipped.length
    ) {
      out.push('    (nothing)')
    }
  }
  for (const k of report.unmatchedSections) {
    out.push(`\n  !! no section matches "${k}" — skipped`)
  }
  const tally = (field) => report.sections.reduce((n, s) => n + s[field].length, 0)
  const kids = report.sections.reduce(
    (n, s) => n + s.subitems.reduce((m, r) => m + (r.added?.length || 0), 0),
    0,
  )
  out.push(
    `\n${tally('added')} added, ${tally('copied')} rolled over, ${kids} sub-items added, ` +
      `${tally('recurring')} carried forward, ${tally('retargeted')} adjusted.`,
  )
  return out.join('\n')
}

// --- CLI ---------------------------------------------------------------------
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const fresh = args.includes('--fresh')
  const weekIdx = args.indexOf('--week')
  const weekArg = weekIdx === -1 ? null : args[weekIdx + 1]
  const file = args.find((a, i) => !a.startsWith('--') && !(weekIdx !== -1 && i === weekIdx + 1))

  if (!file) {
    console.error(
      'usage: node scripts/import-goals.mjs <goals.json> [--week YYYY-MM-DD] [--fresh] [--dry-run]',
    )
    process.exit(1)
  }

  const payload = JSON.parse(readFileSync(file, 'utf8'))
  const incoming = payload.sections || payload
  const weekKey = iso(sundayOf(weekArg ? new Date(`${weekArg}T00:00:00`) : new Date()))

  // Imported lazily so --help/parse errors don't spin up a Firestore connection.
  const { doc, getDoc, setDoc, terminate } = await import('firebase/firestore')
  const { db } = await import('../src/lib/firebase.js')
  const ref = doc(db, 'appState', 'goals-sections')

  const snap = await getDoc(ref)
  if (!snap.exists()) {
    console.error('No goals-sections document yet — open the Goals page once to seed it.')
    await terminate(db)
    process.exit(1)
  }
  const current = JSON.parse(snap.data().json)

  const { sections, report } = mergeGoals(current, incoming, weekKey, { fresh })
  console.log(formatReport(report, { dryRun }))

  if (!dryRun) await setDoc(ref, { json: JSON.stringify(sections) })
  else console.log('\n(dry run — nothing written)')

  await terminate(db)
}
