import { createElement, memo, useState } from 'react'
import { ClockIcon, CloseIcon, SearchIcon } from './Icons.jsx'
import Modal, { Button, fieldClass } from './Modal.jsx'
import { COMMON_ICONS, iconName, searchIcons, useIconLibrary } from '../lib/iconLibrary.js'
import { useLocalState } from '../lib/storage.js'
import { useDragScroll } from '../lib/useDragScroll.js'

const MAX_RECENT = 16
const MAX_RESULTS = 200
const NO_ICONS = []

function Shapes({ shapes, ...rest }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      {shapes?.map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs }))}
    </svg>
  )
}

// A saved icon by name. Blank until the library arrives, and `Fallback` if the
// name is unknown or the library can't load.
export function LibraryIcon({ name, fallback: Fallback, ...rest }) {
  const { library, failed } = useIconLibrary()
  const shapes = library?.shapes[iconName(name)]
  if (!name || failed || (library && !shapes)) return <Fallback {...rest} />
  return <Shapes shapes={shapes} {...rest} />
}

const IconButton = memo(function IconButton({ name, shapes, on, onPick }) {
  return (
    <button
      type="button"
      onClick={() => onPick(name)}
      aria-label={`Icon ${name}`}
      aria-pressed={on}
      title={name.replace(/-/g, ' ')}
      className={`flex aspect-square items-center justify-center rounded-xl active:scale-90 ${
        on ? 'bg-accent/15 text-accent shadow-glow' : 'bg-white/5 text-gray-300'
      }`}
    >
      <Shapes shapes={shapes} className="h-7 w-7" />
    </button>
  )
})

// Icon chooser: search, recently used, common picks, and every Lucide category.
export default function IconPicker({ open, ...props }) {
  if (!open) return null
  return <PickerSheet {...props} />
}

function PickerSheet({ value, onPick, onClose }) {
  const { library, failed, retry } = useIconLibrary()
  // Shared by the household, like the cards themselves.
  const [recent, setRecent] = useLocalState('inventory-recent-icons', NO_ICONS)
  const [query, setQuery] = useState('')
  const [categoryId, setCategoryId] = useState(null) // null = recent + common
  const strip = useDragScroll()
  const current = iconName(value)

  const pick = (name) => {
    setRecent((list) => [name, ...list.filter((n) => n !== name)].slice(0, MAX_RECENT))
    onPick(name)
  }
  const section = (title, names) => {
    const known = names.filter((n) => library.shapes[n])
    return (
      known.length > 0 && (
        <section className="mt-4">
          <h3 className="mb-3 text-sm font-semibold text-gray-400">{title}</h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(3.25rem,1fr))] gap-2">
            {known.map((n) => (
              <IconButton key={n} name={n} shapes={library.shapes[n]} on={n === current} onPick={pick} />
            ))}
          </div>
        </section>
      )
    )
  }

  let body
  if (failed) {
    body = (
      <div className="mt-6 flex flex-col items-start gap-4 text-sm text-gray-400">
        The icons couldn’t load. Check the connection and try again.
        <Button variant="ghost" onClick={retry}>
          Try Again
        </Button>
      </div>
    )
  } else if (!library) {
    body = <p className="mt-6 text-sm text-gray-500">Loading icons…</p>
  } else if (query.trim()) {
    const results = searchIcons(library, query)
    const shown = results.slice(0, MAX_RESULTS)
    body =
      results.length === 0 ? (
        <p className="mt-6 text-sm text-gray-500">No icons match “{query.trim()}”. Try a simpler word.</p>
      ) : (
        section(
          results.length > shown.length
            ? `First ${shown.length} of ${results.length} results`
            : `${results.length} ${results.length === 1 ? 'result' : 'results'}`,
          shown,
        )
      )
  } else {
    const category = library.categories.find((c) => c.id === categoryId)
    body = category ? (
      section(category.title, category.names)
    ) : (
      <>
        {section('Recent', recent)}
        {section('Common', COMMON_ICONS)}
      </>
    )
  }

  const tab = (id, title, icon) => {
    const on = !query.trim() && categoryId === id
    return (
      <button
        key={title}
        type="button"
        aria-label={title}
        aria-pressed={on}
        title={title}
        onClick={() => {
          setQuery('')
          setCategoryId(id)
        }}
        className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl active:scale-90 ${
          on ? 'bg-accent/15 text-accent' : 'text-gray-400'
        }`}
      >
        {icon}
      </button>
    )
  }

  return (
    <Modal open onClose={onClose} title="Choose an Icon">
      <div className="min-h-[60vh]">
        {/* Search and categories stay put while the icons scroll. */}
        <div className="sticky -top-6 z-10 -mx-6 -mt-6 border-b border-border bg-surface px-6 pb-2 pt-6">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" />
            <input
              aria-label="Search icons"
              className={`${fieldClass} !px-12`}
              placeholder="Search icons, e.g. pizza"
              autoComplete="off"
              autoCorrect="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                className="absolute right-1 top-1/2 -translate-y-1/2 p-3 text-gray-400 active:scale-95"
              >
                <CloseIcon className="h-5 w-5" />
              </button>
            )}
          </div>
          {library && (
            <div
              ref={strip.ref}
              {...strip.handlers}
              role="group"
              aria-label="Icon categories"
              className="no-scrollbar mt-2 flex gap-1 overflow-x-auto"
            >
              {tab(null, 'Recent and common', <ClockIcon className="h-6 w-6" />)}
              {library.categories.map((c) =>
                tab(c.id, c.title, <Shapes shapes={library.shapes[c.icon]} className="h-6 w-6" />),
              )}
            </div>
          )}
        </div>
        {body}
      </div>
    </Modal>
  )
}
