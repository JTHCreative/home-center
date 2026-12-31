import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import BoardCanvas from './BoardCanvas.jsx'
import { PageHeader } from '../Card.jsx'
import ConfirmDialog from '../ConfirmDialog.jsx'
import { PencilIcon, PlusIcon, StickyNoteIcon, TrashIcon } from '../Icons.jsx'
import Modal, { Button, fieldClass } from '../Modal.jsx'
import { useBoardImage } from '../../lib/boardImages.js'
import { COLORS } from '../../lib/colors.js'
import {
  boundsOf,
  deleteBoardContent,
  linkCurve,
  rectOf,
  stacked,
  tint,
  useBoardContent,
  useBoardIndex,
} from '../../lib/visionBoard.js'

// The Vision Boards side of Goals: a gallery of boards, or the open one.
export default function VisionBoards({ toggle }) {
  const [{ boards }, update] = useBoardIndex()
  const [params, setParams] = useSearchParams()
  const [draft, setDraft] = useState(null) // board being created or renamed
  const [deleting, setDeleting] = useState(null) // { info, content }

  const list = Object.values(boards).sort((a, b) => a.createdAt - b.createdAt)
  const open = boards[params.get('board')]
  const save = () => {
    const title = draft.title.trim()
    if (!title) return
    const isNew = !boards[draft.id]
    update((v) => ({ boards: { ...v.boards, [draft.id]: { ...draft, title } } }))
    setDraft(null)
    if (isNew) setParams({ board: draft.id })
  }
  const remove = () => {
    const { info, content } = deleting
    update((v) => ({
      boards: Object.fromEntries(Object.entries(v.boards).filter(([id]) => id !== info.id)),
    }))
    deleteBoardContent(content, info.id)
    setDeleting(null)
  }
  const create = () =>
    setDraft({
      id: crypto.randomUUID(),
      title: '',
      color: COLORS[list.length % COLORS.length],
      createdAt: Date.now(),
    })

  return (
    <>
      {open ? (
        <BoardCanvas
          key={open.id}
          info={open}
          onBack={() => setParams({})}
          onEditInfo={() => setDraft({ ...open })}
        />
      ) : (
        <div className="mx-auto max-w-6xl">
          <PageHeader title="Goals" subtitle="Boards for picturing where you're headed">
            {toggle}
            <Button onClick={create}>
              <span className="flex items-center gap-2">
                <PlusIcon className="h-5 w-5" /> Add Vision Board
              </span>
            </Button>
          </PageHeader>
          {list.length ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((info) => (
                <BoardCard
                  key={info.id}
                  info={info}
                  onOpen={() => setParams({ board: info.id })}
                  onEdit={() => setDraft({ ...info })}
                  onDelete={(content) => setDeleting({ info, content })}
                />
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-border py-20 text-center">
              <StickyNoteIcon className="h-10 w-10 text-gray-500" />
              <div>
                <p className="text-lg font-bold text-white">No vision boards yet</p>
                <p className="mx-auto mt-1 max-w-sm px-4 text-sm text-gray-400">
                  Lay out sticky notes, pictures, tables and sums, then link them with arrows.
                </p>
              </div>
              <Button variant="ghost" onClick={create}>
                Create the first one
              </Button>
            </div>
          )}
        </div>
      )}

      {draft && (
        <Modal
          open
          onClose={() => setDraft(null)}
          title="Vision Board"
          footer={
            <>
              <Button variant="ghost" onClick={() => setDraft(null)}>
                Cancel
              </Button>
              <Button onClick={save}>Save</Button>
            </>
          }
        >
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label htmlFor="board-name" className="mb-2 block text-xs text-gray-500">Name</label>
              <input
                id="board-name"
                autoFocus
                className={fieldClass}
                placeholder="Board name (e.g. Dream Home)"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && save()}
              />
            </div>
            <div>
              <span className="mb-2 block text-xs text-gray-500">Color</span>
              <div className="flex flex-wrap gap-3">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setDraft({ ...draft, color: c })}
                    aria-label={`Color ${c}`}
                    className="h-10 w-10 rounded-full active:scale-90"
                    style={{
                      backgroundColor: c,
                      outline: draft.color === c ? '3px solid white' : 'none',
                      outlineOffset: 2,
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
        </Modal>
      )}
      <ConfirmDialog
        open={!!deleting}
        title={`Delete the "${deleting?.info.title}" board?`}
        message="Everything on it is deleted too."
        onConfirm={remove}
        onCancel={() => setDeleting(null)}
      />
    </>
  )
}

function BoardCard({ info, onOpen, onEdit, onDelete }) {
  const board = useBoardContent(info.id)
  const count = Object.values(board.items).filter((it) => it.type !== 'group').length
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-surface">
      <button type="button" onClick={onOpen} aria-label={`Open ${info.title}`} className="block w-full bg-bg active:scale-[0.99]">
        <Preview board={board} />
      </button>
      <div className="flex items-center gap-3 border-t-2 py-3 pl-5 pr-3" style={{ borderColor: info.color }}>
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
          <h2 className="truncate text-lg font-bold" style={{ color: info.color }}>{info.title}</h2>
          <p className="text-xs text-gray-500">{count === 1 ? '1 card' : `${count} cards`}</p>
        </button>
        <button type="button" onClick={onEdit} aria-label={`Rename ${info.title}`} className="rounded-lg p-2 text-gray-400 active:scale-95">
          <PencilIcon className="h-5 w-5" />
        </button>
        <button type="button" onClick={() => onDelete(board)} aria-label={`Delete ${info.title}`} className="rounded-lg p-2 text-gray-400 active:scale-95">
          <TrashIcon className="h-5 w-5" />
        </button>
      </div>
    </div>
  )
}

