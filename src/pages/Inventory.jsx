import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Card, { PageHeader } from '../components/Card.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import DateField from '../components/DateField.jsx'
import IconPicker, { LibraryIcon } from '../components/IconPicker.jsx'
import {
  BoxIcon,
  CheckIcon,
  ChevronDown,
  ChevronUp,
  GiftIcon,
  PlusIcon,
  SortIcon,
  TagIcon,
  TrashIcon,
} from '../components/Icons.jsx'
import { MEMBER_COLORS } from '../components/Member.jsx'
import Modal, { Button, fieldClass } from '../components/Modal.jsx'
import Tabs from '../components/Tabs.jsx'
import { isoDate, parseLocalDate } from '../lib/dates.js'
import { distinct, matchExisting } from '../lib/inventory.js'
import { CARD_SECRETS, usePrivacy } from '../lib/privacy.jsx'
import { MAX_SECRET } from '../lib/secrets.js'
import { useLocalState } from '../lib/storage.js'
import { useMultiSelect } from '../lib/useMultiSelect.js'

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
// missing on older records: no color means the theme accent, no icon (a Lucide name) means the
// tab's default, and no group means it only shows under All.
function ItemIcon({ entry, fallback }) {
  return (
    <span
      className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent"
      style={entry.color ? { backgroundColor: `${entry.color}26`, color: entry.color } : undefined}
    >
      <LibraryIcon name={entry.icon} fallback={fallback} className="h-5 w-5" />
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

// Icon and Color buttons, each opening its own picker, which closes on a pick.
// Shared by the editors and by the bar for changing several entries at once.
function AppearanceButtons({ icon, color, fallbackIcon, disabled, onChange }) {
  const [picking, setPicking] = useState(null) // 'icon' | 'color' | null
  const pick = (patch) => {
    onChange(patch)
    setPicking(null)
  }
  const buttonClass =
    'flex items-center gap-3 rounded-xl bg-white/5 px-4 py-3 text-sm font-semibold text-gray-200 active:scale-95 disabled:opacity-40'

  return (
    <>
      <button type="button" disabled={disabled} onClick={() => setPicking('icon')} className={buttonClass}>
        <LibraryIcon
          name={icon}
          fallback={fallbackIcon}
          className="h-5 w-5 text-accent"
          style={{ color: color || undefined }}
        />
        Icon
      </button>
      <button type="button" disabled={disabled} onClick={() => setPicking('color')} className={buttonClass}>
        <span className="h-5 w-5 rounded-full bg-accent" style={{ backgroundColor: color || undefined }} />
        Color
      </button>

      {/* In the body, so the pickers sit above everything wherever the buttons are. */}
      {createPortal(
        <>
          <IconPicker
            open={picking === 'icon'}
            value={icon}
            onPick={(name) => pick({ icon: name })}
            onClose={() => setPicking(null)}
          />
          <Modal open={picking === 'color'} size="narrow" onClose={() => setPicking(null)} title="Choose a Color">
            <div className="flex flex-wrap gap-4">
              {['', ...MEMBER_COLORS].map((c) => {
                const on = (color || '') === c
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => pick({ color: c })}
                    aria-label={c ? `Color ${c}` : 'Default color'}
                    aria-pressed={on}
                    className="h-12 w-12 rounded-full bg-accent active:scale-90"
                    style={{
                      backgroundColor: c || undefined,
                      outline: on ? '2px solid white' : 'none',
                      outlineOffset: '2px',
                    }}
                  />
                )
              })}
            </div>
          </Modal>
        </>,
        document.body,
      )}
    </>
  )
}

const GOLD = '#E3B341'

// Wraps an entry so it can be picked with press-and-hold; gold when selected.
// `row` keeps the gold inside the edges, for entries that touch each other.
function Selectable({ id, multi, row = false, className = '', children }) {
  const { style, ...handlers } = multi.selectProps(id)
  const on = multi.isSelected(id)
  return (
    <div
      {...handlers}
      data-selected={on}
      className={`relative ${className}`}
      style={{
        ...style,
        ...(on && {
          boxShadow: row ? `inset 0 0 0 2px ${GOLD}` : `0 0 0 2px ${GOLD}, 0 0 16px ${GOLD}55`,
          backgroundColor: `${GOLD}1A`,
        }),
      }}
    >
      {children}
      {on && (
        <span
          role="img"
          aria-label="Selected"
          className={`absolute z-10 flex h-7 w-7 items-center justify-center rounded-full text-bg ${
            row ? 'left-2 top-1' : '-right-2 -top-2'
          }`}
          style={{ backgroundColor: GOLD }}
        >
          <CheckIcon className="h-4 w-4" />
        </span>
      )}
    </div>
  )
}

