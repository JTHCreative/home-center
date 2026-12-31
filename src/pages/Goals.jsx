import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import Card, { PageHeader } from '../components/Card.jsx'
import Modal, { Button, fieldClass } from '../components/Modal.jsx'
import ProgressRing from '../components/ProgressRing.jsx'
import TallyBoxes from '../components/TallyBoxes.jsx'
import Toggle from '../components/Toggle.jsx'
import { MemberBadge, MemberPicker } from '../components/Member.jsx'
import { readStored, useLocalState, writeStored } from '../lib/storage.js'
import {
  CheckIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  GoalIcon,
  GripIcon,
  MoveIcon,
  PlusIcon,
  StarIcon,
  StickyNoteIcon,
  TrashIcon,
} from '../components/Icons.jsx'
import { GOALS_SEED as SEED, SEED_MEMBERS } from '../lib/seeds.js'
import { COLORS, migrateColors } from '../lib/colors.js'
import { applyGoalToHabits, endRepeating, habitSharers, itemInWeek, repeatsWeekly } from '../lib/habits.js'
import { addDays, isoDate as iso, parseLocalDate as fromIso, sundayOf, weekLabels } from '../lib/dates.js'
import WhoDidItModal from '../components/WhoDidIt.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import RecurringDeleteDialog from '../components/RecurringDeleteDialog.jsx'
import WeekPicker from '../components/WeekPicker.jsx'
import SubItemTransfer from '../components/SubItemTransfer.jsx'
import { PriorityCycle, PriorityIcon, PriorityMark, PriorityPicker } from '../components/Priority.jsx'
import NoteHint, { HoverTip, ResizableTextarea } from '../components/NoteHint.jsx'
import VisionBoards from '../components/vision/VisionBoards.jsx'
import SubItemTree from '../components/SubItemTree.jsx'
import {
  carryProgress,
  checkedAtLabel,
  itemCompletion,
  moveSubItem,
  transferSubItems,
  effectivePriority,
  sortByPriority,
  subDone,
  subIds,
  toggleSub,
  trimKids,
  withChecks,
  withDone,
} from '../lib/goalItems.js'
import { usePrivacy } from '../lib/privacy.jsx'
import { useSettings } from '../lib/settings.jsx'

const NO_EVENTS = [] // while the Calendar page is private and locked

// Default calendar category colors (mirrors Calendar.jsx) for the Upcoming
// Events list, used as a fallback when no stored categories match.
const CAL_COLORS = {
  Work: '#61A2E0',
  Personal: '#52C167',
  Health: '#D8685E',
  Family: '#AC88E0',
  Other: '#8C948F',
}

// Read an event's start date/time across both the legacy ({ date, time }) and
// the timeframe ({ startDate, startTime }) shapes used by the Calendar.
const evDate = (e) => e.startDate || e.date || ''
const evTime = (e) => e.startTime || e.time || ''

const EMPTY_WEEK = { items: {}, children: {} }

// Completion over the items visible in the selected week only.
const sectionCompletion = (s, wp, weekKey) => {
  const items = s.items.filter((it) => itemInWeek(it, weekKey))
  return items.length === 0
    ? 0
    : (items.reduce((sum, it) => sum + itemCompletion(it, wp), 0) / items.length) * 100
}

const newSection = () => ({ id: crypto.randomUUID(), title: '', color: COLORS[1], items: [] })

const newItem = () => ({
  id: crypto.randomUUID(),
  title: '',
  type: 'checkbox',
  target: 7,
  // Daily goal: locked to 7 tally boxes, one per day of the week (Su–Sa).
  daily: false,
  // Week binding: a goal lives in the week it was added (`week` is stamped on
  // save) unless it repeats weekly. Habits always repeat.
  repeats: false,
  week: null,
  note: '',
  children: [],
  // Habit tracking: habits also appear on the Habits page, where each check
  // earns the assigned member(s) a point. No members = everyone on that page.
  habit: false,
  habitMembers: [],
})

// Lists or vision boards. The choice is remembered per screen, and an open
// board lives in the URL (#/goals?board=…) so the browser's Back closes it.
export default function Goals() {
  const [params, setParams] = useSearchParams()
  const [view, setView] = useState(() => readStored('goals-view', 'lists'))
  const pick = (v) => {
    setView(v)
    writeStored('goals-view', v)
    if (params.has('board')) setParams({}) // left over from a deleted board
  }
  const toggle = (
    <div className="flex rounded-xl bg-white/5 p-1" role="group" aria-label="Goals view">
      {[
        { id: 'lists', label: 'Lists', Icon: GoalIcon },
        { id: 'boards', label: 'Vision Boards', Icon: StickyNoteIcon },
      ].map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => pick(id)}
          aria-pressed={view === id}
          className={[
            'flex items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold active:scale-95',
            view === id ? 'bg-accent/15 text-white shadow-glow' : 'text-gray-400',
          ].join(' ')}
        >
          <Icon className="h-4 w-4" /> {label}
        </button>
      ))}
    </div>
  )
  return view === 'boards' || params.get('board') ? (
    <VisionBoards toggle={toggle} />
  ) : (
    <GoalLists toggle={toggle} />
  )
}

