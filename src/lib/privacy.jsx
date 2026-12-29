/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useState } from 'react'
import PinPad from '../components/PinPad.jsx'
import { decryptPin, encryptPin } from './pinCrypto.js'
import { useLocalState } from './storage.js'

// One household code for everything private. Entering it once unlocks private
// pages, their dashboard modules, and gift card PINs on this device until it's
// locked by hand, left idle, or reloaded.
//
// Stored as 'privacy-lock': { check, pages }. `check` is a known word encrypted
// with the code, so a code can be verified without being saved; `pages` lists
// the private page ids. The code itself only lives in memory while unlocked.
//
// Gift card PINs are really encrypted. Private pages are only hidden on screen:
// their data is stored like everything else (see README).
const IDLE_MS = 5 * 60_000
const CHECK_WORD = 'ok'
const WRONG_CODE = 'Wrong code. Try again.'
const NO_CARDS = []

const PrivacyContext = createContext(null)

export function PrivacyProvider({ children }) {
  const [lock, setLock] = useLocalState('privacy-lock', null)
  const [cards, setCards] = useLocalState('gift-cards', NO_CARDS)
  const [session, setSession] = useState(null) // { code, check } once entered
  const [request, setRequest] = useState(null) // open pad: { change, resolve }

  // Changing the code on any device replaces `check`, which locks the others.
  const unlocked = Boolean(lock && session?.check === lock.check.data)
  const code = unlocked ? session.code : null
  const isHidden = (pageId) => !unlocked && Boolean(lock?.pages.includes(pageId))

  // Lock after a stretch without touches. Compares clock times, since timers
  // don't run while a tablet sleeps.
  useEffect(() => {
    if (!unlocked) return
    let last = Date.now()
    const check = () => Date.now() - last >= IDLE_MS && setSession(null)
    const onActivity = () => {
      check()
      last = Date.now()
    }
    const events = ['pointerdown', 'keydown', 'scroll']
    events.forEach((e) => window.addEventListener(e, onActivity, true))
    document.addEventListener('visibilitychange', check)
    const id = setInterval(check, 10_000)
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity, true))
      document.removeEventListener('visibilitychange', check)
      clearInterval(id)
    }
  }, [unlocked])

  const openPad = (change) =>
    new Promise((resolve) => {
      request?.resolve(null)
      setRequest({ change, resolve })
    })
  // Resolves to the code, asking for it (or for a first one) when needed; null
  // if the pad is cancelled.
  const requestUnlock = () => (unlocked ? Promise.resolve(code) : openPad(false))
  const changeCode = () => openPad(true)

  const finish = (result) => {
    request.resolve(result)
    setRequest(null)
  }
  const enterCode = async (entered) => {
    if ((await decryptPin(lock.check, entered)) !== CHECK_WORD) return WRONG_CODE
    setSession({ code: entered, check: lock.check.data })
    finish(entered)
  }
  // PINs saved before there was an app-wide code already have one: adopt it.
  const existingPin = cards.find((c) => c.pin)?.pin
  const saveCode = async (entered) => {
    const check = await encryptPin(CHECK_WORD, entered)
    if (lock) {
      // Changing the code: move every saved PIN over to the new one first.
      const moved = new Map()
      await Promise.all(
        cards
          .filter((c) => c.pin)
          .map(async (c) => {
            const pin = await decryptPin(c.pin, code)
            if (pin != null) moved.set(c.pin.data, await encryptPin(pin, entered))
          }),
      )
      if (moved.size > 0) {
        setCards((list) => list.map((c) => ({ ...c, pin: moved.get(c.pin?.data) ?? c.pin })))
      }
    }
    setLock((l) => ({ pages: [], ...l, check }))
    setSession({ code: entered, check: check.data })
    finish(entered)
  }

  const cancel = () => finish(null)
  let pad = null
  if (request && lock && !request.change) {
    pad = <PinPad key="enter" title="Enter your code" onSubmit={enterCode} onCancel={cancel} />
  } else if (request && !lock && existingPin) {
    pad = (
      <PinPad
        key="adopt"
        title="Enter your code"
        hint="The one you chose for gift card PINs. It now covers everything private. Forgot it? Remove the PIN from each card, then try again."
        onSubmit={async (entered) =>
          (await decryptPin(existingPin, entered)) == null ? WRONG_CODE : saveCode(entered)
        }
        onCancel={cancel}
      />
    )
  } else if (request) {
    pad = <ChooseCodePad key="choose" onCode={saveCode} onCancel={cancel} />
  }

  return (
    <PrivacyContext.Provider
      value={{
        hasCode: Boolean(lock),
        unlocked,
        isHidden,
        requestUnlock,
        changeCode,
        lockNow: () => setSession(null),
        privatePages: lock?.pages ?? [],
        setPagePrivate: (id, on) =>
          setLock((l) => ({ ...l, pages: [...l.pages.filter((p) => p !== id), ...(on ? [id] : [])] })),
      }}
    >
      {children}
      {pad}
    </PrivacyContext.Provider>
  )
}

// Pick a new code, entered twice.
function ChooseCodePad({ onCode, onCancel }) {
  const [chosen, setChosen] = useState(null)
  return (
    <PinPad
      title={chosen ? 'Enter it again' : 'Choose a code'}
      hint={
        chosen
          ? 'Just to make sure it’s right.'
          : '4–12 digits, for everything private in Home Center. Longer is harder to guess. It can’t be recovered if forgotten.'
      }
      onSubmit={async (entered) => {
        if (!chosen) {
          setChosen(entered)
          return
        }
        if (entered !== chosen) {
          setChosen(null)
          return 'Those didn’t match. Start again.'
        }
        await onCode(entered)
      }}
      onCancel={onCancel}
    />
  )
}

export function usePrivacy() {
  const ctx = useContext(PrivacyContext)
  if (!ctx) throw new Error('usePrivacy must be used within PrivacyProvider')
  return ctx
}
