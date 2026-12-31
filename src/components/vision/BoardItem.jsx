import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useBoardImage } from '../../lib/boardImages.js'
import { columnName, evalLines, evalTable, formatNumber } from '../../lib/calc.js'
import { CALC_PAD, LINE_H, ROW_H, TITLE_H, rectOf, tint } from '../../lib/visionBoard.js'

const INK = '#1E2126' // dark text on sticky-note paper, in every theme
const NOTE_FONT = { s: 14, m: 18, l: 28 }

// Text field value that's saved shortly after typing pauses (and when leaving
// the field) rather than on every key press.
function useDraft(value, save) {
  const [draft, setDraft] = useState(null)
  const pending = useRef(null)
  const timer = useRef()
  const saveRef = useRef(save)
  saveRef.current = save

  const flush = () => {
    clearTimeout(timer.current)
    if (pending.current === null) return
    const text = pending.current
    pending.current = null
    saveRef.current(text)
  }
  useEffect(() => flush, [])

  return {
    value: draft ?? value,
    onChange: (e) => {
      setDraft(e.target.value)
      pending.current = e.target.value
      clearTimeout(timer.current)
      timer.current = setTimeout(flush, 400)
    },
    onBlur: () => {
      flush()
      setDraft(null)
    },
  }
}

// One card on the board. Its fields only take taps while `editing`; otherwise
// the whole card is a drag handle (BoardCanvas handles the gestures).
// `onChange(id, patch, tag)` saves; same-tag changes in a row undo as one.
function BoardItem({ item, selected, editing, handles, onChange, onCell }) {
  const { x, y, w, h } = rectOf(item)
  const Body = BODIES[item.type]
  const ring = selected ? '0 0 0 calc(2.5px * var(--ik)) rgb(var(--c-accent))' : ''
  const shadow = item.type === 'group' ? '' : '0 6px 18px rgb(0 0 0 / 0.35)'
  return (
    <div
      data-item={item.id}
      data-type={item.type}
      className={`absolute rounded-xl ${editing ? '' : 'cursor-grab [&_input]:pointer-events-none [&_textarea]:pointer-events-none'}`}
      style={{ left: x, top: y, width: w, height: h, boxShadow: [ring, shadow].filter(Boolean).join(', ') }}
    >
      <Body item={item} selected={selected} editing={editing} onChange={onChange} onCell={onCell} />
      {handles && (
        <>
          {LINK_DOTS.map(([left, top]) => (
            <span
              key={`${left}${top}`}
              data-handle="link"
              title="Drag to another card to link them"
              className="absolute flex cursor-crosshair items-center justify-center"
              style={{ left, top, width: 'calc(32px * var(--ik))', height: 'calc(32px * var(--ik))', transform: 'translate(-50%, -50%)' }}
            >
              <span
                className="h-[45%] w-[45%] rounded-full border-accent bg-bg"
                style={{ borderWidth: 'calc(2.5px * var(--ik))' }}
              />
            </span>
          ))}
          <span
            data-handle="resize"
            title="Drag to resize"
            className="absolute flex cursor-nwse-resize items-center justify-center"
            style={{ left: '100%', top: '100%', width: 'calc(40px * var(--ik))', height: 'calc(40px * var(--ik))', transform: 'translate(-50%, -50%)' }}
          >
            <span className="h-[45%] w-[45%] rounded-md bg-accent" />
          </span>
        </>
      )}
    </div>
  )
}
export default memo(BoardItem)

const LINK_DOTS = [['50%', 0], ['100%', '50%'], ['50%', '100%'], [0, '50%']]

function TitleField({ item, onChange, placeholder, style }) {
  const field = useDraft(item.title, (title) => onChange(item.id, { title }, `title:${item.id}`))
  return (
    <input
      {...field}
      placeholder={placeholder}
      aria-label={placeholder}
      className="min-w-0 flex-1 bg-transparent text-base font-bold outline-none placeholder:text-gray-500"
      style={style}
    />
  )
}

function Note({ item, onChange }) {
  const ref = useRef(null)
  const save = (text) => {
    // Grow the note when its text no longer fits.
    const need = ref.current ? ref.current.scrollHeight : 0
    onChange(item.id, need > item.h ? { text, h: need } : { text }, `text:${item.id}`)
  }
  const field = useDraft(item.text, save)
  return (
    <textarea
      ref={ref}
      {...field}
      placeholder="Write something…"
      aria-label="Note text"
      className="no-scrollbar block h-full w-full resize-none rounded-xl p-4 font-medium leading-snug outline-none placeholder:text-black/40"
      style={{ backgroundColor: tint(item.color), color: INK, fontSize: NOTE_FONT[item.size] || NOTE_FONT.m }}
    />
  )
}

function Picture({ item, editing, onChange }) {
  const src = useBoardImage(item.imgId)
  const caption = useDraft(item.caption || '', (text) =>
    onChange(item.id, { caption: text }, `caption:${item.id}`),
  )
  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl bg-surface">
      {src ? (
        <img src={src} alt={item.caption || ''} draggable={false} className="h-full w-full object-cover" />
      ) : (
        <div className="flex h-full items-center justify-center text-sm text-gray-500">Loading…</div>
      )}
      {(editing || item.caption) && (
        <input
          {...caption}
          placeholder="Caption"
          aria-label="Caption"
          className="absolute inset-x-0 bottom-0 w-full bg-black/60 px-3 py-2 text-center text-sm font-semibold text-white outline-none placeholder:text-gray-400"
        />
      )}
    </div>
  )
}

