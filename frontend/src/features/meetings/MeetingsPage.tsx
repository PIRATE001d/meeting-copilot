import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Bot, Mic, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Page } from '@/app/layout'
import { MeetingStatusBadge } from '@/components/items'
import { Button, EmptyState, ErrorBox, Field, Input, NativeSelect, Skeleton } from '@/components/ui/core'
import { Dialog, DialogContent } from '@/components/ui/overlay'
import { api } from '@/lib/api'
import { onError, useWs } from '@/lib/queries'
import type { Meeting } from '@/lib/types'
import { BotBadge, MEET_RE } from './NotetakerBot'
import { useMeetings, useProjects } from '@/lib/queries'
import { dayLabel, fmtDuration, fmtTime } from '@/lib/utils'

export function MeetingsPage() {
  const meetings = useMeetings()
  const projects = useProjects()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const [project, setProject] = useState('')
  const sending = params.get('send') === '1'
  const setSending = (v: boolean) => setParams(v ? { send: '1' } : {}, { replace: true })
  const projectName = (id: string | null) => projects.data?.find((p) => p.id === id)?.name
  const rows = (meetings.data ?? []).filter(
    (m) => (!q || m.title.toLowerCase().includes(q.toLowerCase())) && (!project || m.project_id === project),
  )
  const groups = rows.reduce<{ day: string; items: typeof rows }[]>((acc, m) => {
    const day = dayLabel(m.scheduled_at ?? m.created_at)
    const last = acc[acc.length - 1]
    if (last?.day === day) last.items.push(m)
    else acc.push({ day, items: [m] })
    return acc
  }, [])

  return (
    <Page title="Meetings" description="Each meeting becomes a report you can check line by line against the transcript."
      actions={<>
        <Button variant="outline" asChild><Link to="/meetings/new"><Plus /> New meeting</Link></Button>
        <Button onClick={() => setSending(true)}><Bot /> Send notetaker</Button>
      </>}>
      <div className="mb-6 flex flex-wrap gap-2">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Find a meeting" aria-label="Find a meeting by title" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
        </div>
        <NativeSelect value={project} onChange={(e) => setProject(e.target.value)} className="w-full sm:w-48" aria-label="Filter by project">
          <option value="">All projects</option>
          {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </NativeSelect>
      </div>
      {meetings.error && <ErrorBox error={meetings.error} />}
      {meetings.isLoading && <Skeleton className="h-64" />}
      {meetings.data && rows.length === 0 && (
        <EmptyState icon={Mic} title={meetings.data.length ? 'No meetings match that search' : 'Record your first meeting'}
          description={meetings.data.length ? 'Try another title or clear the project filter.' : 'Send the notetaker into a call, record the room, upload a recording or paste a transcript.'}
          action={meetings.data.length ? <Button size="sm" variant="outline" onClick={() => { setQ(''); setProject('') }}>Clear filters</Button>
            : <Button asChild size="sm"><Link to="/meetings/new"><Plus /> New meeting</Link></Button>} />
      )}
      <div className="space-y-8">
        {groups.map((g) => (
          <section key={g.day}>
            <h2 className="mb-2 text-sm font-semibold text-muted-foreground">{g.day}</h2>
            <ul className="overflow-hidden rounded-xl border bg-card">
              {g.items.map((m) => {
                const botActive = m.bot_status && ['queued', 'launching', 'joining', 'waiting_admission', 'in_call'].includes(m.bot_status)
                return (
                  <li key={m.id} className="border-b last:border-b-0">
                    <Link to={`/meetings/${m.id}`}
                      className="group grid grid-cols-[4.75rem_1fr] items-center gap-x-4 gap-y-1.5 px-4 py-3.5 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:grid-cols-[4.75rem_1fr_6rem_5rem_auto] sm:px-5">
                      <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-muted-foreground">{fmtTime(m.scheduled_at ?? m.created_at)}</span>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold group-hover:text-primary">{m.title}</span>
                        {projectName(m.project_id) && <span className="block truncate text-sm text-muted-foreground">{projectName(m.project_id)}</span>}
                      </span>
                      <span className="col-start-2 text-sm text-muted-foreground sm:col-start-auto">{m.duration_s ? fmtDuration(m.duration_s) : 'Not recorded'}</span>
                      <span className="hidden text-sm tabular-nums text-muted-foreground sm:block">{m.task_count ? `${m.task_count} ${m.task_count === 1 ? 'task' : 'tasks'}` : ''}</span>
                      <span className="col-start-2 flex flex-wrap items-center gap-1.5 sm:col-start-auto sm:justify-end">
                        {botActive ? <BotBadge status={m.bot_status} /> : <MeetingStatusBadge status={m.status} stage={m.processing_stage} />}
                        {m.pending_review > 0 && m.status === 'ready' && <span className="mark rounded-[5px] text-xs font-semibold">{m.pending_review} to review</span>}
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
      {sending && <SendNotetakerDialog onClose={() => setSending(false)} />}
    </Page>
  )
}

/** Paste a Meet link → creates the meeting and sends the bot in one step. */
function SendNotetakerDialog({ onClose }: { onClose: () => void }) {
  const ws = useWs()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const valid = MEET_RE.test(url.trim())
  const go = useMutation({
    mutationFn: async () => {
      const m = await api<Meeting>(`/workspaces/${ws}/meetings`, {
        method: 'POST',
        json: { title: title.trim() || `Meeting ${new Date().toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`, scheduled_at: new Date().toISOString() },
      })
      await api(`/workspaces/${ws}/meetings/${m.id}/bot`, { method: 'POST', json: { meet_url: url.trim() } })
      return m
    },
    onSuccess: (m) => { qc.invalidateQueries({ queryKey: ['meetings'] }); navigate(`/meetings/${m.id}`) },
    onError,
  })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Send the notetaker to a call" description="It joins your Google Meet as a participant, takes notes, and leaves when the call ends.">
        <form className="space-y-4 p-5 sm:p-6" onSubmit={(e) => { e.preventDefault(); go.mutate() }}>
          <Field label="Google Meet link">
            <Input autoFocus placeholder="https://meet.google.com/abc-defg-hij" value={url} onChange={(e) => setUrl(e.target.value)} aria-invalid={!!url && !valid} />
            {url && !valid && <p className="text-xs text-destructive">Paste a link like meet.google.com/abc-defg-hij.</p>}
          </Field>
          <Field label="Title" hint="Optional. Participants are added from who speaks in the call.">
            <Input placeholder="Weekly product sync" value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!valid} loading={go.isPending}><Bot /> Send notetaker</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