// Moves several entries at once: into a group, out of one, or into a new one.
function GroupPicker({ groups, value, onPick, onCreate, onClose }) {
  const [adding, setAdding] = useState(false)
  if (adding) return <AddGroupModal onClose={() => setAdding(false)} onAdd={onCreate} />
  return (
    <Modal open size="narrow" onClose={onClose} title="Move to Group">
      <div className="space-y-2">
        {['', ...groups].map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={g === value}
            onClick={() => onPick(g)}
            className={`w-full break-words rounded-xl px-4 py-3 text-left text-base font-semibold active:scale-[0.98] ${
              g === value ? 'bg-accent/15 text-accent' : 'bg-white/5 text-gray-200'
            }`}
          >
            {g || 'No group'}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="flex w-full items-center gap-2 rounded-xl border border-dashed border-border px-4 py-3 text-base font-semibold text-gray-300 active:scale-[0.98]"
        >
          <PlusIcon className="h-5 w-5" /> New Group
        </button>
      </div>
    </Modal>
  )
}

// Shown while selecting: changes every selected entry at once. Works on what's
// visible, so switching groups never changes entries that aren't on screen.
function SelectionBar({ multi, filter, fallbackIcon, noun, setList }) {
  const [grouping, setGrouping] = useState(false)
  if (!multi.selecting) return null
  const chosen = filter.shown.filter((x) => multi.isSelected(x.id))
  const ids = new Set(chosen.map((x) => x.id))
  // The value they all share, or undefined when they differ.
  const common = (key) =>
    new Set(chosen.map((x) => x[key] || '')).size === 1 ? chosen[0][key] || '' : undefined
  const change = (patch) => setList((list) => list.map((x) => (ids.has(x.id) ? { ...x, ...patch } : x)))
  const moveTo = (group) => {
    change({ group })
    setGrouping(false)
  }
  return (
    <div
      role="toolbar"
      aria-label="Change selected"
      className="sticky bottom-0 z-30 mt-6 flex flex-wrap items-center gap-3 rounded-2xl border bg-surface p-3 shadow-lg"
      style={{ borderColor: GOLD }}
    >
      <span className="flex-1 whitespace-nowrap px-2 text-sm font-semibold text-white">
        {chosen.length > 0 ? `${chosen.length} selected` : `Tap ${noun} to select`}
      </span>
      {/* Phones: Done shares the first row; the change buttons get their own. */}
      <div className="order-last flex w-full flex-wrap gap-2 sm:order-none sm:w-auto sm:gap-3 max-sm:[&>button]:px-3">
        <AppearanceButtons
          icon={common('icon')}
          color={common('color')}
          fallbackIcon={fallbackIcon}
          disabled={chosen.length === 0}
          onChange={change}
        />
        <button
          type="button"
          disabled={chosen.length === 0}
          onClick={() => setGrouping(true)}
          className="flex items-center gap-3 rounded-xl bg-white/5 px-4 py-3 text-sm font-semibold text-gray-200 active:scale-95 disabled:opacity-40"
        >
          <TagIcon className="h-5 w-5 text-accent" /> Group
        </button>
      </div>
      <Button onClick={multi.stop}>Done</Button>
      {grouping &&
        createPortal(
          <GroupPicker
            groups={filter.groups}
            value={common('group')}
            onPick={moveTo}
            onCreate={(name) => moveTo(filter.createGroup(name))}
            onClose={() => setGrouping(false)}
          />,
          document.body,
        )}
    </div>
  )
}

function GroupField({ value, groups, onChange }) {
  return (
    <Field label="Group (optional)">
      <select
        aria-label="Group"
        className={fieldClass}
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">No group</option>
        {groups.map((g) => (
          <option key={g} value={g}>
            {g}
          </option>
        ))}
      </select>
      {groups.length === 0 && (
        <p className="mt-1 text-xs text-gray-500">Create groups with “Add Group” on the Inventory page.</p>
      )}
    </Field>
  )
}

// Groups for a list, and the one selected ('' = All, also the fallback if the
// selected group goes away). Created groups are saved under `key` so they exist
// before anything is in them; names found only on entries count too.
function useGroups(key, list) {
  const [created, setCreated] = useLocalState(key, [])
  const [picked, setPicked] = useState('')
  const groups = distinct([...list, ...created.map((group) => ({ group }))], 'group')
  const group = groups.includes(picked) ? picked : ''
  const shown = group ? list.filter((x) => x.group === group) : list
  return {
    groups,
    group,
    shown,
    setGroup: setPicked,
    // Returns the name to use: an existing group's if only the case differs.
    createGroup: (text) => {
      const name = matchExisting(text, groups)
      if (!groups.includes(name)) setCreated((c) => [...c, name])
      return name
    },
    deleteGroup: (name) => setCreated((c) => c.filter((g) => g !== name)),
  }
}

// `children` sits to the right of Add Group.
function GroupBar({ groups, group, setGroup, createGroup, children }) {
  const [adding, setAdding] = useState(false)
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="flex min-w-0 flex-wrap gap-2" role="group" aria-label="Filter by group">
        {['', ...groups].map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={g === group}
            onClick={() => setGroup(g)}
            className={`max-w-full truncate rounded-xl px-5 py-3 text-sm font-semibold active:scale-[0.97] ${
              g === group ? 'bg-accent/15 text-accent shadow-glow' : 'bg-white/5 text-gray-400'
            }`}
          >
            {g || 'All'}
          </button>
        ))}
      </div>
      <div className="flex flex-shrink-0 gap-2">
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="flex flex-shrink-0 items-center gap-2 rounded-xl border border-dashed border-border px-4 py-3 text-sm font-semibold text-gray-300 active:scale-[0.97]"
        >
          <PlusIcon className="h-4 w-4" /> Add Group
        </button>
        {children}
      </div>
      {adding && (
        <AddGroupModal
          onClose={() => setAdding(false)}
          onAdd={(name) => {
            setGroup(createGroup(name))
            setAdding(false)
          }}
        />
      )}
    </div>
  )
}

