// Distinct non-empty values of a text field (group, location), alphabetical.
export const distinct = (list, key) =>
  [...new Set(list.map((x) => x[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b))

// Trim typed text, reusing an existing entry's spelling when only the case
// differs, so "food" joins "Food" instead of starting a second group.
export const matchExisting = (text, existing) => {
  const t = (text || '').trim()
  return existing.find((e) => e.toLowerCase() === t.toLowerCase()) ?? t
}
