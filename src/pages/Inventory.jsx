import { useEffect, useState } from 'react'
import Card, { PageHeader } from '../components/Card.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import DateField from '../components/DateField.jsx'
import { PlusIcon, TrashIcon } from '../components/Icons.jsx'
import { MEMBER_COLORS } from '../components/Member.jsx'
import Modal, { Button, fieldClass } from '../components/Modal.jsx'
import PinPad from '../components/PinPad.jsx'
import Tabs from '../components/Tabs.jsx'
import { isoDate, parseLocalDate } from '../lib/dates.js'
import { INVENTORY_ICONS, distinct, matchExisting } from '../lib/inventory.js'
import { MAX_PIN, decryptPin, encryptPin } from '../lib/pinCrypto.js'
import { useLocalState } from '../lib/storage.js'

const TABS = [
  { id: 'gift-cards', label: 'Gift Cards' },
  { id: 'items', label: 'Items' },
]

export default function Inventory() {
  const [tab, setTab] = useState('gift-cards')
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Inventory" subtitle="What we have on hand">
        <Tabs tabs={TABS} active={tab} onChange={setTab} />
      </PageHeader>
      {tab === 'gift-cards' ? <GiftCards /> : <Items />}
    </div>
  )
}

// --- Shared helpers -----------------------------------------------------------
const upsert = (list, item) =>
  list.some((x) => x.id === item.id)
    ? list.map((x) => (x.id === item.id ? item : x))
    : [...list, item]

function Field({ label, children }) {
  return (
    <div>
      <div className="mb-1 text-xs text-gray-500">{label}</div>
      {children}
    </div>
  )
}

function AddButton({ children, onClick }) {
  return (
    <Button onClick={onClick}>
      <span className="flex items-center gap-2">
        <PlusIcon className="h-5 w-5" /> {children}
      </span>
    </Button>
  )
}

// Gift cards and items share optional { color, icon, group }. All three may be
// missing on older records: no color means the theme accent, no icon means the
// tab's default, and no group means it only shows under All.
function ItemIcon({ entry, fallback }) {
  const Icon = INVENTORY_ICONS[entry.icon] || INVENTORY_ICONS[fallback]
  return (
    <span
      className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent"
      style={entry.color ? { backgroundColor: `${entry.color}26`, color: entry.color } : undefined}
    >
      <Icon className="h-5 w-5" />
    </span>
  )
}

const chipClass = (on) =>
  `rounded-xl px-3 py-2 text-xs font-semibold active:scale-95 ${
    on ? 'bg-accent/15 text-accent' : 'bg-white/5 text-gray-400'
  }`

// Text input with tap-to-fill chips for values already in use.
function SuggestField({ label, name, value, options, placeholder, onChange }) {
  return (
    <Field label={label}>
      <input
        aria-label={name}
        className={fieldClass}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {options.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {options.map((o) => (
            <button key={o} type="button" onClick={() => onChange(o)} className={chipClass(value === o)}>
              {o}
            </button>
          ))}
        </div>
      )}
    </Field>
  )
}

function AppearanceFields({ draft, set, groups, fallbackIcon, groupHint }) {
  const icon = INVENTORY_ICONS[draft.icon] ? draft.icon : fallbackIcon
  return (
    <>
      <SuggestField
        label="Group (optional)"
        name="Group"
        value={draft.group || ''}
        options={groups}
        placeholder={groupHint}
        onChange={(group) => set({ group })}
      />
      <Field label="Color">
        <div className="flex flex-wrap gap-2">
          {['', ...MEMBER_COLORS].map((c) => {
            const on = (draft.color || '') === c
            return (
              <button
                key={c}
                type="button"
                onClick={() => set({ color: c })}
                aria-label={c ? `Color ${c}` : 'Default color'}
                aria-pressed={on}
                className="h-10 w-10 rounded-full bg-accent active:scale-90"
                style={{
                  backgroundColor: c || undefined,
                  outline: on ? '2px solid white' : 'none',
                  outlineOffset: '2px',
                }}
              />
            )
          })}
        </div>
      </Field>
      <Field label="Icon">
        <div className="flex flex-wrap gap-2">
          {Object.entries(INVENTORY_ICONS).map(([name, Icon]) => {
            const on = icon === name
            return (
              <button
                key={name}
                type="button"
                onClick={() => set({ icon: name })}
                aria-label={`Icon ${name}`}
                aria-pressed={on}
                className={`flex h-11 w-11 items-center justify-center rounded-xl active:scale-90 ${
                  on ? 'bg-accent/15 text-accent shadow-glow' : 'bg-white/5 text-gray-400'
                }`}
              >
                <Icon className="h-6 w-6" />
              </button>
            )
          })}
        </div>
      </Field>
    </>
  )
}

