// Clock-time display, shared by every page. Times are always stored as 24-hour
// 'HH:MM' strings; `hour12` (from useSettings) only decides how they're shown.

const pad = (n) => String(n).padStart(2, '0')

/**
 * Format minutes-from-midnight: "9:05 AM" or "09:05". With `short`, whole hours
 * drop their minutes in 12-hour mode ("9 AM") for tight spots.
 */
export function formatMinutes(mins, hour12, short = false) {
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (!hour12) return `${pad(h)}:${pad(m)}`
  const period = h % 24 < 12 ? 'AM' : 'PM'
  return `${h % 12 || 12}${short && m === 0 ? '' : `:${pad(m)}`} ${period}`
}

/** Format a stored 'HH:MM' string. Anything unparseable is returned as is. */
export function formatTime(hhmm, hour12, short = false) {
  const [h, m] = String(hhmm || '').split(':').map(Number)
  if (!hhmm || !Number.isFinite(h)) return hhmm || ''
  return formatMinutes(h * 60 + (m || 0), hour12, short)
}

/** Format the time of day of a Date (or timestamp). */
export function formatClock(date, hour12) {
  const d = new Date(date)
  return formatMinutes(d.getHours() * 60 + d.getMinutes(), hour12)
}
