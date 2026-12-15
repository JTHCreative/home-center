import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

// Asked when deleting a goal that repeats weekly: how much of it should go?
// Keeping past weeks keeps their completions. Esc (or tapping outside) cancels;
// there is no Enter shortcut, since no single choice is the obvious default.
const OPTIONS = [
  {
    scope: 'week',
    label: 'Just this week',
    detail: (range) => `Removes it from ${range} only. Every other week keeps it.`,
  },
  {
    scope: 'future',
    label: 'This week and future weeks',
    detail: () => 'Stops it from this week on. Earlier weeks keep it and their completions.',
  },
  {
    scope: 'all',
    label: 'All weeks, past and future',
    detail: () => 'Removes it everywhere, including its past completions.',
    danger: true,
  },
]

export default function RecurringDeleteDialog({ open, title, weekRange, onPick, onCancel }) {
  const cancel = useRef(onCancel)
  cancel.current = onCancel

  useEffect(() => {
    if (!open) return
    document.activeElement?.blur?.()
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      cancel.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  if (!open) return null
  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-6"
      onClick={onCancel}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={`Delete "${title}"?`}
        className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-glow"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="break-words text-lg font-bold text-white">Delete &quot;{title}&quot;?</h2>
        <p className="mt-2 text-sm text-gray-400">
          This goal repeats weekly. You&apos;re viewing {weekRange} — which weeks should it be
          deleted from?
        </p>
        <div className="mt-5 space-y-2">
          {OPTIONS.map((o) => (
            <button
              key={o.scope}
              type="button"
              onClick={() => onPick(o.scope)}
              className={[
                'block w-full rounded-xl px-4 py-3 text-left active:scale-[0.98]',
                o.danger ? 'bg-loss/15' : 'bg-white/5',
              ].join(' ')}
            >
              <span className={`block text-base font-semibold ${o.danger ? 'text-loss' : 'text-gray-100'}`}>
                {o.label}
              </span>
              <span className="mt-0.5 block text-xs text-gray-400">{o.detail(weekRange)}</span>
            </button>
          ))}
        </div>
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl bg-white/10 px-5 py-3 text-base font-semibold text-gray-200 active:scale-[0.97]"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