// Selected group ('' = All) for a list. Falls back to All if the group empties
// out, e.g. its last card was deleted or moved.
function useGroupFilter(list) {
  const [picked, setPicked] = useState('')
  const groups = distinct(list, 'group')
  const group = groups.includes(picked) ? picked : ''
  const shown = group ? list.filter((x) => x.group === group) : list
  return { groups, group, setGroup: setPicked, shown }
}

function GroupFilter({ groups, group, onChange }) {
  if (groups.length === 0) return null
  return (
    <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter by group">
      {['', ...groups].map((g) => (
        <button
          key={g}
          type="button"
          aria-pressed={g === group}
          onClick={() => onChange(g)}
          className={`max-w-full truncate rounded-xl px-5 py-3 text-sm font-semibold active:scale-[0.97] ${
            g === group ? 'bg-accent/15 text-accent shadow-glow' : 'bg-white/5 text-gray-400'
          }`}
        >
          {g || 'All'}
        </button>
      ))}
    </div>
  )
}

// --- Gift cards ---------------------------------------------------------------
// Shape: { id, store, balance, original, last4, pin, expires, note } plus the shared
// { color, icon, group }. Amounts are
// dollars; `original` is null and `expires` is '' when unknown. Deliberately no
// full card number: app state is readable by anyone with the project config (see
// README), and a full number plus the PIN is all it takes to spend a card.
// `pin` is encrypted with a code the household picks (see pinCrypto.js), or null.
const PIN_VISIBLE_MS = 30_000 // a revealed PIN hides itself again after this
const WRONG_CODE = 'Wrong code. Try again.'

const money = (n) => n.toLocaleString(undefined, { style: 'currency', currency: 'USD' })
const toCents = (n) => Math.round(n * 100) / 100

// Text from an amount field → dollars, or null if blank/invalid/negative.
const parseAmount = (text) => {
  const n = String(text).trim() === '' ? NaN : Number(text)
  return Number.isFinite(n) && n >= 0 ? toCents(n) : null
}

const EXPIRING_SOON_DAYS = 30

// null when the card has no expiry; otherwise its label and urgency.
function expiryInfo(expires) {
  if (!expires) return null
  const date = parseLocalDate(expires)
  const days = Math.round((date - parseLocalDate(isoDate(new Date()))) / 864e5)
  const label = date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
  if (days < 0) return { expired: true, soon: false, label: `Expired ${label}` }
  return { expired: false, soon: days <= EXPIRING_SOON_DAYS, label: `Expires ${label}` }
}

// Soonest to expire first (use those up), then alphabetical.
const byExpiryThenStore = (a, b) =>
  (a.expires || '9999').localeCompare(b.expires || '9999') || a.store.localeCompare(b.store)

const sumBalance = (cards) => toCents(cards.reduce((sum, c) => sum + c.balance, 0))

