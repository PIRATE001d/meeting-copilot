import { BadgeCheck, Clock3, Pencil } from 'lucide-react'
import { useState } from 'react'
import { ConfidenceBadge, EvidenceList, ReviewButtons, ReviewFlags } from '@/components/items'
import { Badge, Button, Field, Input, NativeSelect, Textarea } from '@/components/ui/core'
import { Dialog, DialogContent } from '@/components/ui/overlay'
import { useReviewItem } from '@/lib/queries'
import type { AnyItem, EvidenceItem } from '@/lib/types'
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

export function ItemCard({ item, onJump, children, meta }: {
  item: AnyItem; onJump?: (e: EvidenceItem) => void; children?: React.ReactNode; meta?: React.ReactNode
}) {
  const review = useReviewItem()
  const [edit, setEdit] = useState(false)
  const [approvedNow, setApprovedNow] = useState(0) // bumps on each approval this session, replaying the stamp
  const setStatus = (st: 'approved' | 'rejected' | 'pending') => {
    if (st === 'approved') setApprovedNow((n) => n + 1)
    review.mutate({ type: item.type, id: item.id, review_status: st, undo: { title: itemTitle(item), before: item.review_status } })
  }
  const rejected = item.review_status === 'rejected'
  const done = item.review_status === 'approved' || item.review_status === 'edited'
  const flagged = item.needs_review && item.review_status === 'pending'
  return (
    <article className={cn(
      'relative overflow-hidden rounded-lg border border-l-[3px] bg-background transition-[opacity,border-color] duration-300 ease-(--ease-out)',
      flagged ? 'border-l-[#c9a400] dark:border-l-mark' : done ? 'border-l-primary' : rejected ? 'border-l-outline/50 opacity-55' : 'border-l-primary/35',
    )}>
      {approvedNow > 0 && done && <span key={approvedNow} className="motion-flash-approve pointer-events-none absolute inset-0" aria-hidden />}
      <ReviewFlags reasons={item.review_reasons} needsReview={item.needs_review} status={item.review_status} />
      <div className="px-4 pb-4 pt-3.5 sm:px-5">
      <div key={item.review_status} className="motion-fade eyebrow mb-1.5 flex items-center gap-1.5 text-muted-foreground">
        {done ? <><BadgeCheck className={cn('size-3.5 text-primary', approvedNow > 0 && 'motion-stamp')} /><span className="text-primary">Approved {item.type.replace('_', ' ')}</span></>
          : rejected ? <>Rejected {item.type.replace('_', ' ')}</>
            : <><Clock3 className="size-3.5 text-mark-foreground" /><span className="text-mark-foreground">{item.type.replace('_', ' ')} · to review</span></>}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className={cn('font-semibold leading-snug', rejected && 'line-through')}>{itemTitle(item)}</h4>
            {meta}
          </div>
          {itemBody(item) && <p className="mt-1 max-w-[70ch] text-sm leading-relaxed text-muted-foreground">{itemBody(item)}</p>}
          {children}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <ConfidenceBadge value={item.confidence} />
        </div>
      </div>
      <EvidenceList evidence={item.evidence} onJump={onJump} compact />
      <div className="mt-3 flex flex-wrap justify-end gap-1">
        <Button size="sm" variant="ghost" onClick={() => setEdit(true)}><Pencil /> Edit</Button>
        <ReviewButtons status={item.review_status} busy={review.isPending}
          onSet={setStatus} />
      </div>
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
                {statusOpt[1].map((o) => <option key={o} value={o}>{o.replace('_', ' ')}</option>)}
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

export function StatusPill({ value }: { value: string }) {
  const v = value === 'approved' || value === 'final' || value === 'resolved' ? 'success'
    : value === 'rejected' ? 'destructive' : value === 'provisional' || value === 'under_discussion' ? 'warning' : 'secondary'
  return <Badge variant={v} className="eyebrow py-[3px]">{value.replace('_', ' ')}</Badge>
}
