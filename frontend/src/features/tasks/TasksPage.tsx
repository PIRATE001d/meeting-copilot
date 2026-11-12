import { DndContext, type DragEndEvent, PointerSensor, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import { useMutation } from '@tanstack/react-query'
import { addDays, endOfMonth, endOfWeek, format, isSameMonth, isToday, startOfMonth, startOfWeek } from 'date-fns'
import { CalendarDays, ChevronLeft, ChevronRight, Columns3, List, MessageSquare, Play, Plus, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Page } from '@/app/layout'
import { PriorityBadge } from '@/components/items'
import { Avatar, Badge, Button, Card, EmptyState, ErrorBox, Field, Input, NativeSelect, Skeleton, Textarea } from '@/components/ui/core'
import { Dialog, DialogContent } from '@/components/ui/overlay'
import { api } from '@/lib/api'
import { onError, useInvalidate, useMembers, useProjects, useTasks, useUpdateTask, useWs, type TaskFilters } from '@/lib/queries'
import type { Member, Task } from '@/lib/types'
import { cn, fmtDate, fmtTs } from '@/lib/utils'
import { STATUSES, TaskDrawer } from './TaskDrawer'

type View = 'board' | 'list' | 'calendar'

const STATUS_DOT: Record<string, string> = {
  todo: 'bg-muted-foreground/50', in_progress: 'bg-primary', in_review: 'bg-[#7a4b8c] dark:bg-[#c39ad4]', blocked: 'bg-destructive', done: 'bg-success',
}

export function TasksPage() {
  const [params, setParams] = useSearchParams()
  const view = (params.get('view') as View) || 'board'
  const openTask = params.get('task')
  const filters: TaskFilters = {
    mine: params.get('mine') === '1' || undefined,
    assignee: params.get('assignee') || undefined,
    project_id: params.get('project') || undefined,
    priority: params.get('priority') || undefined,
    source: params.get('source') || undefined,
  }
  const tasks = useTasks(filters)
  const members = useMembers()
  const projects = useProjects()
  const [creating, setCreating] = useState(false)
  const set = (k: string, v: string | null) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v)
    else p.delete(k)
    setParams(p, { replace: true })
  }
  const byId = Object.fromEntries((members.data ?? []).map((m) => [m.id, m]))

  return (
    <Page wide title="Tasks" eyebrow="Action items · Every task tied to what was said" description="Tasks approved from meetings, plus the ones you add yourself."
      actions={<Button onClick={() => setCreating(true)}><Plus /> New task</Button>}>
      {tasks.data && tasks.data.length > 0 && <Stats tasks={tasks.data} />}
      <div className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2.5 shadow-sm">
        <div className="inline-flex rounded-lg border bg-secondary p-0.5" role="tablist" aria-label="View">
          {([['board', Columns3, 'Board'], ['list', List, 'List'], ['calendar', CalendarDays, 'Calendar']] as const).map(([v, Icon, l]) => (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => set('view', v === 'board' ? null : v)}
              className={cn('flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer', view === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>
              <Icon className="size-4" />{l}
            </button>
          ))}
        </div>
        <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden />
        <Button size="sm" variant={filters.mine ? 'secondary' : 'outline'} aria-pressed={!!filters.mine} className={cn(filters.mine && 'ring-1 ring-primary/40 text-primary')} onClick={() => set('mine', filters.mine ? null : '1')}>Assigned to me</Button>
        <NativeSelect className="h-8 w-40 text-[13px]" aria-label="Assignee" value={filters.assignee ?? ''} onChange={(e) => set('assignee', e.target.value || null)} disabled={!!filters.mine}>
          <option value="">All assignees</option>
          {members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
        </NativeSelect>
        <NativeSelect className="h-8 w-40 text-[13px]" aria-label="Project" value={filters.project_id ?? ''} onChange={(e) => set('project', e.target.value || null)}>
          <option value="">All projects</option>
          {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </NativeSelect>
        <NativeSelect className="h-8 w-32 text-[13px]" aria-label="Priority" value={filters.priority ?? ''} onChange={(e) => set('priority', e.target.value || null)}>
          <option value="">Any priority</option>
          {['critical', 'high', 'medium', 'low'].map((p) => <option key={p} value={p}>{p}</option>)}
        </NativeSelect>
        <NativeSelect className="h-8 w-36 text-[13px]" aria-label="Source" value={filters.source ?? ''} onChange={(e) => set('source', e.target.value || null)}>
          <option value="">From anywhere</option>
          <option value="ai">From meetings</option>
          <option value="manual">Added by hand</option>
        </NativeSelect>
      </div>

      {tasks.error && <ErrorBox error={tasks.error} />}
      {tasks.isLoading && <Skeleton className="h-96" />}
      {tasks.data && tasks.data.length === 0 && (
        <EmptyState icon={Columns3} title="No tasks match"
          description="Publish tasks from a meeting report, add one by hand, or loosen the filters."
          action={<Button size="sm" onClick={() => setCreating(true)}><Plus /> New task</Button>} />
      )}
      {tasks.data && tasks.data.length > 0 && (
        view === 'board' ? <Board tasks={tasks.data} members={byId} onOpen={(id) => set('task', id)} />
          : view === 'list' ? <ListView tasks={tasks.data} members={byId} onOpen={(id) => set('task', id)} />
            : <CalendarView tasks={tasks.data} onOpen={(id) => set('task', id)} />
      )}
      {openTask && <TaskDrawer taskId={openTask} onClose={() => set('task', null)} />}
      {creating && <NewTaskDialog onClose={() => setCreating(false)} />}
    </Page>
  )
}

function Stats({ tasks }: { tasks: Task[] }) {
  const today = new Date().toISOString().slice(0, 10)
  const open = tasks.filter((t) => t.status !== 'done')
  const overdue = open.filter((t) => t.due_date && t.due_date < today).length
  const blocked = tasks.filter((t) => t.status === 'blocked').length
  const fromMeetings = tasks.filter((t) => t.source === 'ai').length
  const done = tasks.length - open.length
  const tiles: { label: string; value: React.ReactNode; note: string; tone?: 'mark' | 'danger' }[] = [
    { label: 'Open tasks', value: open.length, note: `${tasks.length} in total` },
    { label: 'Overdue', value: overdue, note: overdue ? 'Past their due date' : 'Nothing late', tone: overdue ? 'mark' : undefined },
    { label: 'Blocked', value: blocked, note: blocked ? 'Need unblocking' : 'Nothing blocked', tone: blocked ? 'danger' : undefined },
    { label: 'From meetings', value: fromMeetings, note: 'Linked to a quote' },
    { label: 'Done', value: tasks.length ? `${Math.round((done / tasks.length) * 100)}%` : '0%', note: `${done} completed` },
  ]
  return (
    <div className="mb-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
      {tiles.map((t) => (
        <div key={t.label} className={cn('rounded-xl border bg-card px-4 py-3 shadow-sm', t.tone === 'mark' && 'border-transparent bg-mark dark:bg-mark/20', t.tone === 'danger' && 'border-destructive/30 bg-destructive/[0.06]')}>
          <div className={cn('eyebrow', t.tone === 'mark' ? 'text-mark-foreground' : t.tone === 'danger' ? 'text-destructive' : 'text-muted-foreground')}>{t.label}</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className={cn('text-[28px] font-bold tabular-nums tracking-[-0.02em]', t.tone === 'mark' && 'text-mark-foreground', t.tone === 'danger' && 'text-destructive')}>{t.value}</span>
            <span className={cn('truncate text-xs', t.tone === 'mark' ? 'font-semibold text-mark-foreground' : 'text-muted-foreground')}>{t.note}</span>
          </div>
        </div>
      ))}
    </div>
  )
}

function TaskCard({ t, member, onOpen }: { t: Task; member?: Member; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: t.id })
  const overdue = t.due_date && t.status !== 'done' && t.due_date < new Date().toISOString().slice(0, 10)
  const quote = t.evidence?.[0]
  return (
    <div ref={setNodeRef} {...attributes} {...listeners} onClick={onOpen}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
      className={cn('cursor-grab rounded-lg border border-l-[3px] bg-card p-3 shadow-sm transition-[border-color,box-shadow] hover:border-outline/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing',
        t.priority === 'critical' ? 'border-l-destructive' : t.priority === 'high' ? 'border-l-[#c9a400] dark:border-l-mark' : 'border-l-primary/40',
        isDragging && 'z-10 rotate-1 shadow-[0_16px_32px_-12px_rgb(8_20_16/0.4)]')}>
      <div className="mb-1.5 flex items-center gap-1.5">
        <PriorityBadge priority={t.priority} source={t.priority_source} />
        {t.source === 'ai' && <span className="ml-auto flex items-center gap-1 text-[11px] font-semibold text-primary"><Sparkles className="size-3" />From a meeting</span>}
      </div>
      <p className="text-[15px] font-semibold leading-snug">{t.title}</p>
      {quote && (
        <div className="mt-2 rounded-md border-l-2 border-mark bg-secondary px-2.5 py-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-primary">
            <span className="truncate">{t.meeting_title ?? 'Meeting'}</span>
            <span className="timecode flex items-center gap-0.5"><Play className="size-2.5" />{fmtTs(quote.start_ms)}</span>
          </div>
          <p dir="auto" className="speech mt-0.5 line-clamp-3 text-start text-[14px] italic leading-snug">“<span className="mark">{quote.quote}</span>”</p>
        </div>
      )}
      <div className="mt-2.5 flex items-center gap-2 border-t pt-2.5">
        {member ? <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium"><Avatar name={member.display_name} />{member.display_name}</span> : <span className="text-xs text-muted-foreground">No owner</span>}
        {!!t.comment_count && <span className="flex items-center gap-0.5 text-[11px] text-muted-foreground"><MessageSquare className="size-3" />{t.comment_count}</span>}
        {t.due_date && <span className={cn('ml-auto flex shrink-0 items-center gap-1 text-xs font-semibold tabular-nums', overdue ? 'text-destructive' : 'text-muted-foreground')}><CalendarDays className="size-3.5" />{overdue ? 'Late · ' : ''}{fmtDate(t.due_date)}</span>}
      </div>
    </div>
  )
}

function Column({ status, label, children, count }: { status: string; label: string; children: React.ReactNode; count: number }) {
  const { setNodeRef, isOver } = useDroppable({ id: status })
  return (
    <div ref={setNodeRef} className={cn('flex min-h-72 w-[19rem] shrink-0 flex-col rounded-xl border border-border bg-secondary p-2 transition-shadow', isOver && 'ring-2 ring-primary/50')}>
      <div className="mb-2 flex items-center gap-2 px-1.5 pt-1 text-sm font-semibold">
        <span className={cn('size-2 rounded-full', STATUS_DOT[status])} aria-hidden />{label}<span className="rounded-full bg-card px-2 text-xs font-semibold tabular-nums text-muted-foreground ring-1 ring-border">{count}</span>
      </div>
      <div className="flex-1 space-y-2">{children}</div>
    </div>
  )
}

function Board({ tasks, members, onOpen }: { tasks: Task[]; members: Record<string, Member>; onOpen: (id: string) => void }) {
  const update = useUpdateTask()
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const onDragEnd = (e: DragEndEvent) => {
    const t = tasks.find((x) => x.id === e.active.id)
    const to = e.over?.id as Task['status'] | undefined
    if (t && to && t.status !== to) update.mutate({ id: t.id, status: to })
  }
  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="flex gap-3 overflow-x-auto pb-4 scrollbar-thin">
        {STATUSES.map(([s, label]) => {
          const col = tasks.filter((t) => t.status === s)
          return (
            <Column key={s} status={s} label={label} count={col.length}>
              {col.map((t) => <TaskCard key={t.id} t={t} member={members[t.assignee_member_id ?? '']} onOpen={() => onOpen(t.id)} />)}
            </Column>
          )
        })}
      </div>
    </DndContext>
  )
}

function ListView({ tasks, members, onOpen }: { tasks: Task[]; members: Record<string, Member>; onOpen: (id: string) => void }) {
  const update = useUpdateTask()
  const sorted = [...tasks].sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'))
  return (
    <Card className="overflow-x-auto shadow-sm">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="border-b bg-secondary text-left text-muted-foreground">
          <tr>{['Task', 'Assignee', 'Due', 'Priority', 'Status', 'Source'].map((h) => <th key={h} className="eyebrow px-4 py-3">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y">
          {sorted.map((t) => (
            <tr key={t.id} className="hover:bg-secondary">
              <td className="px-4 py-2.5"><button className="text-left font-semibold hover:text-primary cursor-pointer" onClick={() => onOpen(t.id)}>{t.title}</button></td>
              <td className="px-4 py-2.5">{members[t.assignee_member_id ?? '']?.display_name ?? <span className="text-muted-foreground">Unassigned</span>}</td>
              <td className="px-4 py-2.5 text-muted-foreground">{fmtDate(t.due_date)}</td>
              <td className="px-4 py-2.5"><PriorityBadge priority={t.priority} source={t.priority_source} /></td>
              <td className="px-4 py-2.5">
                <NativeSelect className="h-7 w-32 text-xs" value={t.status} onChange={(e) => update.mutate({ id: t.id, status: e.target.value as Task['status'] })}>
                  {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </NativeSelect>
              </td>
              <td className="px-4 py-2.5">{t.source === 'ai' ? <Badge><Sparkles />Meeting</Badge> : <Badge variant="secondary">By hand</Badge>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

function CalendarView({ tasks, onOpen }: { tasks: Task[]; onOpen: (id: string) => void }) {
  const [month, setMonth] = useState(startOfMonth(new Date()))
  const start = startOfWeek(month, { weekStartsOn: 1 })
  const end = endOfWeek(endOfMonth(month), { weekStartsOn: 1 })
  const days: Date[] = []
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d)
  const undated = tasks.filter((t) => !t.due_date && t.status !== 'done')
  return (
    <div className="space-y-3 overflow-x-auto">
      <div className="flex items-center gap-2">
        <Button size="icon-sm" variant="outline" onClick={() => setMonth(startOfMonth(addDays(month, -1)))} aria-label="Previous month"><ChevronLeft /></Button>
        <Button size="icon-sm" variant="outline" onClick={() => setMonth(startOfMonth(addDays(endOfMonth(month), 1)))} aria-label="Next month"><ChevronRight /></Button>
        <h2 className="text-lg font-bold">{format(month, 'MMMM yyyy')}</h2>
        <Button size="sm" variant="ghost" onClick={() => setMonth(startOfMonth(new Date()))}>Today</Button>
      </div>
      <Card className="grid min-w-[700px] grid-cols-7 overflow-hidden">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="eyebrow border-b bg-secondary px-2 py-2.5 text-muted-foreground">{d}</div>)}
        {days.map((d) => {
          const key = format(d, 'yyyy-MM-dd')
          const due = tasks.filter((t) => t.due_date === key)
          return (
            <div key={key} className={cn('min-h-24 border-b border-r p-1.5', !isSameMonth(d, month) && 'bg-muted/30 text-muted-foreground')}>
              <div className={cn('mb-1 inline-flex size-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums', isToday(d) && 'bg-primary text-primary-foreground')}>{format(d, 'd')}</div>
              <div className="space-y-1">
                {due.map((t) => (
                  <button key={t.id} onClick={() => onOpen(t.id)}
                    className={cn('block w-full truncate rounded-md px-1.5 py-0.5 text-left text-xs font-medium cursor-pointer', t.status === 'done' ? 'bg-success/15 text-muted-foreground line-through' : 'bg-primary/12 hover:bg-primary/20')}>
                    {t.title}
                  </button>
                ))}
              </div>
            </div>
          )
        })}
      </Card>
      {undated.length > 0 && <p className="text-sm text-muted-foreground">{undated.length} open {undated.length === 1 ? 'task has' : 'tasks have'} no due date. They're in the list view.</p>}
    </div>
  )
}

function NewTaskDialog({ onClose }: { onClose: () => void }) {
  const ws = useWs()
  const members = useMembers()
  const projects = useProjects()
  const invalidate = useInvalidate()
  const [form, setForm] = useState({ title: '', description: '', assignee_member_id: '', due_date: '', priority: '', project_id: '' })
  const create = useMutation({
    mutationFn: () => api(`/workspaces/${ws}/tasks`, {
      method: 'POST',
      json: { ...form, assignee_member_id: form.assignee_member_id || null, due_date: form.due_date || null, priority: form.priority || null, project_id: form.project_id || null },
    }),
    onSuccess: () => { invalidate(); onClose() },
    onError,
  })
  const f = (k: keyof typeof form) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value }) })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="New task">
        <form className="space-y-4 p-5 sm:p-6" onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
          <Field label="Title"><Input required autoFocus {...f('title')} /></Field>
          <Field label="Description"><Textarea {...f('description')} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Assignee"><NativeSelect {...f('assignee_member_id')}><option value="">Unassigned</option>{members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}</NativeSelect></Field>
            <Field label="Due date"><Input type="date" {...f('due_date')} /></Field>
            <Field label="Priority"><NativeSelect {...f('priority')}><option value="">None</option>{['critical', 'high', 'medium', 'low'].map((p) => <option key={p}>{p}</option>)}</NativeSelect></Field>
            <Field label="Project"><NativeSelect {...f('project_id')}><option value="">No project</option>{projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</NativeSelect></Field>
          </div>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={create.isPending}>Create task</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