function AddGroupModal({ onClose, onAdd }) {
  const [name, setName] = useState('')
  // "All" is the filter that shows everything.
  const valid = name.trim() && name.trim().toLowerCase() !== 'all'
  const add = () => valid && onAdd(name)
  return (
    <Modal
      open
      size="narrow"
      onClose={onClose}
      title="New Group"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={add} disabled={!valid} className="disabled:opacity-40">
            Create
          </Button>
        </>
      }
    >
      <Field label="Group name">
        <input
          autoFocus
          aria-label="Group name"
          className={fieldClass}
          placeholder="e.g. Restaurants"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
      </Field>
    </Modal>
  )
}

function EmptyGroup({ group, onDelete }) {
  return (
    <Card className="mt-6 flex flex-wrap items-center justify-between gap-4 text-sm text-gray-500">
      Nothing in {group} yet.
      <Button variant="ghost" onClick={onDelete}>
        Delete Group
      </Button>
    </Card>
  )
}

// --- Gift cards ---------------------------------------------------------------
// Shape: { id, store, balance, original, last4, number, pin, expires, note } plus
// the shared { color, icon, group }. Amounts are dollars; `original` is null and
// `expires` is '' when unknown. `number` and `pin` (shown as "Access code / PIN")
// are encrypted with the household code (see privacy.jsx), or null. Never save
// either as plain text: app state is readable by anyone with the project config
// (see README), and the two together are all it takes to spend a card. `last4` is
// taken from the number and left readable, to tell cards apart while locked.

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

const byStore = (a, b) => a.store.localeCompare(b.store)
const byBalance = (a, b) => a.balance - b.balance || byStore(a, b)
// `compare` is null for the order cards were added in, which is how they're saved.
const CARD_SORTS = [
  { id: 'default', label: 'Default', hint: 'Order added', compare: null },
  { id: 'store-up', label: 'Alphabet', hint: 'A to Z', Arrow: ChevronUp, compare: byStore },
  { id: 'store-down', label: 'Alphabet', hint: 'Z to A', Arrow: ChevronDown, compare: (a, b) => byStore(b, a) },
  { id: 'balance-up', label: 'Balance', hint: 'Low to high', Arrow: ChevronUp, compare: byBalance },
  {
    id: 'balance-down',
    label: 'Balance',
    hint: 'High to low',
    Arrow: ChevronDown,
    compare: (a, b) => b.balance - a.balance || byStore(a, b),
  },
]

