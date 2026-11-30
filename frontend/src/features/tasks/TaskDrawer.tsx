import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Mic, Sparkles, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { EvidenceList, ReviewFlags } from '@/components/items'
import { Badge, Button, Field, Input, NativeSelect, Spinner, Textarea } from '@/components/ui/core'
import { ConfirmDialog } from '@/components/ui/confirm'
import { Dialog, DialogContent } from '@/components/ui/overlay'
import { api } from '@/lib/api'
import { onError, useInvalidate, useMembers, useProjects, useTaskComments, useTaskHistory, useUpdateTask, useWs } from '@/lib/queries'
import type { Task } from '@/lib/types'
import { fmtDate } from '@/lib/utils'

export const STATUSES: [Task['status'], string][] = [
  ['todo', 'To Do'], ['in_progress', 'In Progress'], ['in_review', 'In Review'], ['blocked', 'Blocked'], ['done', 'Done'],
]
const FIELD_LABEL: Record<string, string> = {
  assignee_member_id: 'assignee', due_date: 'due date', review_status: 'review', publication: 'publication',
}

export function TaskDrawer({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const ws = useWs()
  const qc = useQueryClient()
  const invalidate = useInvalidate()
  const [deleting, setDeleting] = useState(false)
  const members = useMembers()
  const projects = useProjects()
  const task = useQuery({ queryKey: ['task', ws, taskId], queryFn: () => api<Task>(`/workspaces/${ws}/tasks/${taskId}`) })
  const comments = useTaskComments(taskId)
  const history = useTaskHistory(taskId)
  const update = useUpdateTask()
  const [comment, setComment] = useState('')
  const memberName = (id: unknown) => members.data?.find((m) => m.id === id)?.display_name ?? (id ? 'someone' : 'nobody')

  const patch = (p: Partial<Task>) => update.mutate({ id: taskId, ...p }, { onSuccess: () => qc.invalidateQueries({ queryKey: ['task'] }) })
  const addComment = useMutation({
    mutationFn: () => api(`/workspaces/${ws}/tasks/${taskId}/comments`, { method: 'POST', json: { body: comment } }),
    onSuccess: () => { setComment(''); qc.invalidateQueries({ queryKey: ['comments'] }); qc.invalidateQueries({ queryKey: ['history'] }) },
    onError,
  })
  const del = useMutation({
    mutationFn: () => api(`/workspaces/${ws}/tasks/${taskId}`, { method: 'DELETE' }),
    onSuccess: () => { invalidate(); onClose() },
    onError,
  })

  const t = task.data
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent side="right" title={t?.title ?? 'Task'} description={t ? (t.source === 'ai' ? 'Picked up from a meeting' : 'Added by hand') : undefined}>
        {!t ? <div className="p-6"><Spinner /></div> : (
          <div className="space-y-6 p-5 sm:p-6">
            <div className="flex flex-wrap gap-1.5">
              {t.source === 'ai' ? <Badge><Sparkles />From a meeting</Badge> : <Badge variant="secondary">Added by hand</Badge>}
              {t.publication === 'draft' && <Badge variant="warning">Draft, not on the board yet</Badge>}
              {t.meeting_id && (
                <Link to={`/meetings/${t.meeting_id}`} onClick={onClose}><Badge variant="outline"><Mic />{t.meeting_title ?? 'Source meeting'}</Badge></Link>
              )}
            </div>
            <Field label="Title"><Input key={t.title} defaultValue={t.title} onBlur={(e) => e.target.value.trim() && e.target.value !== t.title && patch({ title: e.target.value.trim() })} /></Field>
            <Field label="Description"><Textarea key={t.description} defaultValue={t.description} onBlur={(e) => e.target.value !== t.description && patch({ description: e.target.value })} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Status">
                <NativeSelect value={t.status} onChange={(e) => patch({ status: e.target.value as Task['status'] })}>
                  {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Assignee">
                <NativeSelect value={t.assignee_member_id ?? ''} onChange={(e) => patch({ assignee_member_id: e.target.value || null })}>
                  <option value="">Unassigned</option>
                  {members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Due date" hint={t.due_raw_text ? `Said in meeting: “${t.due_raw_text}”` : undefined}>
                <Input type="date" value={t.due_date ?? ''} onChange={(e) => patch({ due_date: e.target.value || null })} />
              </Field>
              <Field label="Priority" hint={t.priority_source === 'ai_suggested' ? 'AI-suggested' : undefined}>
                <NativeSelect value={t.priority ?? ''} onChange={(e) => patch({ priority: (e.target.value || null) as Task['priority'] })}>
                  <option value="">None</option>
                  {['critical', 'high', 'medium', 'low'].map((p) => <option key={p} value={p}>{p}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Project" className="sm:col-span-2">
                <NativeSelect value={t.project_id ?? ''} onChange={(e) => patch({ project_id: e.target.value || null })}>
                  <option value="">No project</option>
                  {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </NativeSelect>
              </Field>
            </div>
            {(t.related_feature || t.dependencies.length > 0 || t.blockers) && (
              <div className="space-y-1 text-sm">
                {t.related_feature && <p><span className="text-muted-foreground">Feature:</span> {t.related_feature}</p>}
                {t.dependencies.length > 0 && <p><span className="text-muted-foreground">Depends on:</span> {t.dependencies.join(', ')}</p>}
                {t.blockers && <p><span className="text-muted-foreground">Blockers:</span> {t.blockers}</p>}
              </div>
            )}
            <ReviewFlags reasons={t.review_reasons} needsReview={t.needs_review} status={t.review_status} />
            {t.evidence.length > 0 && (
              <div>
                <h4 className="text-sm font-semibold">What was said</h4>
                <EvidenceList evidence={t.evidence} />
              </div>
            )}

            <div>
              <h4 className="mb-2 text-sm font-semibold">Comments</h4>
              <div className="space-y-2">
                {comments.data?.map((c) => (
                  <div key={c.id} className="rounded-lg bg-muted/60 p-3 text-sm">
                    <div className="mb-1 flex items-baseline gap-2 text-xs text-muted-foreground"><span className="text-sm font-semibold text-foreground">{c.author_name}</span>{fmtDate(c.created_at, true)}</div>
                    <p className="whitespace-pre-wrap">{c.body}</p>
                  </div>
                ))}
              </div>
              <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (comment.trim()) addComment.mutate() }}>
                <Input placeholder="Write a comment or progress update" aria-label="Comment" value={comment} onChange={(e) => setComment(e.target.value)} />
                <Button type="submit" loading={addComment.isPending} disabled={!comment.trim()}>Post comment</Button>
              </form>
            </div>

            <div>
              <h4 className="mb-2 text-sm font-semibold">History</h4>
              <ul className="space-y-2 border-l pl-4 text-sm text-muted-foreground">
                {history.data?.map((h) => (
                  <li key={h.id}>
                    <span className="font-medium text-foreground">{h.actor_name ?? 'System'}</span>{' '}
                    {h.action === 'updated' || h.action === 'status_changed'
                      ? Object.entries(h.diff).map(([k, v]) => {
                          const fmt = (x: unknown) => (k === 'assignee_member_id' ? memberName(x) : String(x ?? '—').replace('_', ' '))
                          return `changed ${FIELD_LABEL[k] ?? k.replace('_', ' ')} from ${fmt(v.from)} to ${fmt(v.to)}`
                        }).join('; ')
                      : h.action}{' '}
                    <span className="ml-1 text-xs">{fmtDate(h.created_at, true)}</span>
                  </li>
                ))}
                {history.data?.length === 0 && <li>No changes yet.</li>}
              </ul>
            </div>
            <div className="border-t pt-4">
              <Button variant="ghost" className="text-destructive" onClick={() => setDeleting(true)}><Trash2 /> Delete task</Button>
              <ConfirmDialog open={deleting} onOpenChange={setDeleting} title="Delete this task?" description="The task and its comments are deleted. This can't be undone."
                confirmLabel="Delete task" loading={del.isPending} onConfirm={() => del.mutate()} />
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