function Table({ item, editing, onChange, onCell }) {
  const { rows, totals } = useMemo(() => evalTable(item.cells), [item.cells])
  const cols = { gridTemplateColumns: `${editing ? '28px ' : ''}repeat(${item.cells[0].length}, minmax(0, 1fr))` }

  // Enter moves down a cell, like a spreadsheet.
  const onKeyDown = (e, r, c) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const below = e.currentTarget.closest('[data-item]').querySelector(`[data-cell="${r + 1},${c}"]`)
    if (below) below.focus()
    else e.currentTarget.blur()
  }
  return (
    <div className="h-full overflow-hidden rounded-xl border bg-surface" style={{ borderColor: item.color }}>
      <div className="flex items-center gap-2 px-3" style={{ height: TITLE_H, backgroundColor: `${item.color}33` }}>
        <TitleField item={item} onChange={onChange} placeholder="Table" style={{ color: item.color }} />
        {editing && <span className="flex-shrink-0 text-xs text-gray-400">e.g. =B2*3 or =SUM(B2:B4)</span>}
      </div>
      {item.cells.map((row, r) => (
        <div key={r} className="grid border-t border-border" style={{ ...cols, height: ROW_H }}>
          {editing && (
            <span className="flex items-center justify-center bg-bg/60 font-mono text-[11px] text-gray-500">{r + 1}</span>
          )}
          {row.map((raw, c) => (
            <Cell
              key={c}
              raw={raw}
              result={rows[r][c]}
              header={r === 0}
              // While editing, blank cells show their name so formulas can refer to them.
              placeholder={editing ? `${columnName(c)}${r + 1}` : ''}
              name={`${r},${c}`}
              onFocus={() => onCell(item.id, r, c)}
              onKeyDown={(e) => onKeyDown(e, r, c)}
              onSave={(text) =>
                onChange(
                  item.id,
                  (it) => ({
                    cells: it.cells.map((line, y) =>
                      y === r ? line.map((old, x) => (x === c ? text : old)) : line,
                    ),
                  }),
                  `cell:${item.id}:${r}:${c}`,
                )
              }
            />
          ))}
        </div>
      ))}
      {item.totals && (
        <div className="grid border-t-2 font-mono text-sm font-bold text-white" style={{ ...cols, height: ROW_H, borderColor: item.color }}>
          {editing && <span className="bg-bg/60" />}
          {totals.map((t, c) => (
            <span key={c} className={`flex items-center truncate px-2.5 ${t ? 'justify-end' : 'font-sans text-gray-400'}`}>
              {t ? formatNumber(t.num, t.money) : c === 0 ? 'Total' : ''}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function Cell({ raw, result, header, placeholder, name, onFocus, onKeyDown, onSave }) {
  const [focused, setFocused] = useState(false)
  const field = useDraft(raw, onSave)
  const number = result.num !== null
  return (
    <input
      {...field}
      value={focused ? field.value : result.text}
      data-cell={name}
      aria-label={`Cell ${name}`}
      placeholder={placeholder}
      title={result.error ? 'This formula can’t be worked out' : undefined}
      onFocus={() => {
        setFocused(true)
        onFocus()
      }}
      onBlur={() => {
        setFocused(false)
        field.onBlur()
      }}
      onKeyDown={onKeyDown}
      className={[
        'min-w-0 border-r border-border bg-transparent px-2.5 text-sm outline-none last:border-r-0 placeholder:text-gray-600 focus:bg-accent/15',
        header ? 'font-bold text-white' : 'text-gray-200',
        number && !focused ? 'text-right font-mono' : '',
        result.error && !focused ? '!text-loss' : '',
      ].join(' ')}
    />
  )
}

function Calculator({ item, onChange }) {
  const field = useDraft(item.text, (text) => onChange(item.id, { text }, `text:${item.id}`))
  const results = useMemo(() => evalLines(field.value), [field.value])
  const lines = Math.max(3, field.value.split('\n').length)
  return (
    <div className="flex h-full flex-col rounded-xl border bg-surface" style={{ borderColor: item.color, minHeight: TITLE_H + CALC_PAD * 2 + lines * LINE_H + 2 }}>
      <div className="flex flex-shrink-0 items-center rounded-t-xl px-3" style={{ height: TITLE_H, backgroundColor: `${item.color}33` }}>
        <TitleField item={item} onChange={onChange} placeholder="Calculator" style={{ color: item.color }} />
      </div>
      <div className="flex flex-1 rounded-b-xl bg-surface text-sm" style={{ padding: `${CALC_PAD}px 0`, lineHeight: `${LINE_H}px` }}>
        <textarea
          {...field}
          wrap="off"
          spellCheck={false}
          placeholder={'Flights = $400 x 2\nHotel = $180 x 5\nTotal = total'}
          aria-label="Calculations"
          className="no-scrollbar block min-w-0 flex-1 resize-none overflow-x-auto overflow-y-hidden bg-transparent px-3 text-gray-200 outline-none placeholder:text-gray-600"
          style={{ height: lines * LINE_H }}
        />
        <div className="flex-shrink-0 border-l border-border px-3 text-right font-mono font-semibold" style={{ color: item.color }}>
          {results.map((v, i) => (
            <div key={i} style={{ height: LINE_H }}>
              {v ? formatNumber(v.num, v.money) : ''}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function Group({ item, onChange }) {
  return (
    <div className="h-full rounded-xl border-2 border-dashed" style={{ borderColor: `${item.color}aa`, backgroundColor: `${item.color}1f` }}>
      <div className="flex items-center px-4" style={{ height: TITLE_H }}>
        <TitleField item={item} onChange={onChange} placeholder="Group name" style={{ color: item.color }} />
      </div>
    </div>
  )
}

const BODIES = { note: Note, image: Picture, table: Table, calc: Calculator, group: Group }
