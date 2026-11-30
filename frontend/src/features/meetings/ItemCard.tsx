import { Clock3, Pencil } from 'lucide-react'
import { useState } from 'react'
import { ConfidenceBadge, EvidenceList, ReviewButtons, ReviewFlags } from '@/components/items'
import { Badge, Button, Field, Input, NativeSelect, Textarea } from '@/components/ui/core'
import { Dialog, DialogContent } from '@/components/ui/overlay'
import { useReviewItem } from '@/lib/queries'
import type { AnyItem, EvidenceItem } from '@/lib/types'
import { typeLabel } from '@/lib/review'
import { cn } from '@/lib/utils'

const TITLE_KEY: Record<string, string> = { question: 'text', key_point: 'topic' }
const BODY_KEY: Record<string, string> = { decision: 'detail', key_point: 'summary', question: 'answer' }
const STATUS_OPTIONS: Record<string, [string, string[]]> = {
  feature: ['status', ['proposed', 'under_discussion', 'approved', 'rejected']],
  idea: ['status', ['proposed', 'under_discussion', 'approved', 'rejected']],
  issue: ['status', ['open', 'mitigated', 'resolved']],
  decision: ['finality', ['final', 'provisional']],
}

export function itemTitle(i: AnyItem): string {
  const r = i as unknown as Record<string, string>
  return r[TITLE_KEY[i.type] ?? 'title'] ?? ''
}
export function itemBody(i: AnyItem): string {
  const r = i as unknown as Record<string, string | null>
  return r[BODY_KEY[i.type] ?? 'description'] ?? ''
}

/**
 * One extracted item with the quotes it came from.
 * `review` (the Review tab) shows the AI's flags and Approve / Reject; `read` (the report) shows the item as minutes,
 * with a "To review" link for anything still pending.
 */
export function ItemCard({ item, onJump, children, meta, mode = 'review', onReview }: {
  item: AnyItem; onJump?: (e: EvidenceItem) => void; children?: React.ReactNode; meta?: React.ReactNode
  mode?: 'review' | 'read'; onReview?: (id: string) => void
}) {
  const review = useReviewItem()
  const [edit, setEdit] = useState(false)
  const setStatus = (st: 'approved' | 'rejected' | 'pending') =>
    review.mutate({ type: item.type, id: item.id, review_status: st, undo: { title: itemTitle(item), before: item.review_status } })
  const rejected = item.review_status === 'rejected'
  const pending = item.review_status === 'pending'
  const flagged = item.needs_review && pending
  const title = itemTitle(item)
  return (
    <article aria-label={`${typeLabel(item.type)}: ${title}`} className={cn(
      'overflow-hidden rounded-lg border bg-card transition-[opacity,border-color] duration-300 ease-(--ease-out)',
      mode === 'review' && flagged && 'border-mark dark:border-mark/60',
      rejected && 'opacity-55',
    )}>
      {mode === 'review' && <ReviewFlags reasons={item.review_reasons} needsReview={item.needs_review} status={item.review_status} />}
      <div className="px-4 pb-4 pt-3.5 sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {mode === 'review' && <Badge variant="outline">{typeLabel(item.type)}</Badge>}
              <h3 dir="auto" className={cn('font-semibold leading-snug', rejected && 'line-through')}>{title}</h3>
              {meta}
            </div>
            {itemBody(item) && <p dir="auto" className="mt-1 max-w-[70ch] text-sm leading-relaxed text-muted-foreground">{itemBody(item)}</p>}
            {children}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <ConfidenceBadge value={item.confidence} />
            {mode === 'read' && pending && (
              <button type="button" onClick={() => onReview?.(item.id)}
                className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-px text-xs font-semibold text-mark-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
                  flagged ? 'bg-mark' : 'bg-mark/55 dark:bg-mark/20')}>
                <Clock3 className="size-3" />{flagged ? 'Flagged, to review' : 'To review'}
              </button>
            )}
            {mode === 'read' && rejected && <Badge variant="destructive">Rejected</Badge>}
          </div>
        </div>
        <EvidenceList evidence={item.evidence} onJump={onJump} compact />
        {(mode === 'review' || !pending) && (
          <div className="mt-3 flex flex-wrap justify-end gap-1">
            <Button size="sm" variant="ghost" onClick={() => setEdit(true)} aria-label={`Edit ${title}`}><Pencil /> Edit</Button>
            <ReviewButtons status={item.review_status} busy={review.isPending} onSet={setStatus} title={title} />
          </div>
        )}
      </div>
      {edit && <EditItemDialog item={item} onClose={() => setEdit(false)} />}
    </article>
  )
}

function EditItemDialog({ item, onClose }: { item: AnyItem; onClose: () => void }) {
  const review = useReviewItem()
  const tKey = TITLE_KEY[item.type] ?? 'title'
  const bKey = BODY_KEY[item.type] ?? 'description'
  const statusOpt = STATUS_OPTIONS[item.type]
  const r = item as unknown as Record<string, string>
  const [title, setTitle] = useState(r[tKey] ?? '')
  const [body, setBody] = useState(r[bKey] ?? '')
  const [status, setStatus] = useState(statusOpt ? r[statusOpt[0]] : '')
  const save = () => {
    const fields: Record<string, unknown> = { [tKey]: title, [bKey]: body }
    if (statusOpt) fields[statusOpt[0]] = status
    if (item.type === 'question') fields.answered = !!body.trim()
    review.mutate({ type: item.type, id: item.id, fields }, { onSuccess: onClose })
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Edit ${item.type.replace('_', ' ')}`} description="Saving marks the item as reviewed. The change is kept in its history.">
        <div className="space-y-4 p-5 sm:p-6">
          <Field label={tKey === 'text' ? 'Question' : tKey === 'topic' ? 'Topic' : 'Title'}><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label={bKey === 'answer' ? 'Answer' : bKey === 'summary' ? 'Summary' : bKey === 'detail' ? 'Detail' : 'Description'}>
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
          {statusOpt && (
            <Field label={statusOpt[0] === 'finality' ? 'Finality' : 'Status'}>
              <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}>
                {statusOpt[1].map((o) => <option key={o} value={o}>{DOMAIN_STATUS[o] ?? o.replace('_', ' ')}</option>)}
              </NativeSelect>
            </Field>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button onClick={save} loading={review.isPending}>Save changes</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

const DOMAIN_STATUS: Record<string, string> = {
  final: 'Agreed', provisional: 'Proposed', approved: 'Accepted', rejected: 'Dropped', proposed: 'Proposed',
  under_discussion: 'Under discussion', open: 'Open', mitigated: 'Mitigated', resolved: 'Resolved',
}

/** What the meeting said about an item (agreed, proposed, resolved). Plain outline text, so it never reads as review approval. */
export function DomainStatus({ value }: { value: string }) {
  return <Badge variant="outline">{DOMAIN_STATUS[value] ?? value.replace('_', ' ')}</Badge>
}
