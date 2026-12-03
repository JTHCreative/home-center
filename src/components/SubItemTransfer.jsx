import { useState } from 'react'
import Modal, { Button } from './Modal.jsx'
import { CheckIcon } from './Icons.jsx'

// Bulk move/copy of a goal's sub-items into another goal. Left: this goal's
// sub-items to pick (a picked sub-item brings its nested ones along). Right:
// the goals to send them to, grouped by list. Copies are separate, unlinked
// instances; moves take the sub-items (and this week's checks) with them.
export default function SubItemTransfer({ open, ...props }) {
  if (!open) return null
  return <TransferBody {...props} />
}

function Box({ on, disabled, color = '#8FA3B8' }) {
  return (
    <span
      className={[
        'flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border-2',
        on ? 'text-bg' : 'border-border',
        disabled ? 'opacity-50' : '',
      ].join(' ')}
      style={on ? { backgroundColor: color, borderColor: color } : undefined}
    >
      {on && <CheckIcon className="h-3.5 w-3.5" />}
    </span>
  )
}

function TransferBody({ sourceTitle, kids, groups, onApply, onClose }) {
  const [picked, setPicked] = useState(() => new Set())
  const [targetId, setTargetId] = useState(null)

  const named = kids.filter((c) => c.title.trim())
  const allIds = named.map((c) => c.id)
  const toggle = (id) =>
    setPicked((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const allOn = allIds.length > 0 && allIds.every((id) => picked.has(id))
  // Nested items count only when their parent isn't already picked.
  const count = named.reduce(
    (n, c) =>
      n + (picked.has(c.id) ? 1 : (c.children || []).filter((g) => picked.has(g.id)).length),
    0,
  )
  const ready = count > 0 && targetId
  const apply = (mode) => ready && onApply([...picked], targetId, mode)

  const row = 'flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm active:bg-white/10'

  return (
    <Modal
      open
      onClose={onClose}
      title="Move or copy sub-items"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="ghost" onClick={() => apply('copy')} disabled={!ready} className={ready ? '' : 'opacity-40'}>
            Copy{count ? ` ${count}` : ''}
          </Button>
          <Button onClick={() => apply('move')} disabled={!ready} className={ready ? '' : 'opacity-40'}>
            Move{count ? ` ${count}` : ''}
          </Button>
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-2">
        {/* From: this goal's sub-items */}
        <div className="min-w-0">
          <div className="mb-2 flex items-center justify-between gap-2">
            <label className="min-w-0 truncate text-xs text-gray-500">
              From <span className="text-gray-300">{sourceTitle || 'this goal'}</span>
            </label>
            {allIds.length > 0 && (
              <button
                type="button"
                onClick={() => setPicked(allOn ? new Set() : new Set(allIds))}
                className="flex-shrink-0 rounded-lg bg-white/5 px-2.5 py-1 text-xs font-semibold text-gray-300 active:scale-95"
              >
                {allOn ? 'Select none' : 'Select all'}
              </button>
            )}
          </div>
          {named.length === 0 ? (
            <p className="px-2 py-2 text-sm text-gray-500">This goal has no sub-items yet.</p>
          ) : (
            <ul className="space-y-0.5 rounded-xl border border-border p-1.5">
              {named.map((c) => {
                const on = picked.has(c.id)
                const nested = (c.children || []).filter((g) => g.title.trim())
                return (
                  <li key={c.id}>
                    <button type="button" onClick={() => toggle(c.id)} aria-pressed={on} className={row}>
                      <Box on={on} />
                      <span className="min-w-0 break-words text-gray-100">{c.title}</span>
                      {nested.length > 0 && (
                        <span className="ml-auto flex-shrink-0 font-mono text-xs text-gray-500">
                          +{nested.length}
                        </span>
                      )}
                    </button>
                    {nested.length > 0 && (
                      <ul className="ml-4 border-l border-border pl-2">
                        {nested.map((g) => {
                          const gOn = on || picked.has(g.id)
                          return (
                            <li key={g.id}>
                              <button
                                type="button"
                                disabled={on}
                                onClick={() => toggle(g.id)}
                                aria-pressed={gOn}
                                className={`${row} disabled:active:bg-transparent`}
                              >
                                <Box on={gOn} disabled={on} />
                                <span className="min-w-0 break-words text-gray-300">{g.title}</span>
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          <p className="mt-2 text-xs text-gray-600">
            A picked sub-item brings its nested ones. A nested item picked alone lands as a
            sub-item.
          </p>
        </div>

        {/* To: any other goal, grouped by list */}
        <div className="min-w-0">
          <label className="mb-2 block text-xs text-gray-500">To goal</label>
          {groups.every((g) => g.goals.length === 0) ? (
            <p className="px-2 py-2 text-sm text-gray-500">No other goals this week.</p>
          ) : (
            <div className="space-y-3">
              {groups
                .filter((g) => g.goals.length > 0)
                .map((g) => (
                  <div key={g.id}>
                    <div className="mb-1 flex items-center gap-2 px-2 text-xs font-semibold" style={{ color: g.color }}>
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: g.color }} />
                      {g.title}
                    </div>
                    <ul className="space-y-0.5 rounded-xl border border-border p-1.5">
                      {g.goals.map((it) => {
                        const on = targetId === it.id
                        return (
                          <li key={it.id}>
                            <button
                              type="button"
                              role="radio"
                              aria-checked={on}
                              onClick={() => setTargetId(it.id)}
                              className={[row, on ? 'bg-accent/15 ring-1 ring-accent' : ''].join(' ')}
                            >
                              <span
                                className={[
                                  'flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full border-2',
                                  on ? 'border-accent' : 'border-border',
                                ].join(' ')}
                              >
                                {on && <span className="h-2.5 w-2.5 rounded-full bg-accent" />}
                              </span>
                              <span className="min-w-0 break-words text-gray-100">{it.title}</span>
                              {(it.children || []).length > 0 && (
                                <span className="ml-auto flex-shrink-0 font-mono text-xs text-gray-500">
                                  {it.children.length}
                                </span>
                              )}
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
