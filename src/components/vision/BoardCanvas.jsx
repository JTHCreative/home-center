import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import BoardItem from './BoardItem.jsx'
import SelectionBar from './SelectionBar.jsx'
import {
  CalculatorIcon,
  ChevronLeft,
  CloseIcon,
  ConnectIcon,
  ExpandIcon,
  FitIcon,
  GroupIcon,
  HandIcon,
  ImageIcon,
  MinusIcon,
  PencilIcon,
  PlusIcon,
  RedoIcon,
  SelectIcon,
  ShrinkIcon,
  StickyNoteIcon,
  TableIcon,
  UndoIcon,
} from '../Icons.jsx'
import { saveImage } from '../../lib/boardImages.js'
import { COLORS } from '../../lib/colors.js'
import {
  MIN_SIZE,
  boundsOf,
  frameAround,
  isInside,
  itemAt,
  linkCurve,
  newItem,
  rectOf,
  stacked,
  tidy,
  useBoard,
  withContents,
  without,
} from '../../lib/visionBoard.js'

const NONE = []
const MIN_ZOOM = 0.15
const MAX_ZOOM = 3
const clampZoom = (k) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k))
const FIELD = 'input, textarea, button'

const ADD = [
  { type: 'note', label: 'Note', Icon: StickyNoteIcon },
  { type: 'image', label: 'Image', Icon: ImageIcon },
  { type: 'table', label: 'Table', Icon: TableIcon },
  { type: 'calc', label: 'Calculator', Icon: CalculatorIcon },
  { type: 'group', label: 'Group', Icon: GroupIcon },
]
const TOOLS = [
  { id: 'move', label: 'Move', Icon: HandIcon },
  { id: 'select', label: 'Select several', Icon: SelectIcon },
  { id: 'link', label: 'Draw arrows', Icon: ConnectIcon },
]
const HINTS = {
  select: 'Tap cards to pick them, or drag a box around them.',
  link: 'Tap a card, then the card it leads to. Or drag from one to the other.',
}

