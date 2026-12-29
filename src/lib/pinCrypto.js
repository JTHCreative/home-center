// Encrypts gift card PINs with a numeric code the household picks. The code is
// never stored: entering it re-derives the key, and a wrong code simply fails
// to decrypt. Each PIN is self-contained ({ salt, iv, data, iterations }), so
// there is no separate "lock" record that could get out of sync across devices.
//
// Strength is limited by the code: a short one can be guessed by trying every
// combination against a copy of the data. The slow key derivation raises the
// cost of each guess; more digits raise it far more.
const ITERATIONS = 600_000

export const MIN_CODE = 4
export const MAX_CODE = 12
export const MAX_PIN = 12

const toBase64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

async function deriveKey(code, salt, iterations) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function encryptPin(pin, code) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(code, salt, ITERATIONS)
  // Pad so the stored size doesn't give away how long the PIN is.
  const text = new TextEncoder().encode(pin.padEnd(MAX_PIN))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, text)
  return { salt: toBase64(salt), iv: toBase64(iv), data: toBase64(data), iterations: ITERATIONS }
}

/** The PIN, or null when the code is wrong. */
export async function decryptPin(saved, code) {
  const key = await deriveKey(code, fromBase64(saved.salt), saved.iterations)
  try {
    const text = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(saved.iv) },
      key,
      fromBase64(saved.data),
    )
    return new TextDecoder().decode(text).trimEnd()
  } catch {
    return null // AES-GCM rejects the wrong key
  }
}
