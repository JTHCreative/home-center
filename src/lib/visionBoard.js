import { useCallback, useEffect, useRef, useState } from 'react'
import { deleteImage, restoreImage } from './boardImages.js'
import { removeStored, useSharedMaps } from './storage.js'
import { COLORS } from './colors.js'

// Vision-board data. A board is { items, links }:
//   items: id -> { id, type, x, y, w, h, z, color, … }
//     note  { text, size }          image { imgId, caption }
//     table { title, cells, totals } calc  { title, text }
//     group { title } — whatever sits inside its frame moves along with it
//   links: id -> { id, from, to, label, color, heads: 'end' | 'both' | 'none' }

const BOARD_FIELDS = ['items', 'links']
const INDEX_FIELDS = ['boards']
const boardKey = (id) => `vision-board-${id}`

/** The list of boards: { boards: { id: { id, title, color, createdAt } } }. */
export const useBoardIndex = () => useSharedMaps('vision-boards', INDEX_FIELDS)
/** A board's content, read-only (for previews). */
export const useBoardContent = (id) => useSharedMaps(boardKey(id), BOARD_FIELDS)[0]

export function deleteBoardContent(board, id) {
  Object.values(board.items).forEach((it) => it.type === 'image' && deleteImage(it.imgId))
  removeStored(boardKey(id))
}

const HISTORY = 100

/**
 * A board plus undo. History holds only the records each step changed, so
 * undoing here never rolls back what someone else did on another screen.
 */
export function useBoard(id) {
  const [board, update] = useSharedMaps(boardKey(id), BOARD_FIELDS)
  const latest = useRef(board)
  latest.current = board
  const undoStack = useRef([])
  const redoStack = useRef([])
  const dropped = useRef(new Set()) // pictures deleted while the board is open
  const [depth, setDepth] = useState({ undo: 0, redo: 0 })
  const count = () =>
    setDepth({ undo: undoStack.current.length, redo: redoStack.current.length })

  // Steps with the same `tag` in a row (typing in one card) undo together.
  const apply = useCallback(
    (fn, tag = null) => {
      const before = update(fn)
      if (!before) return
      for (const old of Object.values(before.items || {})) {
        if (old?.type === 'image') dropped.current.add(old.imgId)
      }
      const last = undoStack.current[undoStack.current.length - 1]
      if (tag && last?.tag === tag) {
        for (const f of BOARD_FIELDS) last.before[f] = { ...before[f], ...last.before[f] }
      } else {
        undoStack.current = [...undoStack.current, { before, tag }].slice(-HISTORY)
      }
      redoStack.current = []
      count()
    },
    [update],
  )

  const step = useCallback(
    (from, to) => {
      const entry = from.current.pop()
      if (!entry) return
      const before = update((b) => {
        const next = {}
        for (const f of BOARD_FIELDS) {
          next[f] = { ...b[f] }
          for (const [key, old] of Object.entries(entry.before[f] || {})) {
            if (old) next[f][key] = old
            else delete next[f][key]
          }
        }
        return next
      })
      if (before) {
        for (const [key, old] of Object.entries(entry.before.items || {})) {
          if (old?.type === 'image' && !before.items?.[key]) restoreImage(old.imgId)
        }
        for (const old of Object.values(before.items || {})) {
          if (old?.type === 'image') dropped.current.add(old.imgId)
        }
        to.current.push({ before, tag: null })
      }
      count()
    },
    [update],
  )
  const undo = useCallback(() => step(undoStack, redoStack), [step])
  const redo = useCallback(() => step(redoStack, undoStack), [step])

  // Once the board closes its undo history is gone, so pictures that are no
  // longer on it can go too.
  useEffect(() => {
    const gone = dropped.current
    return () => {
      const used = new Set(Object.values(latest.current.items).map((it) => it.imgId))
      gone.forEach((imgId) => !used.has(imgId) && deleteImage(imgId))
      gone.clear()
    }
  }, [])

  return { board, apply, undo, redo, canUndo: depth.undo > 0, canRedo: depth.redo > 0 }
}

// ---- Items -------------------------------------------------------------------

export const ROW_H = 38 // table rows
export const LINE_H = 28 // calculator lines
export const TITLE_H = 44 // title bar of tables, calculators and groups
export const CALC_PAD = 12

export const MIN_SIZE = {
  note: { w: 110, h: 80 },
  image: { w: 60, h: 40 },
  table: { w: 180 },
  calc: { w: 220 },
  group: { w: 160, h: 120 },
}

const DEFAULTS = {
  note: { w: 200, h: 160, color: COLORS[4], text: '', size: 'm' },
  table: {
    w: 420,
    color: COLORS[2],
    title: '',
    totals: false,
    cells: [['', '', ''], ['', '', ''], ['', '', ''], ['', '', '']],
  },
  calc: { w: 320, color: COLORS[1], title: '', text: '' },
  group: { w: 460, h: 320, color: COLORS[3], title: '' },
}

export const newItem = (type, props) => ({
  id: crypto.randomUUID(),
  type,
  x: 0,
  y: 0,
  z: 0,
  ...DEFAULTS[type],
  ...props,
})

/** An item's { x, y, w, h }. Tables and calculators are as tall as their content. */
export function rectOf(it) {
  let h = it.h
  if (it.type === 'table') h = TITLE_H + ROW_H * (it.cells.length + (it.totals ? 1 : 0)) + 2
  if (it.type === 'calc') h = TITLE_H + CALC_PAD * 2 + LINE_H * Math.max(3, it.text.split('\n').length) + 2
  return { x: it.x, y: it.y, w: it.w, h }
}