function SortMenu({ value, onChange }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="relative">
      <button
        type="button"
        aria-label="Sort"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`flex h-full items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold active:scale-[0.97] ${
          value === 'default' ? 'bg-white/5 text-gray-300' : 'bg-accent/15 text-accent'
        }`}
      >
        <SortIcon className="h-4 w-4" />
        <span className="hidden sm:inline">Sort</span>
      </button>
      {open && (
        <>
          {/* Tap-away backdrop. */}
          <button
            type="button"
            aria-label="Close sort menu"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 cursor-default"
          />
          <div
            role="menu"
            className="absolute right-0 top-full z-50 mt-2 w-60 rounded-2xl border border-border bg-surface p-2 shadow-glow"
          >
            {CARD_SORTS.map(({ id, label, hint, Arrow }) => (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={id === value}
                onClick={() => {
                  onChange(id)
                  setOpen(false)
                }}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-3 text-left text-sm font-semibold active:scale-[0.98] ${
                  id === value ? 'bg-accent/15 text-accent' : 'text-gray-200'
                }`}
              >
                {label}
                {Arrow && <Arrow className="h-4 w-4" />}
                <span className="ml-auto text-xs font-normal text-gray-500">{hint}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

const sumBalance = (cards) => toCents(cards.reduce((sum, c) => sum + c.balance, 0))

function GiftCards() {
  const [cards, setCards] = useLocalState('gift-cards', [])
  const [draft, setDraft] = useState(null) // card being added/edited, amounts as text
  const [spendId, setSpendId] = useState(null)

  const filter = useGroups('gift-card-groups', cards)
  const { groups, group, shown } = filter
  const multi = useMultiSelect()

  const [sortId, setSortId] = useLocalState('gift-card-sort', 'default')
  const compare = CARD_SORTS.find((o) => o.id === sortId)?.compare
  const sorted = compare ? [...shown].sort(compare) : shown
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
      number: null,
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
            <Selectable key={c.id} id={c.id} multi={multi} className="flex rounded-2xl">
              <GiftCard
                card={c}
                selected={multi.isSelected(c.id)}
                onEdit={() => openEdit(c)}
                onSpend={() => setSpendId(c.id)}
                onLast4={(last4) =>
                  setCards((list) => list.map((x) => (x.id === c.id ? { ...x, last4 } : x)))
                }
              />
            </Selectable>
          ))}
        </div>
      </section>
    )

  return (
    <>
      <GroupBar {...filter}>
        <SortMenu value={sortId} onChange={setSortId} />
      </GroupBar>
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

      {group && shown.length === 0 && (
        <EmptyGroup group={group} onDelete={() => filter.deleteGroup(group)} />
      )}
      {!group && cards.length === 0 && (
        <Card className="mt-6 text-sm text-gray-500">
          No gift cards yet. Tap “Add Gift Card” to enter a store and how much is on it. When you use
          one, tap “Spend” and the balance is updated for you.
        </Card>
      )}
      {section(null, active)}
      {section('Expired', expired)}
      {section('Used up', used)}
      <SelectionBar multi={multi} filter={filter} fallbackIcon={GiftIcon} noun="cards" setList={setCards} />

      {draft && (
        <GiftCardModal
          draft={draft}
          setDraft={setDraft}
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

function GiftCard({ card, selected, onEdit, onSpend, onLast4 }) {
  const expiry = expiryInfo(card.expires)
  const empty = card.balance <= 0
  const pctLeft = card.original > 0 ? Math.min(100, (card.balance / card.original) * 100) : null
  return (
    <Card
      className={`flex w-full min-w-0 flex-col ${empty ? 'opacity-60' : ''} ${selected ? '!bg-transparent' : ''}`}
      style={card.color ? { borderColor: `${card.color}66` } : undefined}
    >
      <button
        type="button"
        onClick={onEdit}
        aria-label={`Edit ${card.store} gift card`}
        className="flex flex-1 flex-col text-left active:opacity-70"
      >
        <div className="flex items-center gap-3">
          <ItemIcon entry={card} fallback={GiftIcon} />
          <div className="min-w-0">
            <div className="truncate text-base font-semibold text-white">{card.store}</div>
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
      {(card.number || card.pin || card.last4) && <CardSecrets card={card} onLast4={onLast4} />}
      {!empty && (
        <Button variant="ghost" className="mt-4 w-full" onClick={onSpend}>
          Spend
        </Button>
      )}
    </Card>
  )
}

const SECRET_LABELS = { number: 'Card number', pin: 'Access code / PIN' }
const OTHER_CODE = 'Saved with a different code. Remove it and add it again.'

// "1234567890123456" → "1234 5678 9012 3456", for reading off the screen.
const spaced = (text) => (/^\d{12,}$/.test(text) ? text.replace(/(\d{4})(?=\d)/g, '$1 ') : text)

// Last 4 characters of a card number, or '' if it's too short to reveal any.
const last4Of = (number) => {
  const chars = number.replace(/[^a-z0-9]/gi, '')
  return chars.length >= 8 ? chars.slice(-4) : ''
}
const maskedNumber = (last4) => (last4 ? `•••• ${last4}` : '••••')

// Decrypts a saved secret while Home Center is unlocked. `text` is null until
// it's ready; `failed` means it was saved with some other code.
function useSecret(saved) {
  const { unlocked, openSecret } = usePrivacy()
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!unlocked || !saved) {
      setResult(null)
      return
    }
    let current = true
    openSecret(saved).then((text) => current && setResult({ text }))
    return () => {
      current = false
    }
  }, [unlocked, saved, openSecret])
  const open = unlocked && saved ? result : null
  return { text: open?.text ?? null, failed: open != null && open.text == null }
}

function SecretRow({ name, text, masked = '••••', shown, failed }) {
  return (
    <div>
      <div className="text-xs text-gray-500">{SECRET_LABELS[name]}</div>
      <div className="break-all font-mono text-base font-bold text-white">
        {shown && text != null ? spaced(text) : masked}
      </div>
      {shown && failed && <div className="text-xs text-loss">{OTHER_CODE}</div>}
    </div>
  )
}

// A card's number and access code, hidden except for the number's last 4 digits.
// Unlock shows this card only, asking for the code just the first time; the
// sidebar's Unlock shows every card.
function CardSecrets({ card, onLast4 }) {
  const { unlocked, showAll, requestUnlock } = usePrivacy()
  const [choice, setChoice] = useState(null) // this card's own shown/hidden, if picked
  const shown = unlocked && (choice ?? showAll)
  const number = useSecret(card.number)
  const pin = useSecret(card.pin)
  useEffect(() => {
    if (!unlocked) setChoice(null)
  }, [unlocked])
  const show = async () => {
    if (await requestUnlock()) setChoice(true)
  }

  // Fill in the last 4 for numbers saved before they were picked up on save.
  const last4 = number.text == null ? null : last4Of(number.text)
  const outdated = last4 != null && last4 !== (card.last4 || '')
  useEffect(() => {
    if (outdated) onLast4(last4)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outdated, last4])

  return (
    <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-border px-4 py-3">
      <div className="min-w-0 space-y-2">
        {(card.number || card.last4) && (
          <SecretRow name="number" masked={maskedNumber(card.last4)} shown={shown} {...number} />
        )}
        {card.pin && <SecretRow name="pin" shown={shown} {...pin} />}
      </div>
      {(card.number || card.pin) && (
        <button
          type="button"
          onClick={() => (shown ? setChoice(false) : show())}
          aria-label={`${shown ? 'Hide' : 'Unlock'} ${card.store} card details`}
          className="flex-shrink-0 rounded-xl px-3 py-3 text-sm font-semibold text-accent active:scale-95"
        >
          {shown ? 'Hide' : 'Unlock'}
        </button>
      )}
    </div>
  )
}

// A secret in the add/edit form: only viewable and editable while unlocked.
// Remove appears when the code can't open it, since that's the only way forward.
function SecretField({ name, saved, secret, value, onChange, onRemove }) {
  const { hasCode, unlocked, requestUnlock } = usePrivacy()
  const label = SECRET_LABELS[name]
  const removable = saved && (secret.failed || !hasCode)
  if (!unlocked || secret.failed) {
    return (
      <Field label={`${label} (optional)`}>
        <div className="flex gap-2">
          <div className={`${fieldClass} min-w-0 text-gray-500`}>{saved ? '••••' : 'Locked'}</div>
          {!unlocked && (
            <Button variant="ghost" aria-label={`Unlock ${label}`} onClick={requestUnlock}>
              Unlock
            </Button>
          )}
          {removable && (
            <Button variant="ghost" aria-label={`Remove ${label}`} onClick={onRemove}>
              Remove
            </Button>
          )}
        </div>
        {secret.failed && <p className="mt-1 text-xs text-loss">{OTHER_CODE}</p>}
      </Field>
    )
  }
  const loading = Boolean(saved) && secret.text == null
  return (
    <Field label={`${label} (optional)`}>
      <input
        aria-label={label}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={MAX_SECRET}
        disabled={loading}
        className={fieldClass}
        placeholder={loading ? 'One moment…' : ''}
        value={value ?? secret.text ?? ''}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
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

function GiftCardModal({ draft, setDraft, groups, isExisting, onClose, onSave, onDelete }) {
  const [confirming, setConfirming] = useState(false)
  const [edits, setEdits] = useState({}) // secrets typed here, not yet encrypted
  const [saving, setSaving] = useState(false)
  const { unlocked, requestUnlock, sealSecret } = usePrivacy()
  const secrets = { number: useSecret(draft.number), pin: useSecret(draft.pin) }
  const set = (patch) => setDraft({ ...draft, ...patch })
  const store = draft.store.trim()
  const balance = parseAmount(draft.balance)
  const original = parseAmount(draft.original)
  const originalOk = draft.original === '' || original != null
  const valid = store && balance != null && originalOk && !saving

  const save = async () => {
    if (!valid) return
    const changed = CARD_SECRETS.filter((k) => edits[k] != null && edits[k].trim() !== secrets[k].text)
    if (changed.length > 0 && !unlocked) {
      // Locked itself while this was open: unlock, check the form, save again.
      requestUnlock()
      return
    }
    setSaving(true)
    const sealed = {}
    for (const k of changed) sealed[k] = edits[k].trim() ? await sealSecret(edits[k].trim()) : null
    onSave({
      ...draft,
      ...sealed,
      ...(changed.includes('number') && { last4: last4Of(edits.number) }),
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
      <div className="mb-4 flex gap-3">
        <AppearanceButtons icon={draft.icon} color={draft.color} fallbackIcon={GiftIcon} onChange={set} />
      </div>
      {/* Extra room while the date popover is open, so the sheet doesn't clip it. */}
      <div className="grid gap-4 has-[[aria-expanded=true]]:pb-64 md:grid-cols-2">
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
        {CARD_SECRETS.map((k) => (
          <SecretField
            key={k}
            name={k}
            saved={draft[k]}
            secret={secrets[k]}
            value={edits[k]}
            onChange={(text) => setEdits((e) => ({ ...e, [k]: text }))}
            onRemove={() => set(k === 'number' ? { number: null, last4: '' } : { [k]: null })}
          />
        ))}
        <Field label="Note (optional)">
          <input
            aria-label="Note"
            className={fieldClass}
            placeholder="e.g. In the kitchen drawer"
            value={draft.note}
            onChange={(e) => set({ note: e.target.value })}
          />
        </Field>
        <GroupField value={draft.group} groups={groups} onChange={(group) => set({ group })} />
      </div>
      <p className="mt-4 text-xs text-gray-500">
        The card number and access code are encrypted with your household code. Everything else is
        not, including the note and the card number’s last 4 digits, which stay visible while locked.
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
// Anything else worth counting. Shape: { id, name, qty, location } plus the
// shared { color, icon, group }.
const NO_LOCATION = 'No location'

function Items() {
  const [items, setItems] = useLocalState('inventory-items', [])
  const [draft, setDraft] = useState(null) // item being added/edited, qty as text

  const filter = useGroups('inventory-item-groups', items)
  const { groups, group, shown } = filter
  const multi = useMultiSelect()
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
      <GroupBar {...filter} />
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

      {group && shown.length === 0 && (
        <EmptyGroup group={group} onDelete={() => filter.deleteGroup(group)} />
      )}
      {!group && items.length === 0 && (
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
              <Selectable key={i.id} id={i.id} multi={multi} row className="-mx-5 flex items-center gap-3 rounded-2xl px-5 py-3">
                <button
                  type="button"
                  onClick={() => setDraft({ ...i, qty: String(i.qty) })}
                  aria-label={`Edit ${i.name}`}
                  className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left active:opacity-70"
                >
                  <ItemIcon entry={i} fallback={BoxIcon} />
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
              </Selectable>
            ))}
          </Card>
        </section>
      ))}
      <SelectionBar multi={multi} filter={filter} fallbackIcon={BoxIcon} noun="items" setList={setItems} />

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
      <div className="mb-4 flex gap-3">
        <AppearanceButtons icon={draft.icon} color={draft.color} fallbackIcon={BoxIcon} onChange={set} />
      </div>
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
        <GroupField value={draft.group} groups={groups} onChange={(group) => set({ group })} />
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