function GiftCards() {
  const [cards, setCards] = useLocalState('gift-cards', [])
  const [draft, setDraft] = useState(null) // card being added/edited, amounts as text
  const [spendId, setSpendId] = useState(null)

  const { groups, group, setGroup, shown } = useGroupFilter(cards)

  const sorted = [...shown].sort(byExpiryThenStore)
  const withValue = sorted.filter((c) => c.balance > 0)
  const active = withValue.filter((c) => !expiryInfo(c.expires)?.expired)
  const expired = withValue.filter((c) => expiryInfo(c.expires)?.expired)
  const used = sorted.filter((c) => c.balance <= 0)

  const openNew = () =>
    setDraft({
      id: crypto.randomUUID(),
      store: '',
      balance: '',
      original: '',
      last4: '',
      pin: null,
      expires: '',
      note: '',
      color: '',
      icon: 'gift',
      group, // adding from inside a group files the card there
    })
  const openEdit = (c) =>
    setDraft({ ...c, balance: String(c.balance), original: c.original == null ? '' : String(c.original) })

  const spend = (amount) => {
    setCards((list) =>
      list.map((c) =>
        c.id === spendId ? { ...c, balance: Math.max(0, toCents(c.balance - amount)) } : c,
      ),
    )
    setSpendId(null)
  }

  const section = (title, list) =>
    list.length > 0 && (
      <section className="mt-6">
        {title && <h2 className="mb-3 text-sm font-semibold text-gray-400">{title}</h2>}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((c) => (
            <GiftCard key={c.id} card={c} onEdit={() => openEdit(c)} onSpend={() => setSpendId(c.id)} />
          ))}
        </div>
      </section>
    )

  return (
    <>
      <GroupFilter groups={groups} group={group} onChange={setGroup} />
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="break-words text-sm text-gray-400">
            {group ? `${group} total` : 'Total available'}
          </div>
          <div className="font-mono text-4xl font-bold text-white">{money(sumBalance(active))}</div>
          <div className="mt-1 text-sm text-gray-500">
            {active.length} {active.length === 1 ? 'card' : 'cards'} with a balance
            {expired.length > 0 && ` · ${money(sumBalance(expired))} expired, not counted`}
          </div>
        </div>
        <AddButton onClick={openNew}>Add Gift Card</AddButton>
      </Card>

      {cards.length === 0 && (
        <Card className="mt-6 text-sm text-gray-500">
          No gift cards yet. Tap “Add Gift Card” to enter a store and how much is on it. When you use
          one, tap “Spend” and the balance is updated for you.
        </Card>
      )}
      {section(null, active)}
      {section('Expired', expired)}
      {section('Used up', used)}

      {draft && (
        <GiftCardModal
          draft={draft}
          setDraft={setDraft}
          cards={cards}
          groups={groups}
          isExisting={cards.some((c) => c.id === draft.id)}
          onClose={() => setDraft(null)}
          onSave={(card) => {
            setCards((list) => upsert(list, card))
            setDraft(null)
          }}
          onDelete={() => {
            setCards((list) => list.filter((c) => c.id !== draft.id))
            setDraft(null)
          }}
        />
      )}
      <SpendModal
        key={spendId}
        card={cards.find((c) => c.id === spendId)}
        onClose={() => setSpendId(null)}
        onSpend={spend}
      />
    </>
  )
}

function GiftCard({ card, onEdit, onSpend }) {
  const expiry = expiryInfo(card.expires)
  const empty = card.balance <= 0
  const pctLeft = card.original > 0 ? Math.min(100, (card.balance / card.original) * 100) : null
  return (
    <Card
      className={`flex flex-col ${empty ? 'opacity-60' : ''}`}
      style={card.color ? { borderColor: `${card.color}66` } : undefined}
    >
      <button
        type="button"
        onClick={onEdit}
        aria-label={`Edit ${card.store} gift card`}
        className="flex-1 text-left active:opacity-70"
      >
        <div className="flex items-center gap-3">
          <ItemIcon entry={card} fallback="gift" />
          <div className="min-w-0">
            <div className="truncate text-base font-semibold text-white">{card.store}</div>
            {card.last4 && <div className="font-mono text-xs text-gray-500">•••• {card.last4}</div>}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-baseline gap-x-2">
          <span className="font-mono text-3xl font-bold text-white">{money(card.balance)}</span>
          {card.original != null && (
            <span className="text-sm text-gray-500">of {money(card.original)}</span>
          )}
        </div>
        {pctLeft != null && (
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-accent"
              style={{ width: `${pctLeft}%`, backgroundColor: card.color || undefined }}
            />
          </div>
        )}
        {expiry && (
          <div
            className={`mt-3 text-sm ${
              !empty && (expiry.expired || expiry.soon) ? 'font-semibold text-loss' : 'text-gray-400'
            }`}
          >
            {expiry.label}
          </div>
        )}
        {card.note && <div className="mt-1 break-words text-sm text-gray-400">{card.note}</div>}
      </button>
      {card.pin && <CardPin key={card.pin.data} card={card} />}
      {!empty && (
        <Button variant="ghost" className="mt-4 w-full" onClick={onSpend}>
          Spend
        </Button>
      )}
    </Card>
  )
}

