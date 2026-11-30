import { Check, Clock3, Sparkles, X } from 'lucide-react'
import { ConfidenceBadge, EvidenceList, ReviewFlags } from '@/components/items'
import { Avatar, Badge, Button, EmptyState, Input, NativeSelect, StatusPill } from '@/components/ui/core'
import { useMembers, useReviewItem, useUpdateTask } from '@/lib/queries'
import type { EvidenceItem, Task } from '@/lib/types'
import { cn, fmtDate } from '@/lib/utils'

const ASSIGN_LABEL: Record<string, string> = { direct: 'assigned', volunteered: 'volunteered', accepted: 'accepted', self_commit: 'committed' }

/** A draft task in the Review tab: check the owner and date, then approve it onto the board or reject it. */
export function DraftTaskCard({ task: t, onJump }: { task: Task; onJump?: (e: EvidenceItem) => void }) {
  const members = useMembers()
  const update = useUpdateTask()
  const review = useReviewItem()
  const set = (st: 'approved' | 'rejected') =>
    review.mutate({ type: 'task', id: t.id, review_status: st, undo: { title: t.title, before: t.review_status } })
  const flagged = t.needs_review && t.review_status === 'pending'
  return (
    <article aria-label={`Task: ${t.title}`} className={cn('overflow-hidden rounded-lg border bg-card', flagged && 'border-mark dark:border-mark/60')}>
      <ReviewFlags reasons={t.review_reasons} needsReview={t.needs_review} status={t.review_status} />
      <div className="space-y-3 px-4 pb-4 pt-3.5 sm:px-5">
        <div className="flex items-center gap-2">
          <Badge variant="outline">Task</Badge>
          <Input defaultValue={t.title} aria-label="Task title" dir="auto" key={t.title}
            className="-mx-2 h-9 flex-1 border-transparent bg-transparent px-2 text-[15px] font-semibold hover:border-foreground/15"
            onBlur={(e) => e.target.value.trim() && e.target.value !== t.title && update.mutate({ id: t.id, title: e.target.value.trim() })} />
          <ConfidenceBadge value={t.confidence} />
        </div>
        {t.description && <p dir="auto" className="max-w-[70ch] text-sm text-muted-foreground">{t.description}</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-[13px] font-semibold">Owner</span>
            <NativeSelect className="h-8 text-[13px]" value={t.assignee_member_id ?? ''}
              onChange={(e) => update.mutate({ id: t.id, assignee_member_id: e.target.value || null })}>
              <option value="">Unassigned</option>
              {members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
            </NativeSelect>
            {!t.assignee_member_id && t.assignee_raw_name && <span className="mt-1 block text-xs text-warning">Heard “{t.assignee_raw_name}”, not matched to a member</span>}
            {t.assignee_member_id && t.assignment_type && <span className="mt-1 block text-xs text-muted-foreground">{ASSIGN_LABEL[t.assignment_type] ?? t.assignment_type} in the meeting</span>}
          </label>
          <label className="block">
            <span className="mb-1 block text-[13px] font-semibold">Due date</span>
            <Input type="date" className={cn('h-8 text-[13px]', t.due_needs_confirmation && 'border-warning')} value={t.due_date ?? ''}
              onChange={(e) => update.mutate({ id: t.id, due_date: e.target.value || null })} />
            {t.due_raw_text && <span className="mt-1 block text-xs text-muted-foreground">Said <span className="speech italic text-foreground">“{t.due_raw_text}”</span>{t.due_needs_confirmation && <span className="text-warning">, check the date</span>}</span>}
          </label>
          <label className="block">
            <span className="mb-1 block text-[13px] font-semibold">Priority</span>
            <NativeSelect className="h-8 text-[13px]" value={t.priority ?? ''} onChange={(e) => update.mutate({ id: t.id, priority: (e.target.value || null) as Task['priority'] })}>
              <option value="">No priority</option>
              {['critical', 'high', 'medium', 'low'].map((p) => <option key={p} value={p}>{p}</option>)}
            </NativeSelect>
            {t.priority_source === 'ai_suggested' && <span className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><Sparkles className="size-3" /> Suggested by AI, not said</span>}
          </label>
        </div>
        <EvidenceList evidence={t.evidence} onJump={onJump} compact />
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={review.isPending}
            onClick={() => set('rejected')} aria-label={`Reject ${t.title}`}><X /> Reject</Button>
          <Button size="sm" disabled={review.isPending} onClick={() => set('approved')} aria-label={`Approve and publish ${t.title}`}><Check /> Approve & publish</Button>
        </div>
      </div>
    </article>
  )
}

/** Tasks in the report: what was agreed, who owns it, and whether it is on the board yet. */
export function TaskList({ tasks, onReview }: { tasks: Task[]; onReview: (id: string) => void }) {
  const members = useMembers()
  if (!tasks.length) return <EmptyState title="No action items detected" description="Tasks only appear when the conversation contains a concrete action." />
  return (
    <ul className="divide-y overflow-hidden rounded-lg border bg-card">
      {tasks.map((t) => {
        const owner = members.data?.find((m) => m.id === t.assignee_member_id)?.display_name
        return (
          <li key={t.id} className={cn('flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 text-sm', t.review_status === 'rejected' && 'opacity-55')}>
            <span dir="auto" className={cn('min-w-0 flex-1 font-medium', t.review_status === 'rejected' && 'line-through')}>{t.title}</span>
            <span className="flex items-center gap-1.5 text-muted-foreground">{owner ? <><Avatar name={owner} />{owner}</> : 'Unassigned'}</span>
            {t.due_date && <span className="tabular-nums text-muted-foreground">{fmtDate(t.due_date)}</span>}
            {t.review_status === 'pending' ? (
              <button type="button" onClick={() => onReview(t.id)}
                className="inline-flex items-center gap-1 rounded-md bg-mark/55 px-1.5 py-px text-xs font-semibold text-mark-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-mark/20 cursor-pointer">
                <Clock3 className="size-3" /> To review
              </button>
            ) : t.review_status === 'rejected' ? <Badge variant="destructive">Rejected</Badge>
              : <StatusPill tone={t.status === 'done' ? 'success' : 'primary'}>{t.status === 'todo' ? 'On the board' : t.status.replace('_', ' ')}</StatusPill>}
          </li>
        )
      })}
    </ul>
  )
}
