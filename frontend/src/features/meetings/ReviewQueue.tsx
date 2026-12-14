import { CheckCheck, FileText, Users } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/core'
import { useBulkReview, useReviewItem, useTranscript } from '@/lib/queries'
import type { QueueEntry } from '@/lib/review'
import type { EvidenceItem, Meeting } from '@/lib/types'
import { DraftTaskCard } from './DraftTasks'
import { ItemCard, itemTitle } from './ItemCard'

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(t.tagName))

/** Voices the transcript hasn't matched to a person: until they're named, quotes read "Unknown speaker" and owners can't be checked. */
export function SpeakersNotice({ meeting, onName }: { meeting: Meeting; onName: () => void }) {
  const tr = useTranscript(meeting.id)
  const speakers = tr.data?.speakers ?? []
  const unnamed = speakers.filter((s) => !s.participant_id).length
  if (!speakers.length || !unnamed) return null
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-mark bg-mark/25 px-4 py-3 text-sm text-mark-foreground dark:border-mark/40 dark:bg-mark/10">
      <p className="flex items-start gap-2.5">
        <Users className="mt-0.5 size-4 shrink-0" />
        <span>
          <span className="font-semibold">{speakers.length === 1 ? 'The voice in this recording isn’t named yet.' : unnamed === speakers.length ? `None of the ${speakers.length} voices are named yet.` : `${unnamed} of ${speakers.length} voices aren’t named yet.`}</span>{' '}
          Quotes show “Unknown speaker” until you match each voice to a person, so owners can't be checked.
        </span>
      </p>
      <Button size="sm" variant="outline" onClick={onName}>Name speakers</Button>
    </div>
  )
}

/**
 * Pending items one after another, flagged first. Keyboard: j / k move between items, a approves, r rejects.
 * Approving or rejecting removes the item and moves focus to the one that takes its place.
 */
export function ReviewQueue({ meeting, queue, reviewable, onJump, onNameSpeakers, onDone, focusId }: {
  meeting: Meeting; queue: QueueEntry[]; reviewable: number; onJump: (e: EvidenceItem) => void
  onNameSpeakers: () => void; onDone: () => void; focusId?: string | null
}) {
  const review = useReviewItem()
  const bulk = useBulkReview()
  const list = useRef<HTMLOListElement>(null)
  const [cursor, setCursor] = useState(0)
  const [touched, setTouched] = useState(false)
  const confident = queue.filter((e) => !(e.kind === 'item' ? e.item : e.task).needs_review)
  const flagged = queue.length - confident.length

  const count = queue.length
  const focusAt = useCallback((i: number) => {
    const n = Math.max(0, Math.min(i, count - 1))
    setCursor(n)
    const el = list.current?.querySelector<HTMLElement>(`[data-qi="${n}"]`)
    el?.focus({ preventScroll: true })
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [count])

  // Arriving from a "To review" link in the report: focus that item, once.
  const focused = useRef<string | null>(null)
  useEffect(() => {
    if (!focusId || focused.current === focusId) return
    const i = queue.findIndex((e) => e.id === focusId)
    if (i < 0) return
    focused.current = focusId
    requestAnimationFrame(() => focusAt(i))
  }, [focusId, queue, focusAt])

  // After an item leaves the queue, keep focus on whatever now sits in its place.
  const prevCount = useRef(count)
  useEffect(() => {
    if (touched && count < prevCount.current && count > 0) requestAnimationFrame(() => focusAt(cursor))
    prevCount.current = count
  }, [count, touched, cursor, focusAt])

  const act = (i: number, st: 'approved' | 'rejected') => {
    const e = queue[i]
    if (!e) return
    setTouched(true)
    setCursor(i)
    const title = e.kind === 'item' ? itemTitle(e.item) : e.task.title
    review.mutate({ type: e.kind === 'item' ? e.item.type : 'task', id: e.id, review_status: st, undo: { title, before: 'pending' } })
  }

  const onKeyDown = (ev: React.KeyboardEvent) => {
    if (isTyping(ev.target) || ev.metaKey || ev.ctrlKey || ev.altKey) return
    const at = Number((ev.target as HTMLElement).closest<HTMLElement>('[data-qi]')?.dataset.qi ?? cursor)
    if (ev.key === 'j' || ev.key === 'ArrowDown') { ev.preventDefault(); focusAt(at + 1) }
    else if (ev.key === 'k' || ev.key === 'ArrowUp') { ev.preventDefault(); focusAt(at - 1) }
    else if (ev.key === 'a') { ev.preventDefault(); act(at, 'approved') }
    else if (ev.key === 'r') { ev.preventDefault(); act(at, 'rejected') }
  }

  if (!queue.length) {
    return (
      <div className="motion-rise rounded-lg border bg-card px-6 py-10 sm:px-10">
        <p className="flex items-center gap-2.5 text-[22px] font-bold tracking-[-0.02em]"><CheckCheck className="motion-stamp size-6 text-primary" />Everything has been checked</p>
        <p className="mt-3 max-w-xl text-sm text-muted-foreground">
          All {reviewable} {reviewable === 1 ? 'item' : 'items'} from this meeting were checked against what was said. Approved tasks are on the board.
        </p>
        <Button className="mt-5" onClick={onDone}><FileText /> Read the report</Button>
      </div>
    )
  }

  return (
    <div>
      <SpeakersNotice meeting={meeting} onName={onNameSpeakers} />
      <div className="sticky top-3 z-20 mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card/95 px-4 py-3 shadow-[0_8px_24px_-16px_rgb(8_20_16/0.4)] backdrop-blur lg:top-[4.25rem] sm:px-5">
        <p className="text-sm" aria-live="polite">
          <span className="mark font-semibold"><span key={queue.length} className="motion-tick">{queue.length}</span> of {reviewable} left to review</span>
          {flagged > 0 && <span className="ml-2 text-muted-foreground">{flagged} flagged, shown first</span>}
        </p>
        <div className="flex items-center gap-3">
          <p className="hidden text-xs text-muted-foreground md:block">
            <kbd className="rounded-[3px] border bg-secondary px-1 font-sans">j</kbd> <kbd className="rounded-[3px] border bg-secondary px-1 font-sans">k</kbd> move ·{' '}
            <kbd className="rounded-[3px] border bg-secondary px-1 font-sans">a</kbd> approve · <kbd className="rounded-[3px] border bg-secondary px-1 font-sans">r</kbd> reject
          </p>
          {confident.length > 0 && (
            <Button size="sm" loading={bulk.isPending}
              onClick={() => {
                const picked = confident.map((e) => ({ type: e.kind === 'item' ? e.item.type : 'task', id: e.id }))
                bulk.mutate({ items: picked, review_status: 'approved' }, {
                  onSuccess: () => toast.success(`Approved ${picked.length} ${picked.length === 1 ? 'item' : 'items'}`, {
                    action: { label: 'Undo', onClick: () => bulk.mutate({ items: picked, review_status: 'pending' }) },
                  }),
                })
              }}>
              <CheckCheck /> Approve {confident.length} unflagged
            </Button>
          )}
        </div>
      </div>
      <ol ref={list} className="space-y-3" onKeyDown={onKeyDown} aria-label="Items to review">
        {queue.map((e, i) => (
          <li key={e.id} data-qi={i} tabIndex={-1} onFocus={(ev) => ev.target === ev.currentTarget && setCursor(i)}
            className="scroll-mt-40 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
            {e.kind === 'item' ? <ItemCard item={e.item} onJump={onJump} /> : <DraftTaskCard task={e.task} onJump={onJump} />}
          </li>
        ))}
      </ol>
    </div>
  )
}