// PIN row on a card: dots until the code is entered, then hidden again after a
// short while (or on a tap of Hide).
function CardPin({ card }) {
  const [asking, setAsking] = useState(false)
  const [pin, setPin] = useState(null) // decrypted PIN while it's showing
  useEffect(() => {
    if (pin == null) return
    const id = setTimeout(() => setPin(null), PIN_VISIBLE_MS)
    return () => clearTimeout(id)
  }, [pin])

  const unlock = async (code) => {
    const text = await decryptPin(card.pin, code)
    if (text == null) return WRONG_CODE
    setAsking(false)
    setPin(text)
  }

  const visible = pin != null
  return (
    <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-border px-4 py-2">
      <div className="min-w-0">
        <div className="text-xs text-gray-500">PIN</div>
        <div className="break-all font-mono text-lg font-bold text-white">{visible ? pin : '••••'}</div>
      </div>
      <button
        type="button"
        onClick={() => (visible ? setPin(null) : setAsking(true))}
        aria-label={`${visible ? 'Hide' : 'Show'} ${card.store} PIN`}
        className="flex-shrink-0 rounded-xl px-3 py-3 text-sm font-semibold text-accent active:scale-95"
      >
        {visible ? 'Hide' : 'Show'}
      </button>
      {asking && (
        <PinPad title={`Unlock ${card.store} PIN`} onSubmit={unlock} onCancel={() => setAsking(false)} />
      )}
    </div>
  )
}

// PIN in the add/edit form. A saved PIN (`locked`) needs the code before it can
// be seen or changed, but can be removed without it — the way out if the code is
// forgotten. Masked with CSS rather than type="password" so browsers don't offer
// to save it as a login.
function PinField({ locked, masked, value, onChange, onUnlock, onRemove }) {
  const [asking, setAsking] = useState(false)
  if (locked) {
    return (
      <div className="flex gap-2">
        <div className={`${fieldClass} min-w-0`}>••••</div>
        <Button variant="ghost" aria-label="Unlock PIN" onClick={() => setAsking(true)}>
          Unlock
        </Button>
        <Button variant="ghost" aria-label="Remove PIN" onClick={onRemove}>
          Remove
        </Button>
        {asking && (
          <PinPad
            title="Unlock PIN"
            hint="Forgot it? Codes can’t be recovered. Remove the PIN from each card, then add it again with a new code."
            onSubmit={onUnlock}
            onCancel={() => setAsking(false)}
          />
        )}
      </div>
    )
  }
  return (
    <input
      aria-label="PIN"
      inputMode="numeric"
      autoComplete="off"
      className={fieldClass}
      style={masked ? { WebkitTextSecurity: 'disc' } : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, MAX_PIN))}
    />
  )
}

// Asks for the code to encrypt a new PIN with. When another card already has a
// PIN (`existing`), the code must match it so one code opens them all;
// otherwise this is the first PIN and the code is chosen here, entered twice.
function SaveCodePad({ existing, onCode, onCancel }) {
  const [chosen, setChosen] = useState(null)
  if (existing) {
    return (
      <PinPad
        title="Enter your code"
        hint="The same code that unlocks your other PINs."
        onSubmit={async (code) => {
          if ((await decryptPin(existing, code)) == null) return WRONG_CODE
          await onCode(code)
        }}
        onCancel={onCancel}
      />
    )
  }
  return (
    <PinPad
      title={chosen ? 'Enter it again' : 'Choose a code'}
      hint={
        chosen
          ? 'Just to make sure it’s right.'
          : '4–12 digits, used to unlock every PIN. Longer is harder to guess. It can’t be recovered if forgotten.'
      }
      onSubmit={async (code) => {
        if (!chosen) {
          setChosen(code)
          return
        }
        if (code !== chosen) {
          setChosen(null)
          return 'Those didn’t match. Start again.'
        }
        await onCode(code)
      }}
      onCancel={onCancel}
    />
  )
}

