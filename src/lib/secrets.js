// Encrypts private text (gift card numbers and access codes) with the household
// code. The code is never stored: entering it re-derives the key, and a wrong
// code simply fails to decrypt. Each saved secret is { salt, iv, data, iterations }.
//
// Strength is limited by the code: a short one can be guessed by trying every
// combination against a copy of the data. The slow key derivation raises the
// cost of each guess; more digits raise it far more.
const ITERATIONS = 600_000

export const MIN_CODE = 4
export const MAX_CODE = 12
export const MAX_SECRET = 32

const toBase64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

// Deriving a key takes about half a second, so keep them (in memory only) while
// unlocked. Secrets that share a salt then open instantly.
const keys = new Map()
export const forgetKeys = () => keys.clear()

function getKey(code, salt, iterations) {
  const id = `${code}:${salt}:${iterations}`
  if (!keys.has(id)) keys.set(id, deriveKey(code, salt, iterations))
  return { id, key: keys.get(id) }
}

async function deriveKey(code, salt, iterations) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(salt), iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export const newSalt = () => toBase64(crypto.getRandomValues(new Uint8Array(16)))

export async function encryptSecret(text, code, salt) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  // Pad so the stored size doesn't give away how long the text is.
  const bytes = new TextEncoder().encode(text.padEnd(MAX_SECRET))
  const key = await getKey(code, salt, ITERATIONS).key
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes)
  return { salt, iv: toBase64(iv), data: toBase64(data), iterations: ITERATIONS }
}

/** The text, or null when the code is wrong. */
export async function decryptSecret(saved, code) {
  const { id, key } = getKey(code, saved.salt, saved.iterations)
  try {
    const bytes = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(saved.iv) },
      await key,
      fromBase64(saved.data),
    )
    return new TextDecoder().decode(bytes).trimEnd()
  } catch {
    keys.delete(id)
    return null // AES-GCM rejects the wrong key
  }
}