// Miniature of a board: its cards as colored blocks, with pictures and arrows.
function Preview({ board }) {
  const items = stacked(board.items)
  const b = boundsOf(items)
  if (!b) {
    return <span className="flex aspect-[16/9] items-center justify-center text-sm text-gray-600">Empty board</span>
  }
  const pad = Math.max(b.w, b.h) * 0.06
  const thick = Math.max(2, Math.max(b.w, b.h) / 250)
  return (
    <svg
      viewBox={`${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}`}
      className="pointer-events-none aspect-[16/9] w-full"
      aria-hidden="true"
    >
      {items.filter((it) => it.type === 'group').map((it) => (
        <rect key={it.id} {...boxOf(it)} rx={12} fill={it.color} fillOpacity={0.12} stroke={it.color} strokeWidth={thick} />
      ))}
      {Object.values(board.links).map(
        (l) =>
          board.items[l.from] &&
          board.items[l.to] && (
            <path
              key={l.id}
              d={linkCurve(rectOf(board.items[l.from]), rectOf(board.items[l.to])).d}
              fill="none"
              stroke={l.color}
              strokeWidth={thick}
            />
          ),
      )}
      {items.filter((it) => it.type !== 'group').map((it) =>
        it.type === 'image' ? (
          <PreviewImage key={it.id} item={it} />
        ) : (
          <rect
            key={it.id}
            {...boxOf(it)}
            rx={12}
            fill={it.type === 'note' ? tint(it.color) : 'rgb(var(--c-surface))'}
            stroke={it.color}
            strokeWidth={it.type === 'note' ? 0 : thick}
          />
        ),
      )}
    </svg>
  )
}

const boxOf = (it) => {
  const { x, y, w, h } = rectOf(it)
  return { x, y, width: w, height: h }
}

function PreviewImage({ item }) {
  const src = useBoardImage(item.imgId)
  return src ? (
    <image href={src} {...boxOf(item)} preserveAspectRatio="xMidYMid slice" />
  ) : (
    <rect {...boxOf(item)} rx={12} fill="rgb(var(--c-border))" />
  )
}