// The open board: an endless surface you pan and zoom, with cards on it.
// One finger (or the mouse) on empty space pans, two fingers pinch-zoom; tap a
// card to select it, tap again to edit it, drag to move it.
export default function BoardCanvas({ info, onBack, onEditInfo }) {
  const { board, apply, undo, redo, canUndo, canRedo } = useBoard(info.id)
  const [view, setViewState] = useState({ x: 0, y: 0, k: 1 }) // screen = world * k + offset
  const viewRef = useRef(view)
  const setView = useCallback((next) => {
    viewRef.current = typeof next === 'function' ? next(viewRef.current) : next
    setViewState(viewRef.current)
  }, [])
  const [tool, setTool] = useState('move')
  const [picked, setPicked] = useState(NONE) // selected item ids
  const [linkId, setLinkId] = useState(null) // selected arrow
  const [editing, setEditing] = useState(null) // item whose fields take input
  const [linkFrom, setLinkFrom] = useState(null) // first card tapped with the arrow tool
  const [live, setLiveState] = useState(null) // gesture in progress, not saved yet
  const liveRef = useRef(null) // same, readable before the next render
  const setLive = (next) => {
    liveRef.current = next
    setLiveState(next)
  }
  const [full, setFull] = useState(false)
  const [message, setMessage] = useState(null)
  const canvas = useRef(null)
  const fileInput = useRef(null)
  const lastCell = useRef(null) // { id, r, c } — where row/column buttons act
  const placed = useRef(false) // has the first view been chosen?

  // Someone else may delete what's selected here.
  const selected = picked.filter((id) => board.items[id])
  const link = board.links[linkId] || null

  const clearSelection = () => {
    setPicked(NONE)
    setLinkId(null)
    setEditing(null)
    setLinkFrom(null)
  }
  const select = (ids) => {
    clearSelection()
    setPicked(ids)
  }
  const pickTool = (id) => {
    setTool(id)
    setEditing(null)
    setLinkFrom(null)
  }

  // ---- View ------------------------------------------------------------------
  const toWorld = (clientX, clientY) => {
    const r = canvas.current.getBoundingClientRect()
    const { x, y, k } = viewRef.current
    return { x: (clientX - r.left - x) / k, y: (clientY - r.top - y) / k }
  }
  // Zoom by `factor`, keeping the point (px, py) of the canvas still.
  const zoomAt = useCallback(
    (factor, px, py) =>
      setView((v) => {
        const k = clampZoom(v.k * factor)
        return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k }
      }),
    [setView],
  )
  const zoomCenter = (factor) =>
    zoomAt(factor, canvas.current.clientWidth / 2, canvas.current.clientHeight / 2)
  const fit = useCallback(
    (items) => {
      const { clientWidth: w, clientHeight: h } = canvas.current
      const b = boundsOf(Object.values(items))
      if (!b) return setView({ x: 0, y: 0, k: 1 })
      const pad = Math.min(60, w / 12)
      const k = clampZoom(Math.min(1, (w - pad * 2) / b.w, (h - pad * 2) / b.h))
      setView({ k, x: (w - b.w * k) / 2 - b.x * k, y: (h - b.h * k) / 2 - b.y * k })
    },
    [setView],
  )
  // Open showing everything, once the board's cards have arrived.
  useLayoutEffect(() => {
    if (placed.current || !Object.keys(board.items).length) return
    placed.current = true
    fit(board.items)
  }, [board.items, fit])

  useEffect(() => {
    const el = canvas.current
    const onWheel = (e) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey) {
        zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top)
      } else {
        setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }))
      }
    }
    // Not passive, so the page and browser zoom stay put.
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [setView, zoomAt])

  // Browsers scroll a focused field into view; turn that into a pan.
  const onScroll = (e) => {
    const { scrollLeft, scrollTop } = e.currentTarget
    if (!scrollLeft && !scrollTop) return
    e.currentTarget.scrollLeft = 0
    e.currentTarget.scrollTop = 0
    setView((v) => ({ ...v, x: v.x - scrollLeft, y: v.y - scrollTop }))
  }

  // ---- Editing ---------------------------------------------------------------
  const patchItem = useCallback(
    (id, patch, tag) =>
      apply((b) => {
        const it = b.items[id]
        if (!it) return b
        const change = typeof patch === 'function' ? patch(it) : patch
        return { ...b, items: { ...b.items, [id]: { ...it, ...change } } }
      }, tag),
    [apply],
  )
  const patchItems = (ids, patch) =>
    apply((b) => {
      const items = { ...b.items }
      for (const id of ids) if (items[id]) items[id] = { ...items[id], ...patch(items[id]) }
      return { ...b, items }
    })
  const onCell = useCallback((id, r, c) => {
    lastCell.current = { id, r, c }
  }, [])

  // Open a card's fields and put the cursor in the one that was tapped. The
  // render is flushed so focus() still counts as part of the tap, which iPads
  // need before they'll show their keyboard.
  const startEdit = (id, point) => {
    flushSync(() => {
      setPicked([id])
      setLinkId(null)
      setEditing(id)
    })
    const card = canvas.current.querySelector(`[data-item="${id}"]`)
    const under = point && document.elementFromPoint(point.x, point.y)?.closest('input, textarea')
    const field = under && card?.contains(under) ? under : card?.querySelector('input, textarea')
    if (!field || field === document.activeElement) return
    field.focus()
    field.setSelectionRange?.(field.value.length, field.value.length)
  }

  // Middle of what's on screen, nudged so new cards don't cover each other.
  const freeSpot = (w, h) => {
    const r = canvas.current.getBoundingClientRect()
    const mid = toWorld(r.left + r.width / 2, r.top + r.height / 2)
    const spot = { x: Math.round(mid.x - w / 2), y: Math.round(mid.y - h / 2) }
    const taken = Object.values(board.items)
    while (taken.some((it) => Math.abs(it.x - spot.x) < 12 && Math.abs(it.y - spot.y) < 12)) {
      spot.x += 28
      spot.y += 28
    }
    return spot
  }
  const addItems = (items) => {
    placed.current = true
    apply((b) => {
      const top = Math.max(0, ...Object.values(b.items).map((it) => it.z))
      const added = items.map((it, i) => [it.id, { ...it, z: top + 1 + i }])
      return { ...b, items: { ...b.items, ...Object.fromEntries(added) } }
    })
  }
  const add = (type, props) => {
    const item = newItem(type, props)
    const { w, h } = rectOf(item)
    Object.assign(item, freeSpot(w, h), props)
    flushSync(() => {
      addItems([item])
      setTool('move')
    })
    startEdit(item.id)
  }

  const addImages = async (files, at) => {
    const images = [...files].filter((f) => f.type.startsWith('image/'))
    if (!images.length) return setMessage('Only image files can be added here.')
    setMessage(images.length > 1 ? `Adding ${images.length} images…` : 'Adding image…')
    const spot = at || freeSpot(320, 240)
    const added = []
    let failed = 0
    let x = spot.x
    for (const file of images) {
      try {
        const { imgId, w, h } = await saveImage(file)
        const scale = Math.min(1, 320 / w, 320 / h)
        const item = newItem('image', {
          imgId,
          caption: '',
          x: Math.round(x),
          y: Math.round(spot.y),
          w: Math.max(80, Math.round(w * scale)),
          h: Math.max(50, Math.round(h * scale)),
        })
        x += item.w + 24
        added.push(item)
      } catch {
        failed++
      }
    }
    if (added.length) {
      addItems(added)
      setTool('move')
      select(added.map((it) => it.id))
    }
    setMessage(failed ? `Couldn't read ${failed === 1 ? 'an image' : `${failed} images`}. Try a JPEG or PNG.` : null)
  }
  useEffect(() => {
    if (!message || message.startsWith('Adding')) return
    const t = setTimeout(() => setMessage(null), 5000)
    return () => clearTimeout(t)
  }, [message])

  const connect = (from, to) => {
    const same = Object.values(board.links).find((l) => l.from === from && l.to === to)
    const id = same?.id || crypto.randomUUID()
    if (!same) {
      const made = { id, from, to, label: '', color: board.items[from].color || COLORS[2], heads: 'end' }
      apply((b) => ({ ...b, links: { ...b.links, [id]: made } }))
    }
    clearSelection()
    setLinkId(id)
  }

  const groupSelection = () => {
    const items = selected.map((id) => board.items[id])
    add('group', items.length ? frameAround(items) : undefined)
  }
  const duplicate = () => {
    const ids = withContents(selected, board.items)
    const copies = Object.fromEntries([...ids].map((id) => [id, crypto.randomUUID()]))
    apply((b) => {
      const top = Math.max(0, ...Object.values(b.items).map((it) => it.z))
      const items = { ...b.items }
      const links = { ...b.links }
      for (const id of ids) {
        const it = b.items[id]
        items[copies[id]] = { ...it, id: copies[id], x: it.x + 32, y: it.y + 32, z: top + it.z + 1 }
      }
      for (const l of Object.values(b.links)) {
        if (!ids.has(l.from) || !ids.has(l.to)) continue
        const id = crypto.randomUUID()
        links[id] = { ...l, id, from: copies[l.from], to: copies[l.to] }
      }
      return { items, links }
    })
    select(selected.map((id) => copies[id]))
  }
  const tidySelection = () => {
    const only = selected.length === 1 ? board.items[selected[0]] : null
    if (only?.type === 'group') {
      // Tidy what's in the group, then fit its frame around the result.
      const inside = Object.values(board.items).filter((it) => isInside(it, only))
      if (!inside.length) return
      return moveAll(tidy(inside), (items) => {
        items[only.id] = { ...only, ...frameAround(inside.map((it) => items[it.id])) }
      })
    }
    moveAll(tidy(selected.map((id) => board.items[id])))
  }
  // Move items to new spots; a moved group brings its contents.
  const moveAll = (spots, after) =>
    apply((b) => {
      const items = { ...b.items }
      const done = new Set(Object.keys(spots))
      for (const [id, spot] of Object.entries(spots)) {
        const it = b.items[id]
        for (const inner of withContents([id], b.items)) {
          if (inner !== id && done.has(inner)) continue
          done.add(inner)
          const o = b.items[inner]
          items[inner] = { ...o, x: o.x + spot.x - it.x, y: o.y + spot.y - it.y }
        }
      }
      after?.(items)
      return { ...b, items }
    })
  const restack = (toFront) =>
    apply((b) => {
      const items = { ...b.items }
      const zs = Object.values(items).map((it) => it.z)
      let z = toFront ? Math.max(...zs) + 1 : Math.min(...zs) - selected.length
      for (const it of stacked(items)) {
        if (selected.includes(it.id)) items[it.id] = { ...it, z: z++ }
      }
      return { ...b, items }
    })
  const removeSelection = ({ keepContents } = {}) => {
    const ids = link
      ? [link.id]
      : keepContents
        ? selected
        : [...withContents(selected, board.items)]
    apply((b) => without(b, ids))
    clearSelection()
  }

  // ---- Gestures --------------------------------------------------------------
  const pointers = useRef(new Map())
  const gesture = useRef(null)
  const dragged = useRef(false) // the last press was a drag, so ignore its click

  const pinchState = () => {
    const [a, b] = [...pointers.current.values()]
    const r = canvas.current.getBoundingClientRect()
    return {
      dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      x: (a.x + b.x) / 2 - r.left,
      y: (a.y + b.y) / 2 - r.top,
    }
  }

  const onPointerDown = (e) => {
    if (e.button > 1) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 1) dragged.current = false
    if (pointers.current.size === 2) {
      setLive(null)
      dragged.current = true
      gesture.current = { type: 'pinch', ...pinchState(), view: viewRef.current }
      return
    }
    if (pointers.current.size > 2) return
    gesture.current = null
    if (e.target.closest(FIELD)) return

    const id = e.target.closest('[data-item]')?.dataset.item
    const handle = e.target.closest('[data-handle]')?.dataset.handle
    const item = board.items[id]
    const start = { sx: e.clientX, sy: e.clientY, id, at: toWorld(e.clientX, e.clientY) }
    const boxing = tool === 'select' || e.shiftKey
    // A group's inside is mostly empty space, so a box can be drawn there.
    const onSpace = !item || (boxing && item.type === 'group' && !selected.includes(id))

    if (e.button === 1) gesture.current = { type: 'pan', ...start, view: viewRef.current }
    else if (handle === 'resize') gesture.current = { type: 'resize', ...start }
    else if (handle === 'link' || (tool === 'link' && item)) gesture.current = { type: 'link', ...start }
    else if (!onSpace) gesture.current = { type: 'move', ...start }
    else if (boxing) gesture.current = { type: 'box', ...start }
    else gesture.current = { type: 'pan', ...start, view: viewRef.current }
  }

  const onPointerMove = (e) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const g = gesture.current
    if (!g) return
    if (g.type === 'pinch') {
      if (pointers.current.size < 2) return
      const now = pinchState()
      const k = clampZoom((g.view.k * now.dist) / g.dist)
      setView({
        k,
        x: now.x - ((g.x - g.view.x) * k) / g.view.k,
        y: now.y - ((g.y - g.view.y) * k) / g.view.k,
      })
      return
    }
    const mx = e.clientX - g.sx
    const my = e.clientY - g.sy
    if (!g.moved) {
      if (Math.hypot(mx, my) < 6) return
      g.moved = true
      dragged.current = true
      if (g.type === 'move') {
        // Dragging an unselected card selects it and moves just that one.
        const ids = selected.includes(g.id) ? selected : [g.id]
        if (ids !== selected) select(ids)
        g.ids = withContents(ids, board.items)
      }
    }
    const { k } = viewRef.current
    const dx = mx / k
    const dy = my / k
    const at = toWorld(e.clientX, e.clientY)
    if (g.type === 'pan') {
      setView({ ...g.view, x: g.view.x + mx, y: g.view.y + my })
    } else if (g.type === 'move') {
      setLive({ type: 'move', ids: g.ids, dx, dy })
    } else if (g.type === 'resize') {
      setLive({ type: 'resize', id: g.id, size: resized(board.items[g.id], dx, dy) })
    } else if (g.type === 'link') {
      setLive({ type: 'link', from: g.id, at, over: linkTarget(g.id, at)?.id })
    } else if (g.type === 'box') {
      setLive({
        type: 'box',
        x: Math.min(g.at.x, at.x),
        y: Math.min(g.at.y, at.y),
        w: Math.abs(at.x - g.at.x),
        h: Math.abs(at.y - g.at.y),
      })
    }
  }

  const onPointerEnd = (e) => {
    if (!pointers.current.delete(e.pointerId)) return
    const g = gesture.current
    const live = liveRef.current
    gesture.current = null
    setLive(null)
    if (!g?.moved || !live || e.type === 'pointercancel') return
    if (live.type === 'move') {
      patchItems(live.ids, (it) => ({ x: Math.round(it.x + live.dx), y: Math.round(it.y + live.dy) }))
    } else if (live.type === 'resize') {
      if (board.items[live.id]) patchItem(live.id, live.size)
    } else if (live.type === 'link') {
      if (live.over && board.items[live.from]) connect(live.from, live.over)
    } else if (live.type === 'box') {
      const hit = Object.values(board.items).filter((it) => {
        const r = rectOf(it)
        // Groups must be boxed in completely; cards only touched.
        return it.type === 'group'
          ? r.x >= live.x && r.y >= live.y && r.x + r.w <= live.x + live.w && r.y + r.h <= live.y + live.h
          : r.x < live.x + live.w && r.x + r.w > live.x && r.y < live.y + live.h && r.y + r.h > live.y
      })
      const ids = hit.map((it) => it.id)
      select([...new Set([...selected, ...ids])])
    }
  }

  // Where an arrow from `from` would land: not on itself or a group it's in.
  const linkTarget = (from, at) =>
    itemAt(
      at,
      board.items,
      (it) => it.id === from || (it.type === 'group' && isInside(board.items[from], it)),
    )

  const onClick = (e) => {
    if (dragged.current) {
      dragged.current = false
      return
    }
    if (e.target.closest(FIELD)) return
    const id = e.target.closest('[data-item]')?.dataset.item
    const arrow = e.target.closest('[data-link]')?.dataset.link
    if (tool === 'link' && id) {
      if (linkFrom && linkFrom !== id && board.items[linkFrom]) return connect(linkFrom, id)
      return setLinkFrom(linkFrom === id ? null : id)
    }
    if (id && (tool === 'select' || e.shiftKey)) {
      return select(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
    }
    if (id) {
      if (selected.length === 1 && selected[0] === id) return startEdit(id, { x: e.clientX, y: e.clientY })
      return select([id])
    }
    clearSelection()
    if (arrow) setLinkId(arrow)
  }

  // Moves and releases are followed on the window so a drag can leave the canvas.
  const handlers = useRef({})
  handlers.current = { onPointerMove, onPointerEnd }
  useEffect(() => {
    const move = (e) => handlers.current.onPointerMove(e)
    const end = (e) => handlers.current.onPointerEnd(e)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
  }, [])

  // ---- Keyboard and clipboard ------------------------------------------------
  const onKeyDown = (e) => {
    // A dialog over the board (rename, alarm…) has the keyboard to itself.
    if (document.querySelector('[role="alertdialog"], .fixed.inset-0.bg-black\\/70')) return
    if (e.target.closest?.('input, textarea')) {
      if (e.key === 'Escape') {
        e.target.blur()
        setEditing(null)
      }
      return
    }
    const cmd = e.ctrlKey || e.metaKey
    const key = e.key.toLowerCase()
    if (cmd && (key === 'y' || (key === 'z' && e.shiftKey))) redo()
    else if (cmd && key === 'z') undo()
    else if (cmd && key === 'a') select(Object.keys(board.items))
    else if (cmd && key === 'd' && selected.length) duplicate()
    else if ((key === 'delete' || key === 'backspace') && (selected.length || link)) removeSelection()
    else if (key === 'escape') {
      if (selected.length || link || linkFrom) clearSelection()
      else if (tool !== 'move') pickTool('move')
      else if (full) setFull(false)
      else return
    } else return
    e.preventDefault()
  }
  const onPaste = (e) => {
    if (e.target.closest?.('input, textarea')) return
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))
    const text = e.clipboardData.getData('text/plain').trim()
    if (files.length) addImages(files)
    else if (text) add('note', { text })
    else return
    e.preventDefault()
  }
  const keys = useRef({})
  keys.current = { onKeyDown, onPaste }
  useEffect(() => {
    const down = (e) => keys.current.onKeyDown(e)
    const paste = (e) => keys.current.onPaste(e)
    window.addEventListener('keydown', down)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('paste', paste)
    }
  }, [])

  // ---- Drawing ---------------------------------------------------------------
  // Items as they look mid-gesture.
  const shown = useMemo(() => {
    if (live?.type === 'move') {
      const items = { ...board.items }
      for (const id of live.ids) {
        const it = items[id]
        if (it) items[id] = { ...it, x: it.x + live.dx, y: it.y + live.dy }
      }
      return items
    }
    if (live?.type === 'resize' && board.items[live.id]) {
      return { ...board.items, [live.id]: { ...board.items[live.id], ...live.size } }
    }
    return board.items
  }, [board.items, live])
  const order = useMemo(() => stacked(shown), [shown])
  const groups = order.filter((it) => it.type === 'group')
  const cards = order.filter((it) => it.type !== 'group')
  const links = Object.values(board.links).filter((l) => shown[l.from] && shown[l.to])
  const curves = links.map((l) => ({ l, ...linkCurve(rectOf(shown[l.from]), rectOf(shown[l.to])) }))
  const target = live?.type === 'link' ? shown[live.over] : null
  const drawing =
    live?.type === 'link' && shown[live.from]
      ? linkCurve(rectOf(shown[live.from]), target ? rectOf(target) : { ...live.at, w: 0, h: 0 })
      : null

  const renderItem = (it) => (
    <BoardItem
      key={it.id}
      item={it}
      selected={selected.includes(it.id) || linkFrom === it.id || live?.over === it.id}
      editing={editing === it.id}
      handles={selected.length === 1 && selected[0] === it.id && tool === 'move'}
      onChange={patchItem}
      onCell={onCell}
    />
  )
  const empty = !order.length

  return (
    <div
      className={
        full
          ? 'fixed inset-0 z-50 flex flex-col bg-bg p-3'
          : 'flex h-full min-h-[26rem] flex-col'
      }
    >
      {/* Top bar: board name, things to add, tools */}
      <div className="mb-3 flex flex-shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to all boards"
          className="rounded-xl bg-white/5 p-2.5 text-gray-300 active:scale-95"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={onEditInfo}
          title="Rename or recolor this board"
          className="flex min-w-0 max-w-[16rem] items-center gap-2.5 rounded-xl px-1 py-2 active:scale-95"
        >
          <span className="h-3 w-3 flex-shrink-0 rounded-full" style={{ backgroundColor: info.color }} />
          <span className="truncate text-lg font-bold text-white">{info.title}</span>
          <PencilIcon className="h-4 w-4 flex-shrink-0 text-gray-500" />
        </button>
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-surface p-1">
          {ADD.map(({ type, label, Icon }) => (
            <button
              key={type}
              type="button"
              aria-label={`Add ${label.toLowerCase()}`}
              onClick={() =>
                type === 'image' ? fileInput.current.click() : type === 'group' ? groupSelection() : add(type)
              }
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-gray-200 hover:bg-white/5 active:scale-95"
            >
              <Icon className="h-5 w-5 text-accent" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 rounded-xl border border-border bg-surface p-1" role="group" aria-label="Tool">
          {TOOLS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => pickTool(id)}
              aria-pressed={tool === id}
              aria-label={label}
              title={label}
              className={`rounded-lg p-2 active:scale-95 ${tool === id ? 'bg-accent/15 text-white shadow-glow' : 'text-gray-400'}`}
            >
              <Icon className="h-5 w-5" />
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1">
          <IconButton label="Undo" onClick={undo} disabled={!canUndo} Icon={UndoIcon} />
          <IconButton label="Redo" onClick={redo} disabled={!canRedo} Icon={RedoIcon} />
          <IconButton
            label={full ? 'Exit full screen' : 'Full screen'}
            onClick={() => setFull(!full)}
            Icon={full ? ShrinkIcon : ExpandIcon}
          />
        </div>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        aria-label="Choose images"
        onChange={(e) => {
          // Copy first: clearing the input empties its live file list.
          const files = [...e.target.files]
          e.target.value = '' // so the same file can be picked again
          if (files.length) addImages(files)
        }}
      />

      <div className="relative min-h-0 flex-1">
        <div
          ref={canvas}
          data-testid="board-canvas"
          onPointerDown={onPointerDown}
          onClick={onClick}
          onScroll={onScroll}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            if (e.dataTransfer.files.length) addImages(e.dataTransfer.files, toWorld(e.clientX, e.clientY))
          }}
          className={`absolute inset-0 overflow-hidden rounded-2xl border border-border bg-bg ${tool === 'move' ? 'cursor-grab' : 'cursor-crosshair'}`}
          style={{
            touchAction: 'none',
            backgroundImage: 'radial-gradient(rgb(var(--c-border)) 1.5px, transparent 1.5px)',
            backgroundSize: `${28 * view.k}px ${28 * view.k}px`,
            backgroundPosition: `${view.x}px ${view.y}px`,
          }}
        >
          <div
            className="absolute left-0 top-0 h-0 w-0"
            // --ik undoes the zoom for handles and outlines.
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, transformOrigin: '0 0', '--ik': 1 / view.k }}
          >
            {groups.map(renderItem)}
            <svg className="absolute left-0 top-0 h-px w-px overflow-visible" fill="none">
              {curves.map(({ l, d, start, end }) => (
                <g key={l.id} data-link={l.id} className="cursor-pointer">
                  {/* Wide invisible line so the arrow is easy to tap. */}
                  <path d={d} stroke="transparent" strokeWidth={24 / view.k} pointerEvents="stroke" />
                  {link?.id === l.id && <path d={d} stroke="rgb(var(--c-accent) / 0.45)" strokeWidth={10} />}
                  <Arrow d={d} color={l.color} start={l.heads === 'both' && start} end={l.heads !== 'none' && end} />
                </g>
              ))}
              {drawing && <Arrow d={drawing.d} color="rgb(var(--c-accent))" end={drawing.end} dashed />}
            </svg>
            {cards.map(renderItem)}
            {curves.map(
              ({ l, mid }) =>
                l.label && (
                  <span
                    key={l.id}
                    data-link={l.id}
                    className="absolute max-w-[14rem] cursor-pointer truncate rounded-full border bg-surface px-3 py-1 text-sm font-semibold text-white"
                    style={{ left: mid.x, top: mid.y, transform: 'translate(-50%, -50%)', width: 'max-content', borderColor: l.color }}
                  >
                    {l.label}
                  </span>
                ),
            )}
            {live?.type === 'box' && (
              <div
                className="absolute border-accent bg-accent/10"
                style={{ left: live.x, top: live.y, width: live.w, height: live.h, borderWidth: 1.5 / view.k }}
              />
            )}
          </div>
        </div>

        {empty && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="text-lg font-bold text-white">A blank board, ready for ideas</p>
            <p className="max-w-md text-sm text-gray-400">
              Add a note, image, table or calculator from the bar above. You can also drop or paste
              pictures right here.
            </p>
          </div>
        )}

        {/* What you can do with the selection, or how the current tool works. */}
        <div className="pointer-events-none absolute inset-x-2 top-2 flex justify-center">
          {selected.length || link ? (
            <SelectionBar
              key={link?.id || 'items'}
              items={selected.map((id) => board.items[id])}
              link={link}
              onPatchLink={(patch, tag) =>
                apply(
                  (b) =>
                    b.links[linkId]
                      ? { ...b, links: { ...b.links, [linkId]: { ...b.links[linkId], ...patch } } }
                      : b,
                  tag,
                )
              }
              onPatchItems={(patch) => patchItems(selected, patch)}
              cellOf={(id) => (lastCell.current?.id === id ? lastCell.current : null)}
              onEdit={() => startEdit(selected[0])}
              onLink={() => {
                const from = selected[0]
                clearSelection()
                setTool('link')
                setLinkFrom(from)
              }}
              onGroup={groupSelection}
              onTidy={tidySelection}
              onDuplicate={duplicate}
              onRestack={restack}
              onRemove={removeSelection}
              onClose={clearSelection}
            />
          ) : (
            HINTS[tool] && (
              <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-border bg-surface py-1.5 pl-4 pr-1.5 text-sm text-gray-300 shadow-lg">
                {linkFrom ? 'Now tap the card it leads to.' : HINTS[tool]}
                <IconButton label="Done" onClick={() => pickTool('move')} Icon={CloseIcon} small />
              </div>
            )
          )}
        </div>

        {message && (
          <div role="status" className="absolute bottom-4 left-4 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-gray-200 shadow-lg">
            {message}
          </div>
        )}
        <div className="absolute bottom-3 right-3 flex items-center gap-1 rounded-xl border border-border bg-surface p-1 shadow-lg">
          <IconButton label="Zoom out" onClick={() => zoomCenter(1 / 1.25)} Icon={MinusIcon} small />
          <button
            type="button"
            onClick={() => zoomCenter(1 / view.k)}
            title="Back to 100%"
            className="w-12 text-center font-mono text-xs text-gray-400 active:scale-95"
          >
            {Math.round(view.k * 100)}%
          </button>
          <IconButton label="Zoom in" onClick={() => zoomCenter(1.25)} Icon={PlusIcon} small />
          <IconButton label="Show everything" onClick={() => fit(board.items)} Icon={FitIcon} small />
        </div>
      </div>
    </div>
  )
}

