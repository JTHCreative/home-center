// Rebuilds src/data/lucide.json (the icon picker's library) from a checkout of
// https://github.com/lucide-icons/lucide:
//
//   node scripts/build-icon-library.mjs path/to/lucide
//
// Output: { license, categories: [[id, title, icon]], icons: { name: [shapes, tags, categoryIds] } }
// where shapes are [tag, attributes] pairs, as React expects them.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const root = process.argv[2]
if (!root) throw new Error('Usage: node scripts/build-icon-library.mjs path/to/lucide')

const readJson = (...path) => JSON.parse(readFileSync(join(root, ...path), 'utf8'))
const names = (dir) =>
  readdirSync(join(root, dir))
    .filter((f) => f.endsWith('.json'))
    .map((f) => basename(f, '.json'))
const camel = (attr) => attr.replace(/-([a-z])/g, (_, c) => c.toUpperCase())

const SHAPES = new Set(['path', 'circle', 'ellipse', 'line', 'polygon', 'polyline', 'rect'])
function parseShapes(name) {
  const svg = readFileSync(join(root, 'icons', `${name}.svg`), 'utf8')
  const inner = svg.slice(svg.indexOf('>', svg.indexOf('<svg')) + 1, svg.lastIndexOf('</svg>'))
  const shapes = [...inner.matchAll(/<(\w+)\s([^>]*?)\/>/g)].map(([, tag, attrs]) => {
    if (!SHAPES.has(tag)) throw new Error(`${name}: unexpected <${tag}>`)
    return [
      tag,
      Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [camel(k), v])),
    ]
  })
  if (shapes.length === 0 || shapes.length !== inner.match(/</g).length) {
    throw new Error(`${name}: could not read every shape`)
  }
  return shapes
}

const meta = Object.fromEntries(names('icons').map((n) => [n, readJson('icons', `${n}.json`)]))
// "$extends:coffee" means "whatever categories coffee has".
const categoriesOf = (name) =>
  (meta[name].categories ?? []).flatMap((c) =>
    c.startsWith('$extends:') ? categoriesOf(c.slice('$extends:'.length)) : [c],
  )

const icons = {}
for (const name of Object.keys(meta).sort()) {
  if (meta[name].deprecated) continue
  icons[name] = [parseShapes(name), meta[name].tags ?? [], [...new Set(categoriesOf(name))]]
}
const categories = names('categories').map((id) => {
  const { title, icon } = readJson('categories', `${id}.json`)
  return [id, title, icon]
})
const license = readFileSync(join(root, 'LICENSE'), 'utf8')

const out = new URL('../src/data/lucide.json', import.meta.url)
writeFileSync(out, JSON.stringify({ license, categories, icons }))
const uncategorized = Object.keys(icons).filter((n) => icons[n][2].length === 0)
console.log(`${Object.keys(icons).length} icons, ${categories.length} categories`)
if (uncategorized.length) console.log('Only findable by search:', uncategorized.join(', '))
