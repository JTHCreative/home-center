import { useState } from 'react'
import Card, { PageHeader } from '../components/Card.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import DateField from '../components/DateField.jsx'
import { BoxIcon, GiftIcon, PlusIcon, TrashIcon } from '../components/Icons.jsx'
import Modal, { Button, fieldClass } from '../components/Modal.jsx'
import Tabs from '../components/Tabs.jsx'
import { isoDate, parseLocalDate } from '../lib/dates.js'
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

// --- Gift cards ---------------------------------------------------------------
// Shape: { id, store, balance, original, last4, expires, note }. Amounts are
// dollars; `original` is null and `expires` is '' when unknown. Deliberately no
// full card number or PIN: app state is readable by anyone with the project
// config (see README), and those two are all it takes to spend a card.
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

  const sorted = [...cards].sort(byExpiryThenStore)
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
      expires: '',
      note: '',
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
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-sm text-gray-400">Total available</div>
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
    <Card className={`flex flex-col ${empty ? 'opacity-60' : ''}`}>
      <button
        type="button"
        onClick={onEdit}
        aria-label={`Edit ${card.store} gift card`}
        className="flex-1 text-left active:opacity-70"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
            <GiftIcon className="h-5 w-5" />
          </span>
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
            <div className="h-full rounded-full bg-accent" style={{ width: `${pctLeft}%` }} />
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
      {!empty && (
        <Button variant="ghost" className="mt-4 w-full" onClick={onSpend}>
          Spend
        </Button>
      )}
    </Card>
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

function GiftCardModal({ draft, setDraft, isExisting, onClose, onSave, onDelete }) {
  const [confirming, setConfirming] = useState(false)
  const set = (patch) => setDraft({ ...draft, ...patch })
  const store = draft.store.trim()
  const balance = parseAmount(draft.balance)
  const original = parseAmount(draft.original)
  const originalOk = draft.original === '' || original != null
  const valid = store && balance != null && originalOk

  const save = () => {
    if (!valid) return
    onSave({
      ...draft,
      store,
      balance,
      // A new card's starting value defaults to its balance, so spending shows
      // progress. Clearing the field on an existing card leaves it unknown.
      original: original ?? (isExisting ? null : balance),
      note: draft.note.trim(),
    })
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
      {/* Extra room while the date popover is open, so the sheet doesn't clip it. */}
      <div className="grid gap-4 has-[[aria-expanded=true]]:pb-80 md:grid-cols-2">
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
      <p className="mt-4 text-xs text-gray-500">
        Keep full card numbers and PINs off this page — anyone who can open Home Center could use
        them.
      </p>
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
// Anything else worth counting. Shape: { id, name, qty, location }.
const NO_LOCATION = 'No location'

function Items() {
  const [items, setItems] = useLocalState('inventory-items', [])
  const [draft, setDraft] = useState(null) // item being added/edited, qty as text

  const locations = [...new Set(items.map((i) => i.location).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  )
  const groups = [...locations, '']
    .map((location) => ({
      location,
      list: items
        .filter((i) => i.location === location)
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .filter((g) => g.list.length > 0)

  const step = (id, by) =>
    setItems((list) => list.map((i) => (i.id === id ? { ...i, qty: Math.max(0, i.qty + by) } : i)))

  return (
    <>
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div className="text-sm text-gray-400">
          {items.length} {items.length === 1 ? 'item' : 'items'} tracked
        </div>
        <AddButton
          onClick={() => setDraft({ id: crypto.randomUUID(), name: '', qty: '1', location: '' })}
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

      {groups.map(({ location, list }) => (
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
                  <BoxIcon className="h-5 w-5 flex-shrink-0 text-gray-500" />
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

function ItemModal({ draft, setDraft, locations, isExisting, onClose, onSave, onDelete }) {
  const [confirming, setConfirming] = useState(false)
  const set = (patch) => setDraft({ ...draft, ...patch })
  const name = draft.name.trim()
  const valid = name && /^\d+$/.test(draft.qty)
  const save = () =>
    valid && onSave({ ...draft, name, qty: Number(draft.qty), location: draft.location.trim() })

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
        <Field label="Where it’s kept (optional)">
          <input
            aria-label="Where it’s kept"
            className={fieldClass}
            placeholder="e.g. Garage"
            value={draft.location}
            onChange={(e) => set({ location: e.target.value })}
          />
          {locations.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {locations.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => set({ location: l })}
                  className={`rounded-xl px-3 py-2 text-xs font-semibold active:scale-95 ${
                    draft.location === l ? 'bg-accent/15 text-accent' : 'bg-white/5 text-gray-400'
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
        </Field>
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
