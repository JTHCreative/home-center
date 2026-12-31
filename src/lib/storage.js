import { useCallback, useEffect, useRef, useState } from 'react'
import { deleteDoc, deleteField, doc, onSnapshot, setDoc } from 'firebase/firestore'
import { db } from './firebase.js'

const PREFIX = 'home-center:'

// Firestore collection holding one document per state key. Each document stores
// the value as a JSON string so we don't trip over Firestore's type rules
// (undefined fields, nested arrays, etc.) — the app's shapes vary a lot.
export const COLLECTION = 'appState'

/** Read a JSON value from the localStorage cache, falling back to `fallback`. */
export function readStored(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw === null ? fallback : JSON.parse(raw)
  } catch {
    return fallback
  }
}

/** Write a JSON value to the localStorage cache. */
export function writeStored(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    /* storage full or disabled — ignore so the UI keeps working */
  }
}

export function pushToFirestore(key, value) {
  // Fire-and-forget; offline writes are queued by Firestore and flushed later.
  setDoc(doc(db, COLLECTION, key), { json: JSON.stringify(value) }).catch(() => {
    /* offline / permission error — the localStorage cache still has it */
  })
}

/**
 * useLocalState — like useState, but persisted globally in Firestore and mirrored
 * to a localStorage cache so the UI renders instantly and survives offline.
 *
 * Data is shared across every browser/device pointed at the same Firestore
 * project, and remote changes stream in live via onSnapshot.
 *
 * An optional `migrate` function runs on stored values (cache or remote) so a
 * page can upgrade an older saved shape before it hits state.
 */
export function useLocalState(key, initial, migrate) {
  const apply = useCallback((raw) => (migrate ? migrate(raw) : raw), [migrate])

  const [value, setValueState] = useState(() => apply(readStored(key, initial)))
  const valueRef = useRef(value)
  valueRef.current = value

  // Subscribe to the shared document; remote changes (incl. our own writes)
  // update local state and refresh the cache. We never write back from here, so
  // there's no echo loop.
  useEffect(() => {
    const unsub = onSnapshot(doc(db, COLLECTION, key), (snap) => {
      const data = snap.data()
      if (!snap.exists() || data?.json == null) return
      try {
        const next = apply(JSON.parse(data.json))
        valueRef.current = next
        writeStored(key, next)
        setValueState(next)
      } catch {
        /* malformed remote value — keep what we have */
      }
    })
    return unsub
  }, [key, apply])

  // Stable setter that also accepts an updater function. Writes through to the
  // cache immediately and pushes to Firestore for every other client.
  const set = useCallback(
    (next) => {
      const resolved = typeof next === 'function' ? next(valueRef.current) : next
      valueRef.current = resolved
      setValueState(resolved)
      writeStored(key, resolved)
      pushToFirestore(key, resolved)
    },
    [key],
  )

  return [value, set]
}

/** Remove a key everywhere: this device's cache and the shared document. */
export function removeStored(key) {
  try {
    localStorage.removeItem(PREFIX + key)
  } catch {
    /* storage disabled */
  }
  deleteDoc(doc(db, COLLECTION, key)).catch(() => {})
}

const fillMaps = (raw, fields) =>
  Object.fromEntries(fields.map((f) => [f, (raw && raw[f]) || {}]))

/**
 * useSharedMaps — shared state for collections that several screens edit at the
 * same time. The value is `{ [field]: { [id]: record } }`, and each record is
 * its own field in the Firestore document (as a JSON string), so a save only
 * touches the records that changed. Two people moving different cards both keep
 * their change, where useLocalState would keep only the last writer's copy.
 *
 * Returns [value, update]. `update(fn)` applies `fn(value)` and returns the
 * previous version of every record it changed (`undefined` = didn't exist), or
 * null when nothing changed. `fields` must be a stable array.
 */
export function useSharedMaps(key, fields) {
  const [value, setValue] = useState(() => fillMaps(readStored(key, null), fields))
  const ref = useRef(value)

  useEffect(() => {
    let synced = false
    return onSnapshot(
      doc(db, COLLECTION, key),
      { includeMetadataChanges: true },
      (snap) => {
        // Until the server has answered, a snapshot holds only the records
        // written from this screen, so it can't replace the cached copy.
        if (!snap.metadata.fromCache) synced = true
        if (!synced || !snap.exists()) return
        const data = snap.data()
        const prev = ref.current
        let changed = false
        const next = {}
        for (const f of fields) {
          next[f] = {}
          for (const [id, json] of Object.entries(data[f] || {})) {
            const old = prev[f][id]
            // Keep unchanged records identical so their cards don't re-render.
            if (old && JSON.stringify(old) === json) {
              next[f][id] = old
              continue
            }
            try {
              next[f][id] = JSON.parse(json)
              changed = true
            } catch {
              /* malformed record — skip it */
            }
          }
          if (Object.keys(prev[f]).some((id) => !(id in next[f]))) changed = true
        }
        if (!changed) return
        ref.current = next
        writeStored(key, next)
        setValue(next)
      },
      () => {
        /* offline / permission error — keep working from the cache */
      },
    )
  }, [key, fields])

  const update = useCallback(
    (fn) => {
      const prev = ref.current
      const next = fn(prev)
      const before = {}
      const patch = {}
      for (const f of fields) {
        for (const id of new Set([...Object.keys(prev[f]), ...Object.keys(next[f])])) {
          if (prev[f][id] === next[f][id]) continue
          before[f] = { ...before[f], [id]: prev[f][id] }
          patch[f] = {
            ...patch[f],
            [id]: next[f][id] ? JSON.stringify(next[f][id]) : deleteField(),
          }
        }
      }
      if (!Object.keys(patch).length) return null
      ref.current = next
      setValue(next)
      writeStored(key, next)
      setDoc(doc(db, COLLECTION, key), patch, { merge: true }).catch(() => {})
      return before
    },
    [key, fields],
  )

  return [value, update]
}