function GoalLists({ toggle }) {
  const [sections, setSections] = useLocalState('goals-sections', SEED, migrateColors)
  const [progress, setProgress] = useLocalState('goals-progress', {}) // weekKey -> { items, children }
  const [allCalendarEvents] = useLocalState('calendar-events', []) // read-only, shared with Calendar
  const { isHidden } = usePrivacy()
  const calendarEvents = isHidden('calendar') ? NO_EVENTS : allCalendarEvents
  const [calendarCategories] = useLocalState('calendar-categories', [], migrateColors) // read-only, for colors
  const [members] = useLocalState('meals-members', SEED_MEMBERS, migrateColors) // read-only, for event member circles
  const [habitsRoster] = useLocalState('habits-roster', []) // read-only, for habit sync
  const [, setHabitsProgress] = useLocalState('habits-progress', {}) // write-through: habit goals mirror into Habits
  const [sortMode, setSortMode] = useLocalState('goals-sort', 'custom') // 'custom' | 'priority'
  const prioritySort = sortMode === 'priority'
  const [weekStart, setWeekStart] = useState(() => sundayOf(new Date()))
  const [sectionDraft, setSectionDraft] = useState(null)
  const [itemDraft, setItemDraft] = useState(null) // { sectionId, item }
  const [fullSectionId, setFullSectionId] = useState(null) // section opened full screen
  const [whoDidIt, setWhoDidIt] = useState(null) // { itemId, change, title, sharers } — point picker
  const [confirm, setConfirm] = useState(null) // { title, message, onConfirm } — delete confirmation
  const [recurringDelete, setRecurringDelete] = useState(null) // { sectionId, item } — weekly goal being deleted
  const [moving, setMoving] = useState(null) // { path, title } — sub-item being moved to another week
  const [transferring, setTransferring] = useState(false) // bulk move/copy of sub-items to another goal

  // Derived so live edits/toggles show while the full-screen view is open.
  const fullSection = sections.find((s) => s.id === fullSectionId) || null

  const weekKey = iso(weekStart)
  const wp = progress[weekKey] || EMPTY_WEEK
  const isCurrentWeek = weekKey === iso(sundayOf(new Date()))

  // Upcoming events pulled (read-only) from the Calendar page's stored events.
  const upcoming = useMemo(() => {
    const today = iso(new Date())
    const stored = Array.isArray(calendarEvents) ? calendarEvents : []
    return stored
      .filter((e) => e && evDate(e) >= today)
      .sort((a, b) => `${evDate(a)}${evTime(a)}`.localeCompare(`${evDate(b)}${evTime(b)}`))
      .slice(0, 8)
  }, [calendarEvents])

  // Resolve an event's category color from the shared categories (by id or
  // legacy name), falling back to the built-in palette.
  const eventColor = (e) => {
    const cats = Array.isArray(calendarCategories) ? calendarCategories : []
    const match = cats.find(
      (c) => c.id === e.category || c.name?.toLowerCase() === String(e.category || '').toLowerCase(),
    )
    return match?.color || CAL_COLORS[e.category] || '#8C948F'
  }

  // Household members assigned to an event (skips any that no longer exist).
  const eventMembers = (e) => {
    const list = Array.isArray(members) ? members : []
    return (e.members || []).map((id) => list.find((m) => m.id === id)).filter(Boolean)
  }

  // --- Per-week progress mutations ------------------------------------------
  const editWeek = (fn) =>
    setProgress((p) => {
      const cur = p[weekKey] || EMPTY_WEEK
      return { ...p, [weekKey]: fn(cur) }
    })
  // Checking a habit-flagged goal also mirrors into the Habits page for the
  // same week (and vice versa, from Habits.jsx). When a shared habit is
  // checked here, the actor is unknown — a "Who did it?" picker follows so
  // the point lands with the right member (dismiss = no one).
  const syncHabit = (itemId, change) => {
    const item = sections.flatMap((s) => s.items).find((it) => it.id === itemId)
    if (!item?.habit) return
    setHabitsProgress((p) => ({
      ...p,
      [weekKey]: applyGoalToHabits(p[weekKey], item, habitsRoster, change),
    }))
    const sharers = habitSharers(item, habitsRoster)
    const checkedOn = change.kind === 'checkbox' ? change.done : change.on
    if (checkedOn && sharers.length > 1) {
      setWhoDidIt({ itemId, change, title: item.title, sharers })
    }
  }
  // Re-apply the same change with the picked member as the point earner.
  const creditHabit = (memberId) => {
    const item = sections.flatMap((s) => s.items).find((it) => it.id === whoDidIt.itemId)
    if (item?.habit) {
      setHabitsProgress((p) => ({
        ...p,
        [weekKey]: applyGoalToHabits(p[weekKey], item, habitsRoster, {
          ...whoDidIt.change,
          credit: memberId,
        }),
      }))
    }
    setWhoDidIt(null)
  }
  const toggleCheckbox = (itemId) => {
    const done = !wp.items[itemId]?.done
    editWeek((wk) => ({ ...wk, items: { ...wk.items, [itemId]: withDone(wk.items[itemId], done) } }))
    syncHabit(itemId, { kind: 'checkbox', done })
  }
  const toggleTally = (itemId, index, target) => {
    const cur = wp.items[itemId]?.checks || []
    const checks = Array.from({ length: target }, (_, i) => (i === index ? !cur[i] : cur[i] || false))
    editWeek((wk) => ({
      ...wk,
      items: { ...wk.items, [itemId]: withChecks(wk.items[itemId], checks, index) },
    }))
    syncHabit(itemId, { kind: 'tally', checks, index, on: checks[index] })
  }
  const toggleChild = (child) =>
    editWeek((wk) => toggleSub(wk, child))

  // --- Section ops ----------------------------------------------------------
  const saveSection = () => {
    if (!sectionDraft.title.trim()) return
    const draft = { ...sectionDraft, title: sectionDraft.title.trim() }
    setSections((list) => {
      const exists = list.some((s) => s.id === draft.id)
      return exists ? list.map((s) => (s.id === draft.id ? draft : s)) : [...list, draft]
    })
    setSectionDraft(null)
  }
  const removeSection = (id) => setSections((list) => list.filter((s) => s.id !== id))

  // Every delete asks first (Enter / Confirm deletes, Esc / Cancel keeps it).
  const askDelete = (what, onConfirm, message) =>
    setConfirm({
      title: `Delete ${what}?`,
      message,
      onConfirm: () => {
        setConfirm(null)
        onConfirm()
      },
    })

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return
    setSections((list) => {
      const from = list.findIndex((s) => s.id === active.id)
      const to = list.findIndex((s) => s.id === over.id)
      return from === -1 || to === -1 ? list : arrayMove(list, from, to)
    })
  }

  // --- Item ops -------------------------------------------------------------
  const saveItem = () => {
    if (!itemDraft.item.title.trim()) return
    const children = trimKids(itemDraft.item.children)
    const daily =
      children.length === 0 && itemDraft.item.type === 'tally' && !!itemDraft.item.daily
    const item = {
      ...itemDraft.item,
      title: itemDraft.item.title.trim(),
      daily,
      // A daily goal is always one box per day of the week.
      target: daily ? 7 : Math.max(1, Number(itemDraft.item.target) || 1),
      // Habits always repeat; items from before per-week goals (repeats
      // undefined) stay repeating unless explicitly turned off.
      repeats: itemDraft.item.habit ? true : itemDraft.item.repeats !== false,
      // Stamp the item to the week being viewed when it was created (or the
      // week picked in the editor for a one-off goal).
      week: itemDraft.item.week || weekKey,
      children,
      // Checklists (with sub-items) can't be habits — points are per check.
      habit: children.length === 0 && !!itemDraft.item.habit,
      habitMembers: itemDraft.item.habitMembers || [],
    }
    // A one-off goal moved to another week carries its checks along with it.
    const prev = sections.flatMap((s) => s.items).find((it) => it.id === item.id)
    const prevWeek = prev && prev.repeats === false && !prev.habit ? prev.week : null
    if (prevWeek && !item.repeats && prevWeek !== item.week) {
      setProgress((p) =>
        carryProgress(p, prevWeek, item.week, {
          items: [item.id],
          children: subIds(item),
          childrenAt: subIds(item),
        }),
      )
    }
    setSections((list) =>
      list.map((s) => {
        if (s.id !== itemDraft.sectionId) return s
        const exists = s.items.some((it) => it.id === item.id)
        return {
          ...s,
          items: exists ? s.items.map((it) => (it.id === item.id ? item : it)) : [...s.items, item],
        }
      }),
    )
    setItemDraft(null)
  }
  // Move one sub-item (and its nested sub-items) of the goal being edited to
  // another week: the goal (and parent sub-item) are duplicated there, or an
  // existing copy reused, and the sub-item's checks move along with it.
  const moveSub = (toWeek) => {
    const { sectionId, item } = itemDraft
    const fromWeek = item.week || weekKey
    const goal = { ...item, week: fromWeek }
    const section = sections.find((s) => s.id === sectionId)
    const { items, remaining, movedIds } = moveSubItem({
      items: section.items,
      goal,
      path: moving.path,
      toWeek,
    })
    setSections((list) => list.map((s) => (s.id === sectionId ? { ...s, items } : s)))
    setProgress((p) => carryProgress(p, fromWeek, toWeek, { children: movedIds, childrenAt: movedIds }))
    const { range } = weekLabels(fromIso(toWeek))
    setItemDraft((d) => ({
      ...d,
      item: { ...d.item, week: fromWeek, children: remaining },
      notice: `Moved "${moving.title}" to ${range}`,
    }))
    setMoving(null)
  }
  // Goals the edited goal's sub-items can be moved or copied into: every
  // other goal showing in the same week, in any list. Habits are left out
  // (a goal with sub-items can't be a habit).
  const transferGroups = () => {
    if (!itemDraft) return []
    const d = itemDraft.item
    const wk = d.repeats === false && !d.habit ? d.week || weekKey : weekKey
    return sections.map((s) => ({
      id: s.id,
      title: s.title,
      color: s.color,
      goals: s.items.filter((it) => it.id !== d.id && !it.habit && itemInWeek(it, wk)),
    }))
  }
  // Bulk move/copy picked sub-items into another goal. Applied right away
  // (like moving to another week), so it stands even if the editor is
  // cancelled; the editor shows what's left.
  const transferSubs = (picked, targetId, mode) => {
    const target = sections.flatMap((s) => s.items).find((it) => it.id === targetId)
    const { sections: next, remaining, count } = transferSubItems({
      sections,
      source: itemDraft.item,
      picked,
      targetId,
      mode,
    })
    setSections(next)
    setItemDraft((d) => ({
      ...d,
      item: { ...d.item, children: remaining },
      notice: `${mode === 'copy' ? 'Copied' : 'Moved'} ${count} sub-item${count === 1 ? '' : 's'} to "${target?.title}"`,
    }))
    setTransferring(false)
  }
  const removeItem = (sectionId, itemId) =>
    setSections((list) =>
      list.map((s) =>
        s.id === sectionId ? { ...s, items: s.items.filter((it) => it.id !== itemId) } : s,
      ),
    )
  // A weekly goal asks how much to delete (this week / this and future / all
  // weeks), so past completions can be kept; a one-off goal just confirms.
  const askDeleteItem = (sectionId, it) =>
    repeatsWeekly(it)
      ? setRecurringDelete({ sectionId, item: it })
      : askDelete(`"${it.title}"`, () => removeItem(sectionId, it.id))
  const deleteRecurring = (scope) => {
    const { sectionId, item } = recurringDelete
    setRecurringDelete(null)
    if (scope === 'all') return removeItem(sectionId, item.id)
    setSections((list) =>
      list.map((s) =>
        s.id === sectionId
          ? { ...s, items: s.items.map((it) => (it.id === item.id ? endRepeating(it, weekKey, scope) : it)) }
          : s,
      ),
    )
  }
  const reorderItems = (sectionId, activeId, overId) =>
    setSections((list) =>
      list.map((s) => {
        if (s.id !== sectionId) return s
        const from = s.items.findIndex((it) => it.id === activeId)
        const to = s.items.findIndex((it) => it.id === overId)
        return from === -1 || to === -1 ? s : { ...s, items: arrayMove(s.items, from, to) }
      }),
    )

  // Week label, e.g. "Jun 8 – Jun 14"
  const { range: rangeLabel, rel: relLabel } = weekLabels(weekStart)

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Goals" subtitle="Color-coded lists, tracked by week" center={toggle}>
        <Button onClick={() => setSectionDraft(newSection())}>
          <span className="flex items-center gap-2">
            <PlusIcon className="h-5 w-5" /> Add List
          </span>
        </Button>
      </PageHeader>

      {/* Sort on the left with the week centered on the page; where there isn't
          room for both, the week drops to its own line. */}
      <div className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-3 lg:grid lg:grid-cols-[1fr_auto_1fr]">
        {/* Goal order: your drag order, or highest priority first. */}
        <div className="flex justify-self-start rounded-xl bg-white/5 p-1" role="group" aria-label="Sort goals">
          {[
            { id: 'custom', label: 'My order' },
            { id: 'priority', label: 'Priority' },
          ].map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => setSortMode(o.id)}
              aria-pressed={sortMode === o.id}
              className={[
                'flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold active:scale-95',
                sortMode === o.id ? 'bg-accent/15 text-white shadow-glow' : 'text-gray-400',
              ].join(' ')}
            >
              {o.id === 'priority' && <PriorityIcon level={3} className="h-4 w-3" />}
              {o.label}
            </button>
          ))}
        </div>
        {/* Week navigator — arrows flank the range; click the range to jump to
            this week (matches the Meals schedule navigator). */}
        <div className="mx-auto flex items-center gap-3">
          <button
            type="button"
            onClick={() => setWeekStart((w) => addDays(w, -7))}
            aria-label="Previous week"
            className="rounded-xl bg-white/5 p-3 text-gray-300 active:scale-95"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
          <button
            type="button"
            onClick={() => setWeekStart(sundayOf(new Date()))}
            title="Jump to this week"
            className="min-w-[12rem] rounded-xl px-4 py-2 text-center active:scale-95"
          >
            <div className="text-xl font-bold text-white">{rangeLabel}</div>
            <div className={isCurrentWeek ? 'text-xs text-gray-500' : 'text-xs text-accent'}>
              {relLabel}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setWeekStart((w) => addDays(w, 7))}
            aria-label="Next week"
            className="rounded-xl bg-white/5 p-3 text-gray-300 active:scale-95"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={sections.map((s) => s.id)} strategy={rectSortingStrategy}>
            {sections.map((section) => (
              <SortableSection
                key={section.id}
                section={section}
                wp={wp}
                weekKey={weekKey}
                onAddItem={() => setItemDraft({ sectionId: section.id, item: newItem() })}
                onEditItem={(it) => setItemDraft({ sectionId: section.id, item: { ...it } })}
                onToggleCheckbox={toggleCheckbox}
                onToggleTally={toggleTally}
                onToggleChild={toggleChild}
                onRemoveItem={(it) => askDeleteItem(section.id, it)}
                onReorderItems={(activeId, overId) => reorderItems(section.id, activeId, overId)}
                onEditSection={() => setSectionDraft({ ...section })}
                onRemoveSection={() =>
                  askDelete(
                    `the "${section.title}" list`,
                    () => removeSection(section.id),
                    'All of its goals are deleted too.',
                  )
                }
                onOpenFull={() => setFullSectionId(section.id)}
                prioritySort={prioritySort}
              />
            ))}
          </SortableContext>
        </DndContext>

        {/* Upcoming events, pulled read-only from the Calendar */}
        <Card>
          <div className="mb-4 flex items-center gap-3 border-b border-border pb-3">
            <span className="h-3 w-3 rounded-full bg-accent" />
            <h2 className="text-lg font-bold text-white">Upcoming Events</h2>
            <span className="font-mono text-xs text-gray-500">from Calendar</span>
          </div>
          {upcoming.length === 0 ? (
            <p className="text-sm text-gray-500">No upcoming events on the Calendar.</p>
          ) : (
            <ul className="space-y-1">
              {upcoming.map((e) => {
                const evMembers = eventMembers(e)
                return (
                  <li key={e.id} className="flex items-center gap-3 py-2">
                    <span
                      className="h-2.5 w-2.5 flex-shrink-0 rounded-full"
                      style={{ backgroundColor: eventColor(e) }}
                    />
                    <span className="flex-1 truncate text-gray-200">{e.title}</span>
                    {/* Household members involved (none shown if unassigned). */}
                    {evMembers.length > 0 ? (
                      <div className="flex flex-shrink-0 items-center -space-x-1.5">
                        {evMembers.map((m) => (
                          <MemberBadge key={m.id} member={m} size={22} />
                        ))}
                      </div>
                    ) : (
                      <span className="flex-shrink-0 text-xs text-gray-600">None</span>
                    )}
                    <span className="w-12 flex-shrink-0 text-right font-mono text-xs text-gray-400">
                      {new Date(`${evDate(e)}T${evTime(e) || '00:00'}`).toLocaleDateString([], {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
      </div>

      {/* Full-screen view of one list — opened by tapping the list's title.
          Rendered before the edit modals so those stack on top of it. */}
      {fullSection && (
        <Modal
          open
          size="full"
          onClose={() => setFullSectionId(null)}
          title={
            <span className="flex min-w-0 items-center gap-3">
              <span
                className="h-3 w-3 flex-shrink-0 rounded-full"
                style={{ backgroundColor: fullSection.color }}
              />
              <span className="truncate" style={{ color: fullSection.color }}>
                {fullSection.title}
              </span>
              <span className="flex-shrink-0 font-mono text-xs font-normal text-gray-500">
                {relLabel}
              </span>
            </span>
          }
          headerExtra={
            <ProgressRing
              value={sectionCompletion(fullSection, wp, weekKey)}
              size={40}
              color={fullSection.color}
            />
          }
        >
          <div className="mx-auto max-w-3xl">
            <ItemList
              section={fullSection}
              wp={wp}
              weekKey={weekKey}
              onEditItem={(it) => setItemDraft({ sectionId: fullSection.id, item: { ...it } })}
              onToggleCheckbox={toggleCheckbox}
              onToggleTally={toggleTally}
              onToggleChild={toggleChild}
              onRemoveItem={(it) => askDeleteItem(fullSection.id, it)}
              onReorderItems={(activeId, overId) => reorderItems(fullSection.id, activeId, overId)}
              prioritySort={prioritySort}
            />
            <div className="mt-4 border-t border-border pt-4">
              <button
                type="button"
                onClick={() => setItemDraft({ sectionId: fullSection.id, item: newItem() })}
                className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-sm font-semibold text-gray-300 active:scale-95"
              >
                <PlusIcon className="h-4 w-4" /> Item
              </button>
            </div>
          </div>
        </Modal>
      )}

      <SectionModal draft={sectionDraft} setDraft={setSectionDraft} onClose={() => setSectionDraft(null)} onSave={saveSection} />
      <ItemModal
        draft={itemDraft}
        setDraft={setItemDraft}
        onClose={() => setItemDraft(null)}
        onSave={saveItem}
        members={members}
        weekKey={weekKey}
        onAskDelete={askDelete}
        onMove={(path, title) => setMoving({ path, title })}
        onTransfer={() => setTransferring(true)}
      />
      <SubItemTransfer
        open={transferring && !!itemDraft}
        sourceTitle={itemDraft?.item.title.trim()}
        kids={itemDraft?.item.children || []}
        groups={transferGroups()}
        onApply={transferSubs}
        onClose={() => setTransferring(false)}
      />
      <WeekPicker
        open={!!moving && !!itemDraft}
        title={moving ? `Move "${moving.title}" to…` : ''}
        fromWeek={itemDraft ? itemDraft.item.week || weekKey : weekKey}
        onPick={moveSub}
        onClose={() => setMoving(null)}
      />
      <RecurringDeleteDialog
        open={!!recurringDelete}
        title={recurringDelete?.item.title}
        weekRange={rangeLabel}
        onPick={deleteRecurring}
        onCancel={() => setRecurringDelete(null)}
      />
      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title}
        message={confirm?.message}
        onConfirm={() => confirm?.onConfirm()}
        onCancel={() => setConfirm(null)}
      />

      {/* Rendered last so it stacks above the full-screen list view. */}
      <WhoDidItModal
        open={!!whoDidIt}
        title={whoDidIt?.title}
        members={(whoDidIt?.sharers || [])
          .map((id) => (Array.isArray(members) ? members : []).find((m) => m.id === id))
          .filter(Boolean)}
        onPick={creditHabit}
        onClose={() => setWhoDidIt(null)}
      />
    </div>
  )
}

// Sortable wrapper: applies the drag transform and hands the handle props to the
// card so only the grip initiates a drag (the rest stays tappable).
function SortableSection({ section, ...props }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: section.id,
  })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : undefined,
    opacity: isDragging ? 0.85 : 1,
  }
  return (
    <div ref={setNodeRef} style={style}>
      <SectionCard section={section} dragHandleProps={{ ...attributes, ...listeners }} {...props} />
    </div>
  )
}

function SectionCard({ section, wp, weekKey, dragHandleProps, onAddItem, onEditItem, onToggleCheckbox, onToggleTally, onToggleChild, onRemoveItem, onReorderItems, onEditSection, onRemoveSection, onOpenFull, prioritySort }) {
  const pct = sectionCompletion(section, wp, weekKey)

  return (
    <Card>
      <div className="mb-4 flex items-center gap-3 border-b border-border pb-3">
        <button
          type="button"
          {...dragHandleProps}
          aria-label={`Reorder ${section.title}`}
          style={{ touchAction: 'none' }}
          className="-ml-1 flex-shrink-0 cursor-grab rounded-md p-1 text-gray-600 active:cursor-grabbing active:text-gray-300"
        >
          <GripIcon className="h-5 w-5" />
        </button>
        <span className="h-3 w-3 flex-shrink-0 rounded-full" style={{ backgroundColor: section.color }} />
        {/* Tap the title to open this list full screen. Wraps instead of
            truncating so the name is always fully visible on small screens. */}
        <button
          type="button"
          onClick={onOpenFull}
          title={`Open ${section.title} full screen`}
          className="min-w-0 flex-1 text-left active:opacity-70"
        >
          <h2
            className="break-words text-base font-bold leading-tight sm:text-lg"
            style={{ color: section.color }}
          >
            {section.title}
          </h2>
        </button>
        <ProgressRing value={pct} size={44} color={section.color} />
      </div>

      <ItemList
        section={section}
        wp={wp}
        weekKey={weekKey}
        onEditItem={onEditItem}
        onToggleCheckbox={onToggleCheckbox}
        onToggleTally={onToggleTally}
        onToggleChild={onToggleChild}
        onRemoveItem={onRemoveItem}
        onReorderItems={onReorderItems}
        prioritySort={prioritySort}
      />

      <div className="mt-3 flex items-center gap-2 border-t border-border pt-3">
        <button
          type="button"
          onClick={onAddItem}
          className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-sm font-semibold text-gray-300 active:scale-95"
        >
          <PlusIcon className="h-4 w-4" /> Item
        </button>
        <div className="flex-1" />
        <button
          type="button"
          onClick={onEditSection}
          className="rounded-lg bg-white/5 px-3 py-2 text-sm font-semibold text-gray-400 active:scale-95"
        >
          Edit
        </button>
        <button
          type="button"
          onClick={onRemoveSection}
          aria-label={`Delete ${section.title}`}
          className="rounded-lg bg-loss/15 p-2 text-loss active:scale-95"
        >
          <TrashIcon className="h-4 w-4" />
        </button>
      </div>
    </Card>
  )
}

// Sortable list of one section's goal items — used by both the section card
// and the full-screen view. Drag an item's grip to re-arrange within the list.
function ItemList({ section, wp, weekKey, onEditItem, onToggleCheckbox, onToggleTally, onToggleChild, onRemoveItem, onReorderItems, prioritySort }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return
    onReorderItems(active.id, over.id)
  }
  // Only the selected week's goals: repeating items plus that week's one-offs,
  // highest priority first when sorting by priority (dragging is off then).
  const inWeek = section.items.filter((it) => itemInWeek(it, weekKey))
  const items = prioritySort ? sortByPriority(inWeek) : inWeek
  // Edit the stored goal, not the display copy (whose sub-items may be re-sorted).
  const original = (id) => section.items.find((it) => it.id === id)

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={items.map((it) => it.id)} strategy={verticalListSortingStrategy}>
        <ul className="space-y-1">
          {items.length === 0 && (
            <li className="px-1 py-2 text-sm text-gray-500">No goals this week.</li>
          )}
          {items.map((it) => (
            <SortableGoalItem
              key={it.id}
              item={it}
              color={section.color}
              wp={wp}
              onToggle={() => onToggleCheckbox(it.id)}
              onToggleBox={(index) => onToggleTally(it.id, index, it.target)}
              onToggleChild={onToggleChild}
              onEdit={() => onEditItem(original(it.id))}
              dragDisabled={prioritySort}
              onRemove={() => onRemoveItem(it)}
            />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  )
}

// Sortable wrapper for a goal item: renders the row's <li>, applies the drag
// transform, and hands the handle props down so only the grip starts a drag.
function SortableGoalItem({ item, dragDisabled, ...props }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: dragDisabled,
  })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 40 : undefined,
    opacity: isDragging ? 0.85 : 1,
  }
  return (
    <li ref={setNodeRef} style={style} className="relative rounded-lg px-1 py-1.5">
      <GoalItem
        item={item}
        dragHandleProps={{ ...attributes, ...listeners }}
        dragDisabled={dragDisabled}
        {...props}
      />
    </li>
  )
}

function GoalItem({ item, color, wp, dragHandleProps, dragDisabled, onToggle, onToggleBox, onToggleChild, onEdit, onRemove }) {
  const { hour12 } = useSettings()
  const kids = item.children || []
  const isGroup = kids.length > 0
  const isTally = !isGroup && item.type === 'tally'
  const complete = itemCompletion(item, wp) >= 1
  const doneCount = kids.filter((c) => subDone(c, wp.children)).length
  const checks = wp.items[item.id]?.checks || []
  const done = wp.items[item.id]?.done
  const tallyDone = checks.slice(0, item.target).filter(Boolean).length
  // Multi-part items (tally boxes / checklists) fold their parts onto a row
  // beneath the title, toggled by the chevron, so the title keeps the full
  // row width. Checklists start open (matches the old always-visible layout).
  const [open, setOpen] = useState(isGroup)

  return (
    <div>
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          {...dragHandleProps}
          aria-label={`Reorder ${item.title}`}
          title={dragDisabled ? 'Switch to "My order" to drag' : undefined}
          style={{ touchAction: 'none' }}
          className={[
            '-ml-1 flex-shrink-0 rounded p-0.5 text-gray-700',
            dragDisabled ? 'cursor-default opacity-30' : 'cursor-grab active:cursor-grabbing active:text-gray-300',
          ].join(' ')}
        >
          <GripIcon className="h-4 w-4" />
        </button>

        {isGroup || isTally ? (
          // Read-only progress badge — checks happen on the row beneath.
          <span
            className="flex h-7 min-w-[2.75rem] flex-shrink-0 items-center justify-center rounded-md px-1.5 font-mono text-xs font-bold"
            style={{ backgroundColor: `${color}22`, color }}
          >
            {isGroup ? `${doneCount}/${kids.length}` : `${tallyDone}/${item.target}`}
          </span>
        ) : (
          <HoverTip
            tip={done ? checkedAtLabel(wp.items[item.id]?.doneAt, hour12) : null}
            className="flex-shrink-0"
          >
            <button
              type="button"
              onClick={onToggle}
              aria-label={`Toggle ${item.title}`}
              className={[
                'flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md border-2 active:scale-95',
                done ? 'text-bg' : 'border-border',
              ].join(' ')}
              style={done ? { backgroundColor: color, borderColor: color } : undefined}
            >
              {done && <CheckIcon className="h-5 w-5" />}
            </button>
          </HoverTip>
        )}

        {/* Title wraps instead of truncating so it stays fully visible. */}
        <button type="button" onClick={onEdit} className="min-w-0 flex-1 text-left active:opacity-70">
          <span
            className={[
              'break-words text-sm sm:text-base',
              complete ? 'text-gray-500 line-through' : 'text-gray-100',
            ].join(' ')}
          >
            {item.title}
          </span>
          <PriorityMark node={item} className="ml-1.5" />
          {item.habit && (
            <StarIcon className="ml-1.5 inline-block h-3.5 w-3.5 text-accent" title="Habit" />
          )}
          <NoteHint note={item.note} className="ml-0.5" />
        </button>

        {(isGroup || isTally) && (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-label={`${open ? 'Collapse' : 'Expand'} ${item.title}`}
            aria-expanded={open}
            className="flex-shrink-0 rounded-md bg-white/5 p-1.5 text-gray-400 active:scale-95"
          >
            <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        )}

        <button
          type="button"
          onClick={onRemove}
          aria-label={`Delete ${item.title}`}
          className="rounded p-1.5 text-gray-600 active:scale-95 active:text-loss"
        >
          <TrashIcon className="h-4 w-4" />
        </button>
      </div>

      {/* Tally boxes, on their own row so the title never gets squeezed */}
      {isTally && open && (
        <div className="ml-9 mt-2">
          <TallyBoxes
            checks={checks}
            target={item.target}
            color={color}
            onToggle={onToggleBox}
            daily={!!item.daily}
            checkedAt={wp.items[item.id]?.checksAt}
          />
        </div>
      )}

      {/* Sub-items (and their nested sub-items) */}
      {isGroup && open && (
        <SubItemTree kids={kids} wp={wp} color={color} onToggle={onToggleChild} onOpen={onEdit} />
      )}
    </div>
  )
}

function SectionModal({ draft, setDraft, onClose, onSave }) {
  if (!draft) return null
  return (
    <Modal
      open={!!draft}
      onClose={onClose}
      title="List"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={onSave}>Save</Button>
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <label className="mb-2 block text-xs text-gray-500">Name</label>
          <input
            autoFocus
            className={fieldClass}
            placeholder="List name (e.g. Justin's Goals)"
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          />
        </div>
        <div>
          <label className="mb-2 block text-xs text-gray-500">Color</label>
          <div className="flex flex-wrap gap-3">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setDraft({ ...draft, color: c })}
                aria-label={`Color ${c}`}
                className="h-10 w-10 rounded-full active:scale-90"
                style={{
                  backgroundColor: c,
                  outline: draft.color === c ? '3px solid white' : 'none',
                  outlineOffset: 2,
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </Modal>
  )
}

function ItemModal({ draft, setDraft, onClose, onSave, members, weekKey, onAskDelete, onMove, onTransfer }) {
  if (!draft) return null
  const item = draft.item
  const set = (patch) => setDraft({ ...draft, item: { ...item, ...patch } })
  const children = item.children || []
  const hasChildren = children.length > 0
  const habitMembers = item.habitMembers || []
  const toggleHabitMember = (id) =>
    set({
      habitMembers: habitMembers.includes(id)
        ? habitMembers.filter((m) => m !== id)
        : [...habitMembers, id],
    })

  // Sub-item edits: parentId null = top-level sub-items, otherwise the nested
  // list under that sub-item.
  const editKids = (parentId, fn) =>
    set({
      children: parentId
        ? children.map((c) => (c.id === parentId ? { ...c, children: fn(c.children || []) } : c))
        : fn(children),
    })
  const addChild = (parentId) =>
    editKids(parentId, (list) => [...list, { id: crypto.randomUUID(), title: '' }])
  const setChildPriority = (parentId, id, priority) =>
    editKids(parentId, (list) => list.map((c) => (c.id === id ? { ...c, priority } : c)))
  const pri = effectivePriority(item)
  const inheritedPriority = pri.inherited ? pri.level : 0
  const setChild = (parentId, id, title) =>
    editKids(parentId, (list) => list.map((c) => (c.id === id ? { ...c, title } : c)))
  const removeChild = (parentId, id) => editKids(parentId, (list) => list.filter((c) => c.id !== id))
  // Deleting asks first — except a blank row just added, which holds nothing.
  const askRemoveChild = (parentId, c) => {
    if (!c.title.trim() && !(c.children || []).length) return removeChild(parentId, c.id)
    onAskDelete(
      c.title.trim() ? `"${c.title.trim()}"` : 'this sub-item',
      () => removeChild(parentId, c.id),
      (c.children || []).length ? 'Its nested sub-items are deleted too.' : undefined,
    )
  }
  const reorderChildren = (parentId, activeId, overId) =>
    editKids(parentId, (list) => {
      const from = list.findIndex((c) => c.id === activeId)
      const to = list.findIndex((c) => c.id === overId)
      return from === -1 || to === -1 ? list : arrayMove(list, from, to)
    })

  // One-off goals live in a single week; new ones default to the week being
  // viewed. Habits always repeat, so they never get a week.
  const repeats = item.habit ? true : item.repeats !== false
  const goalWeek = fromIso(item.week || weekKey)
  const { range: goalRange, rel: goalRel } = weekLabels(goalWeek)
  const shiftWeek = (n) => set({ week: iso(addDays(goalWeek, n * 7)) })
  // Sub-items move between weeks only on one-off goals (weekly goals already
  // show in every week), and need a title so the copy has a name.
  const moveBlock = repeats
    ? 'Weekly goals show every week — turn off Repeats weekly to move sub-items'
    : !item.title.trim()
      ? 'Name the goal first'
      : null
  const askMove = (parentId, c) =>
    onMove(parentId ? [parentId, c.id] : [c.id], c.title.trim())

  return (
    <Modal
      open={!!draft}
      onClose={onClose}
      title="Goal"
      resizeKey="goal-editor"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={onSave}>Save</Button>
        </>
      }
    >
      <div className="space-y-5">
        <input
          autoFocus
          className={fieldClass}
          placeholder="Goal (e.g. Work out, Father's Day Cards)"
          value={item.title}
          onChange={(e) => set({ title: e.target.value })}
        />

        {/* Two columns: settings on the left, the sub-item checklist on the
            right, so tall lists spread sideways instead of forcing a scroll.
            Widening the window (corner grip) grows only the sub-item column;
            the settings column stays at its normal width. */}
        <div className="grid gap-5 md:grid-cols-[minmax(0,350px)_minmax(calc(50%_-_10px),1fr)]">
          <div className="space-y-4">
            {/* Type only applies to a single goal (no sub-items). */}
            {!hasChildren && (
              <div>
                <label className="mb-2 block text-xs text-gray-500">Type</label>
                <div className="flex gap-2">
                  {[
                    { id: 'checkbox', label: 'Checkbox' },
                    { id: 'tally', label: 'Tally boxes' },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => set({ type: t.id })}
                      className={[
                        'flex-1 rounded-xl px-4 py-3 text-sm font-semibold active:scale-95',
                        item.type === t.id ? 'bg-accent/15 text-accent shadow-glow' : 'bg-white/5 text-gray-400',
                      ].join(' ')}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {!hasChildren && item.type === 'tally' && (
              <div>
                <label className="mb-1 block text-xs text-gray-500">Number of boxes</label>
                <div className="flex items-center gap-4">
                  {/* Compact stepper — a daily goal is locked to 7 boxes. */}
                  <div
                    className={[
                      'flex flex-shrink-0 items-center rounded-xl border border-border bg-bg p-1',
                      item.daily ? 'opacity-50' : '',
                    ].join(' ')}
                  >
                    <button
                      type="button"
                      disabled={!!item.daily}
                      onClick={() => set({ target: Math.max(1, (Number(item.target) || 1) - 1) })}
                      aria-label="Fewer boxes"
                      className="rounded-lg p-2.5 text-gray-300 active:scale-95 active:bg-white/5"
                    >
                      <ChevronDown className="h-5 w-5" />
                    </button>
                    <span className="w-10 text-center font-mono text-lg font-bold text-white">
                      {item.daily ? 7 : Math.max(1, Number(item.target) || 1)}
                    </span>
                    <button
                      type="button"
                      disabled={!!item.daily}
                      onClick={() => set({ target: Math.min(31, (Number(item.target) || 1) + 1) })}
                      aria-label="More boxes"
                      className="rounded-lg p-2.5 text-gray-300 active:scale-95 active:bg-white/5"
                    >
                      <ChevronUp className="h-5 w-5" />
                    </button>
                  </div>
                  <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="block text-sm font-semibold text-gray-200">
                        Make Daily Goal
                      </span>
                      <span className="block text-xs text-gray-500">
                        7 boxes, one per day (Su–Sa)
                      </span>
                    </div>
                    <Toggle
                      checked={!!item.daily}
                      onChange={(v) => set(v ? { daily: true, target: 7 } : { daily: false })}
                      label="Make Daily Goal"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Week binding: off = the goal lives only in the week it was
                added; on = it appears every week. Habits always repeat. */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border p-4">
              <div className="min-w-0">
                <span className="block text-sm font-semibold text-gray-200">Repeats weekly</span>
                <span className="block text-xs text-gray-500">
                  {item.habit
                    ? 'Habits repeat every week'
                    : repeats
                      ? 'Shows every week'
                      : 'Off — shows only in the week picked below'}
                </span>
              </div>
              <Toggle
                checked={repeats}
                onChange={(v) => set({ repeats: v })}
                label="Repeats weekly"
              />
            </div>

            {/* Week picker for a one-off goal — move it to any week. */}
            {!repeats && (
              <div>
                <label className="mb-2 block text-xs text-gray-500">Week</label>
                <div className="flex items-center justify-between gap-2 rounded-xl border border-border p-1.5">
                  <button
                    type="button"
                    onClick={() => shiftWeek(-1)}
                    aria-label="Previous week"
                    className="rounded-lg bg-white/5 p-2.5 text-gray-300 active:scale-95"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => set({ week: iso(sundayOf(new Date())) })}
                    title="Jump to this week"
                    className="min-w-0 flex-1 rounded-lg px-2 py-1 text-center active:scale-95"
                  >
                    <div className="text-sm font-semibold text-white">{goalRange}</div>
                    <div className="text-xs text-gray-500">{goalRel}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => shiftWeek(1)}
                    aria-label="Next week"
                    className="rounded-lg bg-white/5 p-2.5 text-gray-300 active:scale-95"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </div>
              </div>
            )}

            {/* Priority: a flagged sub-item lifts the goal to at least its level. */}
            <div>
              <label className="mb-2 block text-xs text-gray-500">Priority</label>
              <PriorityPicker value={item.priority} onChange={(v) => set({ priority: v })} />
              {inheritedPriority > 0 && (
                <p className="mt-2 flex items-center gap-1.5 text-xs text-gray-500">
                  Shows as <PriorityIcon level={inheritedPriority} />
                  {['', 'Low', 'Medium', 'High'][inheritedPriority]} — set on a sub-item
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs text-gray-500">Note (optional)</label>
              <ResizableTextarea
                className={fieldClass}
                placeholder="e.g. 215 hours, $4,157.50"
                value={item.note}
                onChange={(e) => set({ note: e.target.value })}
              />
            </div>

            {/* Habit: also track this goal on the Habits page, where each check
                earns a point toward the reward shop. Not available for
                checklists (points are per check, not per sub-item). */}
            {!hasChildren && (
              <div className="rounded-xl border border-border p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <StarIcon className="h-4 w-4 text-accent" />
                    <span className="text-sm font-semibold text-gray-200">Track as Habit</span>
                  </div>
                  <Toggle
                    checked={!!item.habit}
                    onChange={(v) => set({ habit: v })}
                    label="Track as Habit"
                  />
                </div>
                <p className="mt-2 text-xs text-gray-500">
                  Shows on the Habits page — every check earns a point.
                </p>
                {item.habit && (
                  <div className="mt-3">
                    <label className="mb-2 block text-xs text-gray-500">
                      Whose habit? <span className="text-gray-600">(none = everyone)</span>
                    </label>
                    <MemberPicker
                      members={members || []}
                      selected={habitMembers}
                      onToggle={toggleHabitMember}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Sub-items / checklist */}
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <label className="text-xs text-gray-500">
                Sub-items {hasChildren && <span className="text-gray-600">(turns this into a checklist)</span>}
              </label>
              {/* Bulk move/copy sub-items into another goal. */}
              {children.some((c) => c.title.trim()) && (
                <button
                  type="button"
                  onClick={onTransfer}
                  className="flex flex-shrink-0 items-center gap-1.5 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-gray-300 active:scale-95"
                >
                  <MoveIcon className="h-4 w-4" /> Move / copy to goal…
                </button>
              )}
            </div>
            <div className="space-y-2">
              {draft.notice && (
                <p className="rounded-lg bg-accent/10 px-3 py-2 text-xs text-accent">{draft.notice}</p>
              )}
              <SubItemList
                items={children}
                onAdd={addChild}
                onChange={setChild}
                onRemove={askRemoveChild}
                onReorder={reorderChildren}
                onMove={askMove}
                moveBlock={moveBlock}
                onPriority={setChildPriority}
              />
              <button
                type="button"
                onClick={() => addChild(null)}
                className="flex items-center gap-2 rounded-xl bg-white/5 px-4 py-2.5 text-sm font-semibold text-gray-300 active:scale-95"
              >
                <PlusIcon className="h-4 w-4" /> Add sub-item
              </button>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  )
}

// Sortable sub-item rows in the goal editor. Drag a row's grip to re-arrange
// within its list. Top-level rows get a + to add nested sub-items (one level
// down), shown indented beneath with their own drag handles.
function SubItemList({ items, parentId = null, onAdd, onChange, onRemove, onReorder, onMove, moveBlock, onPriority }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return
    onReorder(parentId, active.id, over.id)
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={items.map((c) => c.id)} strategy={verticalListSortingStrategy}>
        {items.map((c) => (
          <SortableSubItem
            key={c.id}
            child={c}
            nested={!!parentId}
            onAdd={onAdd}
            onChange={onChange}
            onRemove={onRemove}
            onReorder={onReorder}
            onMove={onMove}
            moveBlock={moveBlock}
            onPriority={onPriority}
            parentId={parentId}
          />
        ))}
      </SortableContext>
    </DndContext>
  )
}

function SortableSubItem({ child, nested, parentId, onAdd, onChange, onRemove, onReorder, onMove, moveBlock, onPriority }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: child.id,
  })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 40 : undefined,
    opacity: isDragging ? 0.85 : 1,
  }
  const grand = child.children || []
  return (
    <div ref={setNodeRef} style={style} className="relative space-y-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Reorder ${child.title || 'sub-item'}`}
          style={{ touchAction: 'none' }}
          className="flex-shrink-0 cursor-grab rounded p-0.5 text-gray-700 active:cursor-grabbing active:text-gray-300"
        >
          <GripIcon className="h-4 w-4" />
        </button>
        {/* Priority sits inside the field (tap to cycle) to save row space. */}
        <div className="relative min-w-0 flex-1">
          <input
            className={`${fieldClass} pr-11`}
            placeholder={nested ? 'Nested sub-item' : 'Sub-item (e.g. Papa Hui)'}
            value={child.title}
            onChange={(e) => onChange(parentId, child.id, e.target.value)}
          />
          <PriorityCycle
            value={child.priority}
            onChange={(v) => onPriority(parentId, child.id, v)}
            className="absolute right-1.5 top-1/2 -translate-y-1/2"
          />
        </div>
        {!nested && (
          <button
            type="button"
            onClick={() => onAdd(child.id)}
            aria-label={`Add sub-item under ${child.title || 'sub-item'}`}
            className="rounded-lg bg-white/5 p-3 text-gray-300 active:scale-95"
          >
            <PlusIcon className="h-5 w-5" />
          </button>
        )}
        {/* Move to another week (one-off goals only; blank rows can't move). */}
        <button
          type="button"
          disabled={!!moveBlock || !child.title.trim()}
          onClick={() => onMove(parentId, child)}
          aria-label={`Move ${child.title || 'sub-item'} to another week`}
          title={moveBlock || (child.title.trim() ? 'Move to another week' : 'Name it first')}
          className="rounded-lg bg-white/5 p-3 text-gray-300 active:scale-95 disabled:opacity-30 disabled:active:scale-100"
        >
          <MoveIcon className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={() => onRemove(parentId, child)}
          aria-label="Remove sub-item"
          className="rounded-lg bg-loss/15 p-3 text-loss active:scale-95"
        >
          <TrashIcon className="h-5 w-5" />
        </button>
      </div>
      {grand.length > 0 && (
        <div className="ml-6 space-y-2 border-l border-border pl-3">
          <SubItemList
            items={grand}
            parentId={child.id}
            onChange={onChange}
            onRemove={onRemove}
            onReorder={onReorder}
            onMove={onMove}
            moveBlock={moveBlock}
            onPriority={onPriority}
          />
        </div>
      )}
    </div>
  )
}
