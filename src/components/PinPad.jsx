import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CheckIcon, ChevronLeft } from './Icons.jsx'
import { MAX_CODE, MIN_CODE } from '../lib/pinCrypto.js'

// Touch number pad for entering a code; physical digit keys, Enter and Esc work
// too. `onSubmit(code)` may be async and returns an error message to show, or
// nothing on success (the caller then closes the pad or moves to its next step).
export default function PinPad({ title, hint, onSubmit, onCancel }) {
  const [entry, setEntry] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const ready = entry.length >= MIN_CODE && !busy

  const press = (digit) => {
    if (busy) return
    setError('')
    setEntry((e) => (e + digit).slice(0, MAX_CODE))
  }
  const erase = () => !busy && setEntry((e) => e.slice(0, -1))
  const cancel = () => !busy && onCancel()
  const submit = async () => {
    if (!ready) return
    setBusy(true)
    let message
    try {
      message = await onSubmit(entry)
    } catch {
      message = 'Something went wrong. Try again.'
    }
    setBusy(false)
    setEntry('')
    setError(message || '')
  }

  // Latest handlers, so the key listener doesn't re-subscribe every render.
  const handlers = useRef({})
  handlers.current = { press, erase, cancel, submit }
  useEffect(() => {
    // Drop focus so digits aren't also typed into a field underneath.
    document.activeElement?.blur?.()
    const onKey = (e) => {
      const h = handlers.current
      if (/^\d$/.test(e.key)) h.press(e.key)
      else if (e.key === 'Backspace') h.erase()
      else if (e.key === 'Enter') h.submit()
      else if (e.key === 'Escape') h.cancel()
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const keyClass =
    'flex h-16 items-center justify-center rounded-2xl bg-white/5 font-mono text-2xl font-bold text-white active:scale-95 active:bg-white/10'

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/70 p-6"
      onClick={cancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-xs rounded-2xl border border-border bg-surface p-6 shadow-glow"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-center text-lg font-bold text-white">{title}</h2>
        {hint && <p className="mt-2 text-center text-sm text-gray-400">{hint}</p>}
        <div className="mt-5 flex h-4 justify-center gap-2" aria-hidden="true">
          {Array.from({ length: Math.max(MIN_CODE, entry.length) }, (_, i) => (
            <span
              key={i}
              className={`h-3.5 w-3.5 rounded-full ${i < entry.length ? 'bg-accent' : 'bg-white/10'}`}
            />
          ))}
        </div>
        <p role="status" className={`mt-3 h-5 text-center text-sm ${busy ? 'text-gray-400' : 'text-loss'}`}>
          {busy ? 'One moment…' : error}
        </p>
        <div className="mt-3 grid grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button key={d} type="button" onClick={() => press(d)} className={keyClass}>
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={erase}
            aria-label="Erase last digit"
            className="flex items-center justify-center rounded-2xl text-gray-400 active:scale-95"
          >
            <ChevronLeft className="h-7 w-7" />
          </button>
          <button type="button" onClick={() => press('0')} className={keyClass}>
            0
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!ready}
            aria-label="Enter code"
            className="flex items-center justify-center rounded-2xl bg-accent text-bg active:scale-95 disabled:opacity-30"
          >
            <CheckIcon className="h-7 w-7" />
          </button>
        </div>
        <button
          type="button"
          onClick={cancel}
          className="mt-4 w-full rounded-xl py-3 text-sm font-semibold text-gray-400 active:scale-95"
        >
          Cancel
        </button>
      </div>
    </div>,
    document.body,
  )
}