function resized(it, dx, dy) {
  const min = MIN_SIZE[it.type]
  const w = Math.round(Math.max(min.w, it.w + dx))
  if (it.type === 'image') {
    // Pictures keep their shape; follow whichever direction was dragged more.
    const scale = Math.max(min.w / it.w, min.h / it.h, (it.w + dx) / it.w, (it.h + dy) / it.h)
    return { w: Math.round(it.w * scale), h: Math.round(it.h * scale) }
  }
  if (!min.h) return { w } // as tall as its content
  return { w, h: Math.round(Math.max(min.h, it.h + dy)) }
}

function Arrow({ d, color, start, end, dashed }) {
  return (
    <>
      <path d={d} stroke={color} strokeWidth={3} strokeLinecap="round" strokeDasharray={dashed ? '8 8' : undefined} />
      {[start, end].map(
        (p, i) =>
          p && (
            <path
              key={i}
              d="M-13 -7L0 0L-13 7"
              stroke={color}
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              transform={`translate(${p.x} ${p.y}) rotate(${p.angle})`}
            />
          ),
      )}
    </>
  )
}

export function IconButton({ label, Icon, small, className = '', ...rest }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`rounded-lg text-gray-300 active:scale-95 active:bg-white/5 disabled:opacity-30 ${small ? 'p-2' : 'p-2.5'} ${className}`}
      {...rest}
    >
      <Icon className="h-5 w-5" />
    </button>
  )
}
