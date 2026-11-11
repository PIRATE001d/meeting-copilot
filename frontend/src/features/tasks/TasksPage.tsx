import { DndContext, type DragEndEvent, PointerSensor, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import { useMutation } from '@tanstack/react-query'
import { addDays, endOfMonth, endOfWeek, format, isSameMonth, isToday, startOfMonth, startOfWeek } from 'date-fns'
import { CalendarDays, ChevronLeft, ChevronRight, Columns3, List, MessageSquare, Plus, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Page } from '@/app/layout'
import { PriorityBadge } from '@/components/items'
import { Avatar, Badge, Button, Card, EmptyState, ErrorBox, Field, Input, NativeSelect, Skeleton, Textarea } from '@/components/ui/core'
import { Dialog, DialogContent } from '@/components/ui/overlay'
import { api } from '@/lib/api'
import { onError, useInvalidate, useMembers, useProjects, useTasks, useUpdateTask, useWs, type TaskFilters } from '@/lib/queries'
import type { Member, Task } from '@/lib/types'
import { cn, fmtDate } from '@/lib/utils'
import { STATUSES, TaskDrawer } from './TaskDrawer'

type View = 'board' | 'list' | 'calendar'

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
    <Page wide title="Tasks" description="Approved tasks from meetings and tasks you create yourself."
      actions={<Button onClick={() => setCreating(true)}><Plus /> New task</Button>}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border bg-card p-0.5">
          {([['board', Columns3, 'Board'], ['list', List, 'List'], ['calendar', CalendarDays, 'Calendar']] as const).map(([v, Icon, l]) => (
            <button key={v} onClick={() => set('view', v === 'board' ? null : v)}
              className={cn('flex items-center gap-1.5 rounded px-2.5 py-1 text-sm cursor-pointer', view === v ? 'bg-accent font-medium' : 'text-muted-foreground hover:text-foreground')}>
              <Icon className="size-4" />{l}
            </button>
          ))}
        </div>
        <Button size="sm" variant={filters.mine ? 'default' : 'outline'} onClick={() => set('mine', filters.mine ? null : '1')}>My tasks</Button>
        <NativeSelect className="h-8 w-40 text-xs" value={filters.assignee ?? ''} onChange={(e) => set('assignee', e.target.value || null)} disabled={!!filters.mine}>
          <option value="">All assignees</option>
          {members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
        </NativeSelect>
        <NativeSelect className="h-8 w-40 text-xs" value={filters.project_id ?? ''} onChange={(e) => set('project', e.target.value || null)}>
          <option value="">All projects</option>
          {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </NativeSelect>
        <NativeSelect className="h-8 w-32 text-xs" value={filters.priority ?? ''} onChange={(e) => set('priority', e.target.value || null)}>
          <option value="">Any priority</option>
          {['critical', 'high', 'medium', 'low'].map((p) => <option key={p} value={p}>{p}</option>)}
        </NativeSelect>
        <NativeSelect className="h-8 w-32 text-xs" value={filters.source ?? ''} onChange={(e) => set('source', e.target.value || null)}>
          <option value="">AI + manual</option>
          <option value="ai">AI-generated</option>
          <option value="manual">Manual</option>
        </NativeSelect>
      </div>

      {tasks.error && <ErrorBox error={tasks.error} />}
      {tasks.isLoading && <Skeleton className="h-96" />}
      {tasks.data && tasks.data.length === 0 && (
        <EmptyState icon={Columns3} title="No tasks here yet"
          description="Approve tasks in a meeting report to publish them, or create one manually."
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

function TaskCard({ t, member, onOpen }: { t: Task; member?: Member; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: t.id })
  const overdue = t.due_date && t.status !== 'done' && t.due_date < new Date().toISOString().slice(0, 10)
  return (
    <div ref={setNodeRef} {...attributes} {...listeners} onClick={onOpen}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
      className={cn('cursor-grab rounded-md border bg-card p-3 shadow-xs hover:border-primary/40 active:cursor-grabbing', isDragging && 'z-10 opacity-80 shadow-lg')}>
      <p className="text-sm font-medium leading-snug">{t.title}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <PriorityBadge priority={t.priority} source={t.priority_source} />
        {t.due_date && <Badge variant={overdue ? 'destructive' : 'secondary'}>{fmtDate(t.due_date)}</Badge>}
        {t.source === 'ai' && <Sparkles className="size-3 text-primary" aria-label="AI-generated" />}
        {!!t.comment_count && <span className="flex items-center gap-0.5 text-[11px] text-muted-foreground"><MessageSquare className="size-3" />{t.comment_count}</span>}
        <span className="ml-auto">{member ? <Avatar name={member.display_name} /> : <span className="text-[11px] text-muted-foreground">Unassigned</span>}</span>
      </div>
    </div>
  )
}

function Column({ status, label, children, count }: { status: string; label: string; children: React.ReactNode; count: number }) {
  const { setNodeRef, isOver } = useDroppable({ id: status })
  return (
    <div ref={setNodeRef} className={cn('flex min-h-64 w-72 shrink-0 flex-col rounded-lg bg-muted/50 p-2', isOver && 'ring-2 ring-primary/40')}>
      <div className="mb-2 flex items-center justify-between px-1.5 text-sm font-medium">
        {label}<span className="text-xs text-muted-foreground">{count}</span>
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
    <Card className="overflow-hidden">
      <table className="w-full text-sm">
        <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
          <tr>{['Task', 'Assignee', 'Due', 'Priority', 'Status', 'Source'].map((h) => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y">
          {sorted.map((t) => (
            <tr key={t.id} className="hover:bg-accent/50">
              <td className="px-4 py-2.5"><button className="text-left font-medium hover:text-primary cursor-pointer" onClick={() => onOpen(t.id)}>{t.title}</button></td>
              <td className="px-4 py-2.5">{members[t.assignee_member_id ?? '']?.display_name ?? <span className="text-muted-foreground">Unassigned</span>}</td>
              <td className="px-4 py-2.5 text-muted-foreground">{fmtDate(t.due_date)}</td>
              <td className="px-4 py-2.5"><PriorityBadge priority={t.priority} source={t.priority_source} /></td>
              <td className="px-4 py-2.5">
                <NativeSelect className="h-7 w-32 text-xs" value={t.status} onChange={(e) => update.mutate({ id: t.id, status: e.target.value as Task['status'] })}>
                  {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </NativeSelect>
              </td>
              <td className="px-4 py-2.5">{t.source === 'ai' ? <Badge><Sparkles />AI</Badge> : <Badge variant="secondary">Manual</Badge>}</td>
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
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Button size="icon-sm" variant="outline" onClick={() => setMonth(startOfMonth(addDays(month, -1)))} aria-label="Previous month"><ChevronLeft /></Button>
        <Button size="icon-sm" variant="outline" onClick={() => setMonth(startOfMonth(addDays(endOfMonth(month), 1)))} aria-label="Next month"><ChevronRight /></Button>
        <h2 className="font-medium">{format(month, 'MMMM yyyy')}</h2>
        <Button size="sm" variant="ghost" onClick={() => setMonth(startOfMonth(new Date()))}>Today</Button>
      </div>
      <Card className="grid grid-cols-7 overflow-hidden">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="border-b bg-muted/40 px-2 py-1.5 text-xs font-medium text-muted-foreground">{d}</div>)}
        {days.map((d) => {
          const key = format(d, 'yyyy-MM-dd')
          const due = tasks.filter((t) => t.due_date === key)
          return (
            <div key={key} className={cn('min-h-24 border-b border-r p-1.5', !isSameMonth(d, month) && 'bg-muted/30 text-muted-foreground')}>
              <div className={cn('mb-1 inline-flex size-6 items-center justify-center rounded-full text-xs', isToday(d) && 'bg-primary text-primary-foreground')}>{format(d, 'd')}</div>
              <div className="space-y-1">
                {due.map((t) => (
                  <button key={t.id} onClick={() => onOpen(t.id)}
                    className={cn('block w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] cursor-pointer', t.status === 'done' ? 'bg-success/15 line-through' : 'bg-primary/10 hover:bg-primary/20')}>
                    {t.title}
                  </button>
                ))}
              </div>
            </div>
          )
        })}
      </Card>
      {undated.length > 0 && <p className="text-xs text-muted-foreground">{undated.length} open task{undated.length === 1 ? '' : 's'} without a due date (see list view).</p>}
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
        <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
          <Field label="Title"><Input required autoFocus {...f('title')} /></Field>
          <Field label="Description"><Textarea {...f('description')} /></Field>
          <div className="grid grid-cols-2 gap-3">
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
