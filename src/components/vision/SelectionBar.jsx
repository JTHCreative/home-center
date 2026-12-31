import { useState } from 'react'
import {
  ArrowBothIcon,
  ArrowRightIcon,
  CloseIcon,
  ConnectIcon,
  CopyIcon,
  GridIcon,
  GroupIcon,
  MinusIcon,
  PencilIcon,
  ToBackIcon,
  ToFrontIcon,
  TrashIcon,
  UngroupIcon,
} from '../Icons.jsx'
import { COLORS } from '../../lib/colors.js'
import { insertColumn, insertRow, removeColumn, removeRow } from '../../lib/calc.js'

const HEADS = [
  { id: 'end', label: 'One-way arrow', Icon: ArrowRightIcon },
  { id: 'both', label: 'Two-way arrow', Icon: ArrowBothIcon },
  { id: 'none', label: 'Plain line', Icon: MinusIcon },
]
const SIZES = ['s', 'm', 'l']

// Floating bar for whatever is selected on the board: one card, several, or an
// arrow. On narrow screens it scrolls sideways, with Delete always in view.
export default function SelectionBar({
  items,
  link,
  onPatchLink,
  onPatchItems,
  cellOf,
  onEdit,
  onLink,
  onGroup,
  onTidy,
  onDuplicate,
  onRestack,
  onRemove,
  onClose,
}) {
  const [colors, setColors] = useState(false)
  const one = items.length === 1 ? items[0] : null
  const color = link ? link.color : items.find((it) => it.color)?.color
  const setColor = (c) => {
    if (link) onPatchLink({ color: c })
    else onPatchItems((it) => (it.type === 'image' ? {} : { color: c }))
    setColors(false)
  }

  // Rows and columns are added after (or removed at) the last cell tapped.
  const editTable = (change) =>
    onPatchItems((it) => {
      const rows = it.cells.length
      const cols = it.cells[0].length
      const at = cellOf(it.id)
      const cells = change(
        it.cells,
        Math.min(at?.r ?? rows - 1, rows - 1),
        Math.min(at?.c ?? cols - 1, cols - 1),
      )
      // Keep columns the same width as the table gains or loses them.
      return { cells, w: Math.max(180, Math.round((it.w * cells[0].length) / cols)) }
    })

  return (
    <div className="pointer-events-auto max-w-full rounded-xl border border-border bg-surface p-1 shadow-lg">
      <div className="flex items-center gap-1">
        <div className="no-scrollbar flex min-w-0 items-center gap-1 overflow-x-auto">
          {items.length > 1 && (
            <span className="whitespace-nowrap px-3 text-sm font-semibold text-gray-300">{items.length} selected</span>
          )}
          {link && (
            <>
              <input
                value={link.label}
                onChange={(e) => onPatchLink({ label: e.target.value }, `label:${link.id}`)}
                placeholder="Label this arrow"
                aria-label="Arrow label"
                className="w-44 flex-shrink-0 rounded-lg bg-bg px-3 py-2 text-sm text-white outline-none"
              />
              {HEADS.map(({ id, label, Icon }) => (
                <BarButton key={id} label={label} Icon={Icon} active={link.heads === id} onClick={() => onPatchLink({ heads: id })} />
              ))}
            </>
          )}
          {color && (
            <button
              type="button"
              onClick={() => setColors(!colors)}
              aria-label="Color"
              aria-expanded={colors}
              title="Color"
              className="flex-shrink-0 rounded-lg p-2 active:scale-95"
            >
              <span className="block h-6 w-6 rounded-full border-2 border-white/60" style={{ backgroundColor: color }} />
            </button>
          )}
          {one?.type === 'note' &&
            SIZES.map((size, i) => (
              <button
                key={size}
                type="button"
                onClick={() => onPatchItems(() => ({ size }))}
                aria-label={`${['Small', 'Medium', 'Large'][i]} text`}
                aria-pressed={one.size === size}
                className={`h-10 w-9 flex-shrink-0 rounded-lg font-bold active:scale-95 ${one.size === size ? 'bg-accent/15 text-white' : 'text-gray-400'}`}
                style={{ fontSize: 13 + i * 4 }}
              >
                A
              </button>
            ))}
          {one?.type === 'table' && (
            <>
              <BarButton text="+ Row" onClick={() => editTable((cells, r) => insertRow(cells, r + 1))} />
              <BarButton text="+ Column" onClick={() => editTable((cells, _, c) => insertColumn(cells, c + 1))} />
              <BarButton text="− Row" disabled={one.cells.length < 2} onClick={() => editTable((cells, r) => removeRow(cells, r))} />
              <BarButton text="− Column" disabled={one.cells[0].length < 2} onClick={() => editTable((cells, _, c) => removeColumn(cells, c))} />
              <BarButton text="Total" active={one.totals} onClick={() => onPatchItems((it) => ({ totals: !it.totals }))} />
            </>
          )}
          {one && (
            <>
              <BarButton label="Edit" Icon={PencilIcon} onClick={onEdit} />
              <BarButton label="Link to another card" Icon={ConnectIcon} onClick={onLink} />
            </>
          )}
          {items.length > 1 && <BarButton label="Group" text="Group" Icon={GroupIcon} onClick={onGroup} />}
          {(items.length > 1 || one?.type === 'group') && (
            <BarButton label="Line up neatly" text="Tidy up" Icon={GridIcon} onClick={onTidy} />
          )}
          {one?.type === 'group' && (
            <BarButton label="Remove the group, keep its cards" text="Ungroup" Icon={UngroupIcon} onClick={() => onRemove({ keepContents: true })} />
          )}
          {items.length > 0 && (
            <>
              <BarButton label="Duplicate" Icon={CopyIcon} onClick={onDuplicate} />
              {one?.type !== 'group' && (
                <>
                  <BarButton label="Bring to front" Icon={ToFrontIcon} onClick={() => onRestack(true)} />
                  <BarButton label="Send to back" Icon={ToBackIcon} onClick={() => onRestack(false)} />
                </>
              )}
            </>
          )}
        </div>
        <BarButton
          label={one?.type === 'group' ? 'Delete the group and its cards' : 'Delete'}
          Icon={TrashIcon}
          className="!text-loss"
          onClick={() => onRemove()}
        />
        <BarButton label="Deselect" Icon={CloseIcon} onClick={onClose} />
      </div>
      {colors && (
        <div className="flex flex-wrap justify-center gap-2 border-t border-border p-2">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              aria-label={`Color ${c}`}
              className="h-9 w-9 rounded-full active:scale-90"
              style={{ backgroundColor: c, outline: c === color ? '2px solid white' : 'none', outlineOffset: 2 }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function BarButton({ label, text, Icon, active, className = '', ...rest }) {
  return (
    <button
      type="button"
      aria-label={label || text}
      title={label || text}
      aria-pressed={active}
      className={[
        'flex h-10 flex-shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 text-sm font-semibold active:scale-95 disabled:opacity-30',
        active ? 'bg-accent/15 text-white' : 'text-gray-300',
        className,
      ].join(' ')}
      {...rest}
    >
      {Icon && <Icon className="h-5 w-5" />}
      {text}
    </button>
  )
}
