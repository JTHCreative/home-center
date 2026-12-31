// The math behind vision-board tables and calculators: a small expression
// parser (no eval), plus helpers that run it over a grid of cells or a list of
// lines. Supports + - * / ^ ( ), "$1,200", "15%", x or × for times, and in
// tables A1-style cells and SUM / AVG / MIN / MAX / COUNT / ROUND.

class CalcError extends Error {}
const fail = (msg = 'ERROR') => {
  throw new CalcError(msg)
}

const FUNCTIONS = {
  SUM: (xs) => xs.reduce((a, b) => a + b, 0),
  AVG: (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : fail('÷0')),
  MIN: (xs) => (xs.length ? Math.min(...xs) : 0),
  MAX: (xs) => (xs.length ? Math.max(...xs) : 0),
  COUNT: (xs) => xs.length,
  ROUND: ([x = 0, places = 0]) => Math.round(x * 10 ** places) / 10 ** places,
}
FUNCTIONS.AVERAGE = FUNCTIONS.AVG

const OPS = { '×': '*', '·': '*', '÷': '/', '−': '-', '–': '-' }

// `names` are variable names, which may contain spaces ("plane tickets").
function tokenize(src, names, ctx) {
  const sorted = [...names].sort((a, b) => b.length - a.length)
  const lower = src.toLowerCase()
  const tokens = []
  const parens = [] // true for each open paren that belongs to a function call
  let i = 0
  while (i < src.length) {
    const ch = src[i]
    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (ch === '$') {
      ctx.money = true
      i++
      continue
    }
    const rest = src.slice(i)
    const prev = tokens[tokens.length - 1]
    // "5 x 180" — an x right after a value means times.
    if (prev && (prev.t === 'num' || prev.v === ')') && /^x(?=[\s\d$(])/i.test(rest)) {
      tokens.push({ t: 'op', v: '*' })
      i++
      continue
    }
    const name = sorted.find(
      (n) => lower.startsWith(n, i) && !/[a-z0-9_]/.test(lower[i + n.length] || ' '),
    )
    if (name) {
      tokens.push({ t: 'name', v: name })
      i += name.length
      continue
    }
    // Commas group thousands, except inside SUM(…) where they separate values.
    const num =
      (!parens.includes(true) && rest.match(/^\d{1,3}(,\d{3})+(?!\d)(\.\d+)?/)) ||
      rest.match(/^(\d+\.?\d*|\.\d+)/)
    if (num) {
      tokens.push({ t: 'num', v: Number(num[0].replace(/,/g, '')) })
      i += num[0].length
      continue
    }
    const word = rest.match(/^[a-z]+\d*/i)
    if (word) {
      tokens.push({ t: 'word', v: word[0].toUpperCase() })
      i += word[0].length
      continue
    }
    const op = OPS[ch] || ch
    if (!'+-*/^(),:%'.includes(op)) fail()
    if (op === '(') parens.push(prev?.t === 'word')
    if (op === ')') parens.pop()
    tokens.push({ t: 'op', v: op })
    i++
  }
  return tokens
}

const parseRef = (word) => {
  const m = /^([A-Z]+)(\d+)$/.exec(word)
  if (!m) return null
  const c = [...m[1]].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1
  return { r: Number(m[2]) - 1, c }
}

/**
 * Evaluate one expression, throwing CalcError when it isn't valid math.
 * ctx: { names, valueOf(name), cell(ref), range(a, b), money } — `money` is set
 * to true when a $ amount took part.
 */
function evaluate(src, ctx) {
  const tokens = tokenize(src, ctx.names || [], ctx)
  let pos = 0
  const is = (v) => tokens[pos]?.t === 'op' && tokens[pos].v === v
  const eat = (v) => (is(v) ? ++pos : 0)
  const need = (v) => eat(v) || fail()

  // Each level returns { v, pct }: pct marks a bare "15%", so "80 + 15%" adds
  // 15% of 80 the way a pocket calculator does.
  const expr = () => {
    let left = term()
    while (is('+') || is('-')) {
      const sign = tokens[pos++].v === '+' ? 1 : -1
      const right = term()
      left = { v: right.pct ? left.v * (1 + sign * right.v) : left.v + sign * right.v }
    }
    return left
  }
  const term = () => {
    let left = unary()
    while (is('*') || is('/')) {
      const op = tokens[pos++].v
      const right = unary()
      if (op === '/' && right.v === 0) fail('÷0')
      left = { v: op === '*' ? left.v * right.v : left.v / right.v }
    }
    return left
  }
  const unary = () => {
    if (eat('-')) return { v: -unary().v }
    if (eat('+')) return unary()
    const base = postfix()
    return eat('^') ? { v: base.v ** unary().v } : base
  }
  const postfix = () => {
    const out = primary()
    while (eat('%')) {
      out.v /= 100
      out.pct = true
    }
    return out
  }
  const primary = () => {
    if (eat('(')) {
      const inner = { v: expr().v }
      need(')')
      return inner
    }
    const tok = tokens[pos++]
    if (tok?.t === 'num') return { v: tok.v }
    if (tok?.t === 'name') return { v: ctx.valueOf(tok.v) }
    if (tok?.t !== 'word') fail()
    if (eat('(')) {
      const fn = Object.hasOwn(FUNCTIONS, tok.v) ? FUNCTIONS[tok.v] : fail()
      const args = []
      while (!is(')')) {
        const from = tokens[pos]
        const to = tokens[pos + 2]
        if (from?.t === 'word' && tokens[pos + 1]?.v === ':' && to?.t === 'word') {
          args.push(...ctx.range(parseRef(from.v) || fail(), parseRef(to.v) || fail()))
          pos += 3
        } else {
          args.push(expr().v)
        }
        if (!eat(',')) break
      }
      need(')')
      return { v: fn(args) }
    }
    const ref = parseRef(tok.v)
    if (!ref || !ctx.cell) fail()
    return { v: ctx.cell(ref) }
  }

  const { v } = expr()
  if (pos < tokens.length || !Number.isFinite(v)) fail()
  return v
}

export function formatNumber(n, money = false) {
  // Clean up binary noise such as 0.1 + 0.2 before rounding for display.
  const x = Number(Math.abs(n).toPrecision(12))
  const digits = money
    ? { minimumFractionDigits: Number.isInteger(x) ? 0 : 2, maximumFractionDigits: 2 }
    : x !== 0 && x < 0.01
      ? { maximumSignificantDigits: 3 }
      : { maximumFractionDigits: 2 }
  return `${n < 0 && x !== 0 ? '-' : ''}${money ? '$' : ''}${x.toLocaleString([], digits)}`
}

// ---- Tables ------------------------------------------------------------------

export const columnName = (c) =>
  (c >= 26 ? String.fromCharCode(64 + Math.floor(c / 26)) : '') + String.fromCharCode(65 + (c % 26))

const PLAIN_NUMBER = /^-?\$?\s*-?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?\s*%?$/

/**
 * Work out every cell of a table (`cells` = rows of strings; "=…" is a
 * formula). Returns { rows, totals }: rows of { text, num, money, error }, and
 * one total per column ({ num, money } or null), skipping the header row.
 */
export function evalTable(cells) {
  const done = new Map()
  const running = new Set()

  const cellAt = (r, c) => {
    const key = `${r},${c}`
    if (done.has(key)) return done.get(key)
    if (running.has(key)) fail('LOOP')
    const raw = cells[r]?.[c]
    if (raw === undefined) fail()
    const text = raw.trim()
    let out = { text: raw, num: null }
    if (text.startsWith('=') && text.length > 1) {
      running.add(key)
      const ctx = {
        money: false,
        cell: (ref) => {
          const v = cellAt(ref.r, ref.c)
          if (v.error) fail(v.error)
          if (v.money) ctx.money = true
          if (v.num === null && v.text.trim()) fail()
          return v.num ?? 0
        },
        range: (a, b) => {
          const nums = []
          for (let y = Math.min(a.r, b.r); y <= Math.max(a.r, b.r); y++) {
            for (let x = Math.min(a.c, b.c); x <= Math.max(a.c, b.c); x++) {
              const v = cellAt(y, x)
              if (v.error) fail(v.error)
              if (v.money) ctx.money = true
              if (v.num !== null) nums.push(v.num)
            }
          }
          return nums
        },
      }
      try {
        const num = evaluate(text.slice(1), ctx)
        out = { text: formatNumber(num, ctx.money), num, money: ctx.money }
      } catch (e) {
        if (!(e instanceof CalcError)) throw e
        out = { text: `#${e.message}`, num: null, error: e.message }
      }
      running.delete(key)
    } else if (/\d/.test(text) && PLAIN_NUMBER.test(text)) {
      const n = Number(text.replace(/[$,%\s]/g, ''))
      if (Number.isFinite(n)) {
        out = { text: raw, num: text.endsWith('%') ? n / 100 : n, money: text.includes('$') }
      }
    }
    done.set(key, out)
    return out
  }

  const rows = cells.map((row, r) => row.map((_, c) => cellAt(r, c)))
  const totals = (cells[0] || []).map((_, c) => {
    const nums = rows.slice(1).map((row) => row[c]).filter((v) => v.num !== null)
    if (!nums.length) return null
    return { num: nums.reduce((a, v) => a + v.num, 0), money: nums.some((v) => v.money) }
  })
  return { rows, totals }
}

// Keep formulas pointing at the same cells when a row or column is added or
// removed at index `at`. A formula whose only target is removed shows an error.
function shiftFormula(text, axis, at, delta) {
  if (!text.trim().startsWith('=')) return text
  const move = (word) => {
    const ref = parseRef(word.toUpperCase())
    return { ...ref, gone: delta < 0 && ref[axis] === at, past: ref[axis] >= at }
  }
  const show = (ref) => `${columnName(ref.c)}${ref.r + 1}`
  return text.replace(/\b([A-Z]+\d+)(?:\s*:\s*([A-Z]+\d+))?\b/gi, (_, from, to) => {
    const a = move(from)
    if (!to) {
      if (a.gone) return '#REF'
      return show({ ...a, [axis]: a[axis] + (a.past ? delta : 0) })
    }
    const b = move(to)
    // A range shrinks around the removed line; its first cell stays put.
    const start = { ...a, [axis]: a[axis] + (a.past && !a.gone ? delta : 0) }
    const end = { ...b, [axis]: b[axis] + (b.past ? delta : 0) }
    return end[axis] < start[axis] ? '#REF' : `${show(start)}:${show(end)}`
  })
}

const shiftAll = (cells, axis, at, delta) =>
  cells.map((row) => row.map((text) => shiftFormula(text, axis, at, delta)))

export const insertRow = (cells, at) => {
  const next = shiftAll(cells, 'r', at, 1)
  next.splice(at, 0, cells[0].map(() => ''))
  return next
}
export const removeRow = (cells, at) =>
  shiftAll(cells, 'r', at, -1).filter((_, r) => r !== at)
export const insertColumn = (cells, at) =>
  shiftAll(cells, 'c', at, 1).map((row) => [...row.slice(0, at), '', ...row.slice(at)])
export const removeColumn = (cells, at) =>
  shiftAll(cells, 'c', at, -1).map((row) => row.filter((_, c) => c !== at))

// ---- Calculator --------------------------------------------------------------

/**
 * Work out a calculator card line by line. "Hotel = 5 * 180" names a value that
 * later lines can use, and `total` adds the lines above it back to the last
 * blank line (only the $ amounts, if there are any, so "Days = 5" isn't added
 * to the cost). Returns one { num, money } or null per line; plain text → null.
 */
export function evalLines(text) {
  const vars = new Map()
  let section = []
  return text.split('\n').map((line) => {
    if (!line.trim()) {
      section = []
      return null
    }
    const m = /^([^=:]*)[=:](.*)$/.exec(line)
    const label = m ? m[1].trim().toLowerCase() : ''
    let usesTotal = false
    const ctx = {
      money: false,
      names: [...vars.keys(), 'total'],
      valueOf: (name) => {
        if (name === 'total') {
          usesTotal = true
          const money = section.filter((v) => v.money)
          if (money.length) ctx.money = true
          return (money.length ? money : section).reduce((a, v) => a + v.num, 0)
        }
        const v = vars.get(name)
        if (v.money) ctx.money = true
        return v.num
      },
    }
    try {
      const num = evaluate(m ? m[2] : line, ctx)
      const out = { num, money: ctx.money }
      if (/[a-z]/.test(label) && label !== 'total') vars.set(label, out)
      if (!usesTotal) section.push(out)
      return out
    } catch (e) {
      if (!(e instanceof CalcError)) throw e
      return null
    }
  })
}
