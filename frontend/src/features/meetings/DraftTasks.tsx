import { CheckCheck, Send, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { ConfidenceBadge, EvidenceList, ReviewFlags } from '@/components/items'
import { Badge, Button, EmptyState, Input, NativeSelect } from '@/components/ui/core'
import { Tooltip } from '@/components/ui/overlay'
import { useBulkReview, useMembers, usePublishTasks, useUpdateTask } from '@/lib/queries'
import type { EvidenceItem, Task } from '@/lib/types'
import { cn } from '@/lib/utils'

const ASSIGN_LABEL: Record<string, string> = { direct: 'assigned', volunteered: 'volunteered', accepted: 'accepted', self_commit: 'committed' }

export function DraftTasks({ tasks, onJump }: { tasks: Task[]; onJump?: (e: EvidenceItem) => void }) {
  const members = useMembers()
  const update = useUpdateTask()
  const publish = usePublishTasks()
  const bulk = useBulkReview()
  const [selected, setSelected] = useState<string[]>([])
  const drafts = tasks.filter((t) => t.publication === 'draft' && t.review_status !== 'rejected')
  const published = tasks.filter((t) => t.publication === 'published')
  const rejected = tasks.filter((t) => t.review_status === 'rejected')

  if (!tasks.length) return <EmptyState title="No action items detected" description="Tasks only appear when the conversation contains a concrete action." />

  const allSel = drafts.length > 0 && drafts.every((t) => selected.includes(t.id))
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  return (
    <div className="space-y-3">
      {drafts.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
            <input type="checkbox" checked={allSel} onChange={() => setSelected(allSel ? [] : drafts.map((t) => t.id))} className="size-4 accent-[var(--primary)]" />
            {selected.length ? `${selected.length} selected` : `${drafts.length} draft ${drafts.length === 1 ? 'task' : 'tasks'}: check the owner and date, then publish`}
          </label>
          <div className="flex gap-2">
            {selected.length > 0 && (
              <Button size="sm" variant="ghost" onClick={() => bulk.mutate({ items: selected.map((id) => ({ type: 'task', id })), review_status: 'rejected' }, { onSuccess: () => setSelected([]) })}>
                <X /> Reject
              </Button>
            )}
            <Button size="sm" loading={publish.isPending} disabled={!selected.length}
              onClick={() => publish.mutate(selected, { onSuccess: () => setSelected([]) })}>
              <Send /> Publish to board
            </Button>
          </div>
        </div>
      )}
      {drafts.map((t) => (
        <div key={t.id} className={cn('relative rounded-xl border bg-card py-4 pl-4 pr-3 before:absolute before:inset-y-3 before:left-0 before:w-[3px] before:rounded-r-full sm:pl-5', t.needs_review ? 'before:bg-warning' : 'before:bg-primary/45', selected.includes(t.id) && 'border-primary/50 ring-1 ring-primary/30')}>
          <div className="flex items-start gap-3">
            <input type="checkbox" className="mt-2.5 size-4 accent-[var(--primary)]" checked={selected.includes(t.id)} onChange={() => toggle(t.id)} aria-label="Select task" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center gap-2">
                <Input defaultValue={t.title} aria-label="Task title" className="h-9 border-transparent bg-transparent px-2 -mx-2 text-[15px] font-semibold hover:border-foreground/15" key={t.title}
                  onBlur={(e) => e.target.value.trim() && e.target.value !== t.title && update.mutate({ id: t.id, title: e.target.value.trim() })} />
                <ConfidenceBadge value={t.confidence} />
              </div>
              {t.description && <p className="max-w-[70ch] text-sm text-muted-foreground">{t.description}</p>}
              <div className="grid gap-2 sm:grid-cols-3">
                <div>
                  <NativeSelect className="h-8 text-[13px]" aria-label="Assignee" value={t.assignee_member_id ?? ''}
                    onChange={(e) => update.mutate({ id: t.id, assignee_member_id: e.target.value || null })}>
                    <option value="">Unassigned</option>
                    {members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
                  </NativeSelect>
                  {!t.assignee_member_id && t.assignee_raw_name && (
                    <p className="mt-1 text-xs text-warning">Heard “{t.assignee_raw_name}”, not matched to a member</p>
                  )}
                  {t.assignee_member_id && t.assignment_type && (
                    <p className="mt-1 text-xs text-muted-foreground">{ASSIGN_LABEL[t.assignment_type] ?? t.assignment_type} in the meeting</p>
                  )}
                </div>
                <div>
                  <Input type="date" aria-label="Due date" className={cn('h-8 text-[13px]', t.due_needs_confirmation && 'border-warning')} value={t.due_date ?? ''}
                    onChange={(e) => update.mutate({ id: t.id, due_date: e.target.value || null })} />
                  {t.due_raw_text && <p className="mt-1 text-xs text-muted-foreground">Said <span className="speech italic text-foreground">“{t.due_raw_text}”</span>{t.due_needs_confirmation && <span className="text-warning">, check the date</span>}</p>}
                </div>
                <div>
                  <NativeSelect className="h-8 text-[13px]" aria-label="Priority" value={t.priority ?? ''} onChange={(e) => update.mutate({ id: t.id, priority: (e.target.value || null) as Task['priority'] })}>
                    <option value="">No priority</option>
                    {['critical', 'high', 'medium', 'low'].map((p) => <option key={p} value={p}>{p}</option>)}
                  </NativeSelect>
                  {t.priority_source === 'ai_suggested' && <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><Sparkles className="size-3" /> Suggested by AI, not said</p>}
                </div>
              </div>
              <ReviewFlags reasons={t.review_reasons} needsReview={t.needs_review} status={t.review_status} />
              <EvidenceList evidence={t.evidence} onJump={onJump} compact />
            </div>
            <div className="flex flex-col gap-1">
              <Tooltip content="Approve and publish to the board">
                <Button size="icon-sm" variant="outline" onClick={() => publish.mutate([t.id])} aria-label="Publish"><CheckCheck /></Button>
              </Tooltip>
              <Tooltip content="Reject">
                <Button size="icon-sm" variant="ghost" onClick={() => bulk.mutate({ items: [{ type: 'task', id: t.id }], review_status: 'rejected' })} aria-label="Reject"><X /></Button>
              </Tooltip>
            </div>
          </div>
        </div>
      ))}
      {published.length > 0 && (
        <div className="pt-2">
          <h4 className="mb-2 text-sm font-semibold">Already on the board</h4>
          <div className="space-y-1">
            {published.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-3 rounded-lg border bg-card px-4 py-2.5 text-sm">
                <span className="truncate">{t.title}</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">{members.data?.find((m) => m.id === t.assignee_member_id)?.display_name ?? 'Unassigned'}</span>
                  <Badge variant="success" className="capitalize">{t.status.replace('_', ' ')}</Badge>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {rejected.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {rejected.length} rejected task{rejected.length === 1 ? '' : 's'}:{' '}
          {rejected.map((t, i) => (
            <span key={t.id}>{i > 0 && ', '}<button className="underline cursor-pointer" onClick={() => bulk.mutate({ items: [{ type: 'task', id: t.id }], review_status: 'pending' })}>{t.title}</button></span>
          ))} (click one to restore it)
        </p>
      )}
    </div>
  )
}
