import { useEffect, useState } from 'react'
import { doc, onSnapshot } from 'firebase/firestore'
import { db } from './firebase.js'
import { COLLECTION, pushToFirestore, removeStored } from './storage.js'

// Vision-board pictures. Each one is shrunk and stored in its own document
// (Firestore allows 1 MB per document), and cached on the device in IndexedDB
// because a few of them would fill localStorage, which everything else needs.

const MAX_CHARS = 700_000 // data-URL length, comfortably under the 1 MB limit
const keyOf = (id) => `vision-image-${id}`

const memory = new Map() // id -> data URL, for this session

let dbPromise
function openCache() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('home-center-images', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('images')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbPromise
}
async function cache(mode, run) {
  try {
    const store = (await openCache()).transaction('images', mode).objectStore('images')
    const req = run(store)
    return await new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } catch {
    return undefined // no IndexedDB (private window…) — the shared copy still works
  }
}

const decode = (file) =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('unreadable image'))
    }
    img.src = url
  })

// Shrink a picked file until it fits. WebP keeps transparency, but Safari can't
// write it and hands back a PNG, which is fine when that's small enough.
async function shrink(file) {
  const img = await decode(file)
  const w = img.naturalWidth || 800 // SVGs may not carry a size
  const h = img.naturalHeight || 600
  const mayBeClear = /png|webp|gif|svg/.test(file.type)
  for (const [side, quality] of [[1600, 0.82], [1280, 0.78], [1000, 0.72], [700, 0.65], [450, 0.6]]) {
    const scale = Math.min(1, side / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    if (mayBeClear) {
      const src = canvas.toDataURL('image/webp', quality)
      if (src.length <= MAX_CHARS) return { src, w, h }
    }
    // JPEG has no transparency: put white behind instead of black.
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const src = canvas.toDataURL('image/jpeg', quality)
    if (src.length <= MAX_CHARS) return { src, w, h }
  }
  throw new Error('image too large')
}

/** Store a picked image file; resolves to { imgId, w, h } (its natural size). */
export async function saveImage(file) {
  const { src, w, h } = await shrink(file)
  const imgId = crypto.randomUUID()
  memory.set(imgId, src)
  cache('readwrite', (s) => s.put(src, imgId))
  pushToFirestore(keyOf(imgId), { src })
  return { imgId, w, h }
}

export function deleteImage(imgId) {
  removeStored(keyOf(imgId))
  cache('readwrite', (s) => s.delete(imgId))
}

/** After an undo brings a picture back, make sure its shared copy exists too. */
export async function restoreImage(imgId) {
  const src = memory.get(imgId) || (await cache('readonly', (s) => s.get(imgId)))
  if (src) pushToFirestore(keyOf(imgId), { src })
}

/** The data URL of a stored image, or null while it's loading. */
export function useBoardImage(imgId) {
  const [src, setSrc] = useState(() => memory.get(imgId) || null)

  useEffect(() => {
    let live = true
    let unsub = () => {}
    const show = (value) => {
      memory.set(imgId, value)
      if (live) setSrc(value)
    }
    const load = async () => {
      if (memory.has(imgId)) return show(memory.get(imgId))
      const cached = await cache('readonly', (s) => s.get(imgId))
      if (cached) return show(cached)
      if (!live) return
      // Listen rather than fetch: the card can arrive before its picture does.
      unsub = onSnapshot(
        doc(db, COLLECTION, keyOf(imgId)),
        (snap) => {
          const json = snap.data()?.json
          if (!json) return
          const value = JSON.parse(json).src
          show(value)
          cache('readwrite', (s) => s.put(value, imgId))
          unsub()
        },
        () => {},
      )
    }
    load()
    return () => {
      live = false
      unsub()
    }
  }, [imgId])

  return src
}
