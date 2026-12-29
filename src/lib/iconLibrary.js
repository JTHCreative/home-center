import { useEffect, useState } from 'react'
import libraryUrl from '../data/lucide.json?url'

// The full Lucide icon set for the icon picker (see scripts/build-icon-library.mjs).
// It's fetched once, the first time something needs it, to keep it out of the
// main bundle.

// Ids saved by the first version of the picker → their Lucide names.
const OLD_IDS = {
  bag: 'shopping-bag',
  meal: 'utensils',
  home: 'house',
  game: 'gamepad-2',
  music: 'eighth-notes',
  bulb: 'lightbulb',
}
export const iconName = (id) => OLD_IDS[id] ?? id

export const COMMON_ICONS = [
  'gift', 'credit-card', 'wallet', 'shopping-bag', 'shopping-cart', 'store', 'tag', 'ticket',
  'coffee', 'utensils', 'pizza', 'ice-cream-cone', 'popcorn', 'cake', 'beer', 'wine',
  'shirt', 'scissors', 'heart', 'star', 'house', 'sofa', 'bed', 'hammer',
  'wrench', 'lightbulb', 'battery', 'plug', 'spray-can', 'pill', 'baby', 'paw-print',
  'car', 'fuel', 'plane', 'tv', 'clapperboard', 'gamepad-2', 'book', 'dumbbell',
  'smartphone', 'laptop', 'camera', 'key', 'box', 'package', 'flower', 'eighth-notes',
]

// Everyday categories first; the rest follow alphabetically.
const FIRST = ['shopping', 'food-beverage', 'home', 'tools', 'gaming', 'travel', 'transportation', 'animals', 'sports']

const wordsOf = (text) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)

function prepare({ categories, icons }) {
  const titles = Object.fromEntries(categories.map(([id, title]) => [id, title]))
  const entries = Object.entries(icons).map(([name, [, tags, cats]]) => ({
    name,
    cats,
    nameWords: wordsOf(name),
    tagWords: tags.flatMap(wordsOf),
    catWords: cats.flatMap((c) => wordsOf(titles[c])),
  }))
  const order = (id) => (FIRST.includes(id) ? FIRST.indexOf(id) : FIRST.length)
  return {
    shapes: Object.fromEntries(Object.entries(icons).map(([name, [shapes]]) => [name, shapes])),
    entries,
    categories: categories
      .map(([id, title, icon]) => ({
        id,
        title,
        icon,
        names: entries.filter((e) => e.cats.includes(id)).map((e) => e.name),
      }))
      .sort((a, b) => order(a.id) - order(b.id) || a.title.localeCompare(b.title)),
  }
}

// How well one search word fits an icon: lower is better, Infinity is no match.
function rank(entry, word) {
  if (entry.nameWords.includes(word)) return 0
  if (entry.nameWords.some((w) => w.startsWith(word))) return 1
  if (entry.tagWords.includes(word)) return 2
  if (entry.tagWords.some((w) => w.startsWith(word))) return 3
  if (entry.catWords.some((w) => w.startsWith(word))) return 4
  return Infinity
}

/** Icon names matching every word of `query`, best first. */
export function searchIcons(library, query) {
  const words = wordsOf(query)
  if (words.length === 0) return []
  // "gifts" should find "gift" too.
  const fit = (entry, w) =>
    Math.min(rank(entry, w), w.length > 3 && w.endsWith('s') ? rank(entry, w.slice(0, -1)) : Infinity)
  return library.entries
    .map((entry) => ({ entry, score: words.reduce((sum, w) => sum + fit(entry, w), 0) }))
    .filter((r) => r.score < Infinity)
    .sort(
      (a, b) =>
        a.score - b.score ||
        a.entry.nameWords.length - b.entry.nameWords.length ||
        a.entry.name.localeCompare(b.entry.name),
    )
    .map((r) => r.entry.name)
}

let library = null
let loading = null
function load() {
  loading ??= fetch(libraryUrl)
    .then((res) => {
      if (!res.ok) throw new Error(`Icon library: ${res.status}`)
      return res.json()
    })
    .then((data) => (library = prepare(data)))
    .catch((err) => {
      loading = null // let the next attempt try again
      throw err
    })
  return loading
}

/** { library, failed, retry }: `library` is null until it has loaded. */
export function useIconLibrary() {
  const [state, setState] = useState({ library, failed: false })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (library) {
      setState({ library, failed: false })
      return
    }
    let current = true
    load().then(
      () => current && setState({ library, failed: false }),
      () => current && setState({ library: null, failed: true }),
    )
    return () => {
      current = false
    }
  }, [attempt])
  return {
    ...state,
    retry: () => {
      setState({ library, failed: false })
      setAttempt((n) => n + 1)
    },
  }
}