export function boundsOf(items) {
  if (!items.length) return null
  const rects = items.map(rectOf)
  const x = Math.min(...rects.map((r) => r.x))
  const y = Math.min(...rects.map((r) => r.y))
  return {
    x,
    y,
    w: Math.max(...rects.map((r) => r.x + r.w)) - x,
    h: Math.max(...rects.map((r) => r.y + r.h)) - y,
  }
}

const area = (it) => it.w * it.h

/** Bottom-to-top drawing order: groups (largest first), then cards by z. */
export function stacked(items) {
  const all = Object.values(items)
  return [
    ...all.filter((it) => it.type === 'group').sort((a, b) => area(b) - area(a)),
    ...all.filter((it) => it.type !== 'group').sort((a, b) => a.z - b.z),
  ]
}

export function isInside(it, group) {
  if (it.id === group.id) return false
  const r = rectOf(it)
  const cx = r.x + r.w / 2
  const cy = r.y + r.h / 2
  const inside =
    cx > group.x && cx < group.x + group.w && cy > group.y && cy < group.y + group.h
  // Of two overlapping groups only the smaller can be inside the other.
  return inside && (it.type !== 'group' || area(it) < area(group))
}

/** `ids` plus everything sitting inside any groups among them. */
export function withContents(ids, items) {
  const out = new Set(ids)
  for (const id of ids) {
    if (items[id]?.type !== 'group') continue
    for (const it of Object.values(items)) if (isInside(it, items[id])) out.add(it.id)
  }
  return out
}

/** Top-most item at a point, ignoring those `skip` returns true for. */
export function itemAt({ x, y }, items, skip) {
  return stacked(items)
    .reverse()
    .find((it) => {
      const r = rectOf(it)
      return !skip(it) && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h
    })
}

const GAP = 56 // room for an arrow between cards
/** Lay items out in even columns from their top-left corner: id -> { x, y }. */
export function tidy(items) {
  const { x, y } = boundsOf(items)
  // Read them in rough rows, so the result keeps the order they were in.
  const row = (it) => Math.round((it.y + rectOf(it).h / 2) / 120)
  const sorted = [...items].sort((a, b) => row(a) - row(b) || a.x - b.x)
  const cols = Math.ceil(Math.sqrt(items.length))
  const colW = Math.max(...items.map((it) => it.w)) + GAP
  const bottoms = Array(cols).fill(y)
  const spots = {}
  for (const it of sorted) {
    const c = bottoms.indexOf(Math.min(...bottoms))
    spots[it.id] = { x: x + c * colW, y: bottoms[c] }
    bottoms[c] += rectOf(it).h + GAP
  }
  return spots
}

const FRAME = 24
/** A frame around some items, with room for the group's title. */
export function frameAround(items) {
  const b = boundsOf(items)
  return { x: b.x - FRAME, y: b.y - FRAME - TITLE_H, w: b.w + FRAME * 2, h: b.h + FRAME * 2 + TITLE_H }
}

/** Remove items along with the arrows attached to them. */
export function without(board, ids) {
  const gone = new Set(ids)
  return {
    items: Object.fromEntries(Object.entries(board.items).filter(([id]) => !gone.has(id))),
    links: Object.fromEntries(
      Object.entries(board.links).filter(
        ([id, l]) => !gone.has(id) && !gone.has(l.from) && !gone.has(l.to),
      ),
    ),
  }
}

// ---- Arrows ------------------------------------------------------------------

/**
 * Curve between two rectangles, leaving from the sides that face each other.
 * Returns the SVG path, its midpoint, and { x, y, angle } for each arrowhead.
 */
export function linkCurve(a, b) {
  const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 }
  const cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 }
  const dx = cb.x - ca.x
  const dy = cb.y - ca.y
  const sideways = Math.abs(dx) - (a.w + b.w) / 2 >= Math.abs(dy) - (a.h + b.h) / 2
  const sx = sideways ? Math.sign(dx) || 1 : 0
  const sy = sideways ? 0 : Math.sign(dy) || 1
  const p0 = { x: ca.x + (sx * a.w) / 2, y: ca.y + (sy * a.h) / 2 }
  const p3 = { x: cb.x - (sx * b.w) / 2, y: cb.y - (sy * b.h) / 2 }
  const pull = Math.max(24, Math.abs(sideways ? p3.x - p0.x : p3.y - p0.y) / 2)
  const p1 = { x: p0.x + sx * pull, y: p0.y + sy * pull }
  const p2 = { x: p3.x - sx * pull, y: p3.y - sy * pull }
  const angle = (Math.atan2(sy, sx) * 180) / Math.PI
  return {
    d: `M${p0.x} ${p0.y}C${p1.x} ${p1.y} ${p2.x} ${p2.y} ${p3.x} ${p3.y}`,
    mid: {
      x: (p0.x + 3 * p1.x + 3 * p2.x + p3.x) / 8,
      y: (p0.y + 3 * p1.y + 3 * p2.y + p3.y) / 8,
    },
    end: { ...p3, angle },
    start: { ...p0, angle: angle + 180 },
  }
}

/** Mix a palette color toward white: the paper color of a sticky note. */
export function tint(hex, amount = 0.45) {
  const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return `rgb(${ch.map((c) => Math.round(c + (255 - c) * amount)).join(' ')})`
}
