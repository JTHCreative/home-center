import { useRef, useState } from 'react'

const HOLD_MS = 500
const MOVE_PX = 8

// Press and hold an entry to start selecting, then tap others to add or remove
// them. Spread `selectProps(id)` on each entry's wrapper: while selecting, taps
// anywhere in it (buttons included) only toggle it.
export function useMultiSelect() {
  const [selected, setSelected] = useState(null) // Set of ids, or null when off
  const press = useRef(null) // { timer, x, y }
  const swallowClick = useRef(false) // the click that ends the hold itself

  const cancel = () => {
    clearTimeout(press.current?.timer)
    press.current = null
  }
  const toggle = (id) =>
    setSelected((ids) => {
      const next = new Set(ids)
      if (!next.delete(id)) next.add(id)
      return next
    })

  return {
    selecting: selected != null,
    isSelected: (id) => Boolean(selected?.has(id)),
    stop: () => setSelected(null),
    selectProps: (id) => ({
      onPointerDown: (e) => {
        swallowClick.current = false
        if (selected || e.button > 0) return
        cancel()
        const timer = setTimeout(() => {
          press.current = null
          swallowClick.current = true
          setSelected(new Set([id]))
        }, HOLD_MS)
        press.current = { timer, x: e.clientX, y: e.clientY }
      },
      onPointerMove: (e) => {
        const p = press.current
        if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_PX) cancel()
      },
      onPointerUp: cancel,
      onPointerLeave: cancel,
      onPointerCancel: cancel, // the page started scrolling
      onContextMenu: (e) => e.preventDefault(), // a hold's own menu on touch screens
      onClickCapture: (e) => {
        if (swallowClick.current || selected) {
          e.preventDefault()
          e.stopPropagation()
          if (!swallowClick.current) toggle(id)
          swallowClick.current = false
        }
      },
      style: { WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' },
    }),
  }
}