function AmountInput(props) {
  return (
    <input
      type="number"
      inputMode="decimal"
      min="0"
      step="0.01"
      placeholder="0.00"
      className={fieldClass}
      {...props}
    />
  )
}

function GiftCardModal({ draft, setDraft, cards, groups, isExisting, onClose, onSave, onDelete }) {
  const [confirming, setConfirming] = useState(false)
  const [pinText, setPinText] = useState('') // decrypted PIN being typed/edited
  const [code, setCode] = useState(null) // known once a saved PIN is unlocked
  const [askingCode, setAskingCode] = useState(false)
  const [saving, setSaving] = useState(false)
  const locked = Boolean(draft.pin) && code == null
  const set = (patch) => setDraft({ ...draft, ...patch })
  const store = draft.store.trim()
  const balance = parseAmount(draft.balance)
  const original = parseAmount(draft.original)
  const originalOk = draft.original === '' || original != null
  const valid = store && balance != null && originalOk && !saving
  // A saved PIN to check the code against. This card's own counts unless it was
  // just removed.
  const existingPin = draft.pin || cards.find((c) => c.pin && c.id !== draft.id)?.pin

  const saveWithPin = (pin) =>
    onSave({
      ...draft,
      pin,
      store,
      balance,
      // A new card's starting value defaults to its balance, so spending shows
      // progress. Clearing the field on an existing card leaves it unknown.
      original: original ?? (isExisting ? null : balance),
      note: draft.note.trim(),
      group: matchExisting(draft.group, groups),
    })
  const encryptAndSave = async (withCode) => saveWithPin(await encryptPin(pinText, withCode))
  const save = async () => {
    if (!valid) return
    if (locked) saveWithPin(draft.pin)
    else if (!pinText) saveWithPin(null)
    else if (code) {
      setSaving(true)
      await encryptAndSave(code)
    } else setAskingCode(true)
  }
  const unlockPin = async (entered) => {
    const text = await decryptPin(draft.pin, entered)
    if (text == null) return WRONG_CODE
    setPinText(text)
    setCode(entered)
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={isExisting ? 'Edit Gift Card' : 'New Gift Card'}
      footer={
        <>
          {isExisting && (
            <Button variant="danger" aria-label="Delete gift card" onClick={() => setConfirming(true)}>
              <TrashIcon className="h-5 w-5" />
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!valid} className="disabled:opacity-40">
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Store">
          <input
            autoFocus
            aria-label="Store"
            className={fieldClass}
            placeholder="e.g. Target, Starbucks"
            value={draft.store}
            onChange={(e) => set({ store: e.target.value })}
          />
        </Field>
        <Field label="Current balance ($)">
          <AmountInput
            aria-label="Current balance"
            value={draft.balance}
            onChange={(e) => set({ balance: e.target.value })}
          />
        </Field>
        <Field label="Original value ($, optional)">
          <AmountInput
            aria-label="Original value"
            placeholder={isExisting ? '0.00' : 'Same as balance'}
            value={draft.original}
            onChange={(e) => set({ original: e.target.value })}
          />
        </Field>
        <Field label="Expires (optional)">
          <div className="flex gap-2">
            <DateField
              value={draft.expires}
              onChange={(expires) => set({ expires })}
              ariaLabel="Expiration date"
            />
            {draft.expires && (
              <Button variant="ghost" onClick={() => set({ expires: '' })}>
                Clear
              </Button>
            )}
          </div>
        </Field>
        <Field label="Last 4 digits (optional)">
          <input
            aria-label="Last 4 digits"
            inputMode="numeric"
            maxLength={4}
            className={fieldClass}
            placeholder="1234"
            value={draft.last4}
            onChange={(e) => set({ last4: e.target.value.replace(/\D/g, '').slice(0, 4) })}
          />
        </Field>
        <Field label="PIN (optional)">
          <PinField
            locked={locked}
            masked={code == null}
            value={pinText}
            onChange={setPinText}
            onUnlock={unlockPin}
            onRemove={() => set({ pin: null })}
          />
        </Field>
        <Field label="Note (optional)">
          <input
            aria-label="Note"
            className={fieldClass}
            placeholder="e.g. In the kitchen drawer"
            value={draft.note}
            onChange={(e) => set({ note: e.target.value })}
          />
        </Field>
      </div>
      <div className="mt-4 space-y-4">
        <AppearanceFields
          draft={draft}
          set={set}
          groups={groups}
          fallbackIcon="gift"
          groupHint="e.g. Restaurants, Clothes"
        />
      </div>
      <p className="mt-4 text-xs text-gray-500">
        Don’t put the full card number anywhere on this page. PINs are encrypted with your code, but
        everything else here is not.
      </p>
      {askingCode && (
        <SaveCodePad
          existing={existingPin}
          onCode={encryptAndSave}
          onCancel={() => setAskingCode(false)}
        />
      )}
      <ConfirmDialog
        open={confirming}
        title="Delete gift card?"
        message={`${store || 'This card'} will be removed from your inventory.`}
        onConfirm={onDelete}
        onCancel={() => setConfirming(false)}
      />
    </Modal>
  )
}

function SpendModal({ card, onClose, onSpend }) {
  const [text, setText] = useState('')
  if (!card) return null
  const amount = parseAmount(text)
  const tooMuch = amount != null && amount > card.balance
  const valid = amount > 0 && !tooMuch
  const submit = () => valid && onSpend(amount)

  return (
    <Modal
      open
      size="narrow"
      onClose={onClose}
      title={`Spend from ${card.store}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!valid} className="disabled:opacity-40">
            Update Balance
          </Button>
        </>
      }
    >
      <Field label="Amount spent ($)">
        <div className="flex gap-2">
          <AmountInput
            autoFocus
            aria-label="Amount spent"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
          <Button
            variant="ghost"
            className="flex-shrink-0"
            onClick={() => setText(String(card.balance))}
          >
            All of it
          </Button>
        </div>
      </Field>
      <p className={`mt-3 text-sm ${tooMuch ? 'text-loss' : 'text-gray-400'}`}>
        {tooMuch
          ? `Only ${money(card.balance)} is left on this card.`
          : `${money(card.balance)} now → ${money(toCents(card.balance - (amount ?? 0)))} left`}
      </p>
    </Modal>
  )
}

// --- Items --------------------------------------------------------------------
// Anything else worth counting. Shape: { id, name, qty, location } plus the
// shared { color, icon, group }.
const NO_LOCATION = 'No location'

function Items() {
  const [items, setItems] = useLocalState('inventory-items', [])
  const [draft, setDraft] = useState(null) // item being added/edited, qty as text

  const { groups, group, setGroup, shown } = useGroupFilter(items)
  const locations = distinct(items, 'location')
  const sections = [...locations, '']
    .map((location) => ({
      location,
      list: shown
        .filter((i) => i.location === location)
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .filter((g) => g.list.length > 0)

  const step = (id, by) =>
    setItems((list) => list.map((i) => (i.id === id ? { ...i, qty: Math.max(0, i.qty + by) } : i)))

  return (
    <>
      <GroupFilter groups={groups} group={group} onChange={setGroup} />
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div className="text-sm text-gray-400">
          {shown.length} {shown.length === 1 ? 'item' : 'items'} {group ? `in ${group}` : 'tracked'}
        </div>
        <AddButton
          onClick={() =>
            setDraft({
              id: crypto.randomUUID(),
              name: '',
              qty: '1',
              location: '',
              color: '',
              icon: 'box',
              group,
            })
          }
        >
          Add Item
        </AddButton>
      </Card>

      {items.length === 0 && (
        <Card className="mt-6 text-sm text-gray-500">
          Nothing here yet. Tap “Add Item” to track anything else you keep on hand — batteries, light
          bulbs, paper towels — with a count and where it’s stored.
        </Card>
      )}

      {sections.map(({ location, list }) => (
        <section key={location} className="mt-6">
          <h2 className="mb-3 text-sm font-semibold text-gray-400">{location || NO_LOCATION}</h2>
          <Card className="divide-y divide-border !py-1">
            {list.map((i) => (
              <div key={i.id} className="flex items-center gap-3 py-3">
                <button
                  type="button"
                  onClick={() => setDraft({ ...i, qty: String(i.qty) })}
                  aria-label={`Edit ${i.name}`}
                  className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left active:opacity-70"
                >
                  <ItemIcon entry={i} fallback="box" />
                  <span className="min-w-0 break-words text-base text-white">{i.name}</span>
                  {i.qty === 0 && (
                    <span className="flex-shrink-0 rounded-lg bg-loss/15 px-2 py-1 text-xs font-semibold text-loss">
                      Out
                    </span>
                  )}
                </button>
                <StepButton label={`One less ${i.name}`} disabled={i.qty === 0} onClick={() => step(i.id, -1)}>
                  −
                </StepButton>
                <span className="w-10 text-center font-mono text-lg font-bold text-white">{i.qty}</span>
                <StepButton label={`One more ${i.name}`} onClick={() => step(i.id, 1)}>
                  +
                </StepButton>
              </div>
            ))}
          </Card>
        </section>
      ))}

      {draft && (
        <ItemModal
          draft={draft}
          setDraft={setDraft}
          locations={locations}
          groups={groups}
          isExisting={items.some((i) => i.id === draft.id)}
          onClose={() => setDraft(null)}
          onSave={(item) => {
            setItems((list) => upsert(list, item))
            setDraft(null)
          }}
          onDelete={() => {
            setItems((list) => list.filter((i) => i.id !== draft.id))
            setDraft(null)
          }}
        />
      )}
    </>
  )
}

function StepButton({ label, ...rest }) {
  return (
    <button
      type="button"
      aria-label={label}
      className="h-11 w-11 flex-shrink-0 rounded-xl bg-white/5 text-xl font-semibold text-gray-200 active:scale-95 disabled:opacity-30"
      {...rest}
    />
  )
}

function ItemModal({ draft, setDraft, locations, groups, isExisting, onClose, onSave, onDelete }) {
  const [confirming, setConfirming] = useState(false)
  const set = (patch) => setDraft({ ...draft, ...patch })
  const name = draft.name.trim()
  const valid = name && /^\d+$/.test(draft.qty)
  const save = () =>
    valid &&
    onSave({
      ...draft,
      name,
      qty: Number(draft.qty),
      location: matchExisting(draft.location, locations),
      group: matchExisting(draft.group, groups),
    })

  return (
    <Modal
      open
      size="narrow"
      onClose={onClose}
      title={isExisting ? 'Edit Item' : 'New Item'}
      footer={
        <>
          {isExisting && (
            <Button variant="danger" aria-label="Delete item" onClick={() => setConfirming(true)}>
              <TrashIcon className="h-5 w-5" />
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!valid} className="disabled:opacity-40">
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Item">
          <input
            autoFocus
            aria-label="Item"
            className={fieldClass}
            placeholder="e.g. AA batteries"
            value={draft.name}
            onChange={(e) => set({ name: e.target.value })}
          />
        </Field>
        <Field label="How many">
          <input
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            aria-label="How many"
            className={fieldClass}
            value={draft.qty}
            onChange={(e) => set({ qty: e.target.value })}
          />
        </Field>
        <SuggestField
          label="Where it’s kept (optional)"
          name="Where it’s kept"
          value={draft.location}
          options={locations}
          placeholder="e.g. Garage"
          onChange={(location) => set({ location })}
        />
        <AppearanceFields
          draft={draft}
          set={set}
          groups={groups}
          fallbackIcon="box"
          groupHint="e.g. Cleaning, Tools"
        />
      </div>
      <ConfirmDialog
        open={confirming}
        title="Delete item?"
        message={`${name || 'This item'} will be removed from your inventory.`}
        onConfirm={onDelete}
        onCancel={() => setConfirming(false)}
      />
    </Modal>
  )
}
