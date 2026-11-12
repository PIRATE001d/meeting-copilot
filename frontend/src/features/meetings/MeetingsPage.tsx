import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Bot, MessageSquareText, Mic, Plus, Search, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Page } from '@/app/layout'
import { MeetingStatusBadge } from '@/components/items'
import { Button, EmptyState, ErrorBox, Field, Input, NativeSelect, Skeleton, StatusPill } from '@/components/ui/core'
import { Dialog, DialogContent } from '@/components/ui/overlay'
import { api } from '@/lib/api'
import { onError, useWs } from '@/lib/queries'
import type { Meeting } from '@/lib/types'
import { BotBadge, MEET_RE } from './NotetakerBot'
import { useMeetings, useProjects } from '@/lib/queries'
import { cn, dayLabel, fmtDuration, fmtTime } from '@/lib/utils'

export function MeetingsPage() {
  const meetings = useMeetings()
  const projects = useProjects()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const [project, setProject] = useState('')
  const [status, setStatus] = useState('')
  const sending = params.get('send') === '1'
  const setSending = (v: boolean) => setParams(v ? { send: '1' } : {}, { replace: true })
  const projectName = (id: string | null) => projects.data?.find((p) => p.id === id)?.name
  const rows = (meetings.data ?? []).filter(
    (m) => (!q || m.title.toLowerCase().includes(q.toLowerCase())) && (!project || m.project_id === project)
      && (!status || (status === 'review' ? m.pending_review > 0 && m.status === 'ready' : status === 'processing' ? m.status === 'processing' || m.status === 'recording' : m.status === status)),
  )

  const needReview = rows.filter((m) => m.pending_review > 0 && m.status === 'ready').length
  const filtered = !!(q || project || status)

  return (
    <Page title="Meetings" eyebrow="Meeting minutes · All recordings"
      description="Each meeting becomes a report you can check line by line against the transcript."
      wide
      actions={<>
        <Button variant="outline" onClick={() => setSending(true)}><Bot /> Send notetaker</Button>
        <Button asChild><Link to="/meetings/new"><Plus /> New meeting</Link></Button>
      </>}>
      <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2.5 shadow-sm">
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Find a meeting by title" aria-label="Find a meeting by title" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
        </div>
        <NativeSelect value={project} onChange={(e) => setProject(e.target.value)} className="w-full sm:w-44" aria-label="Filter by project">
          <option value="">All projects</option>
          {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </NativeSelect>
        <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)} className="w-full sm:w-40" aria-label="Filter by state">
          <option value="">All states</option>
          <option value="review">Needs review</option>
          <option value="ready">Ready</option>
          <option value="processing">Processing</option>
          <option value="draft">Draft</option>
          <option value="failed">Failed</option>
        </NativeSelect>
        {filtered && <Button variant="ghost" size="sm" onClick={() => { setQ(''); setProject(''); setStatus('') }}><X /> Clear filters</Button>}
        {meetings.data && (
          <div className="ml-auto flex items-center gap-2 px-1 text-sm text-muted-foreground">
            <span>Showing <span className="font-semibold text-foreground">{rows.length}</span> {rows.length === 1 ? 'meeting' : 'meetings'}</span>
            {needReview > 0 && <StatusPill tone="review">{needReview} need review</StatusPill>}
          </div>
        )}
      </div>
      {meetings.error && <ErrorBox error={meetings.error} />}
      {meetings.isLoading && <Skeleton className="h-64" />}
      {meetings.data && rows.length === 0 && (
        <EmptyState icon={Mic} title={meetings.data.length ? 'No meetings match that search' : 'Record your first meeting'}
          description={meetings.data.length ? 'Try another title or clear the filters.' : 'Send the notetaker into a call, record the room, upload a recording or paste a transcript.'}
          action={meetings.data.length ? <Button size="sm" variant="outline" onClick={() => { setQ(''); setProject(''); setStatus('') }}>Clear filters</Button>
            : <Button asChild size="sm"><Link to="/meetings/new"><Plus /> New meeting</Link></Button>} />
      )}
      {rows.length > 0 && (
        <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
          <div className="eyebrow hidden grid-cols-[minmax(0,1fr)_10rem_6rem_7rem_9rem_7rem] gap-4 border-b bg-secondary px-5 py-3 text-muted-foreground md:grid">
            <span>Meeting</span><span>Date &amp; time</span><span>Length</span><span>Tasks</span><span>State</span><span className="text-right">Action</span>
          </div>
          <ul>
            {rows.map((m) => {
              const botActive = m.bot_status && ['queued', 'launching', 'joining', 'waiting_admission', 'in_call'].includes(m.bot_status)
              const when = m.scheduled_at ?? m.created_at
              const review = m.pending_review > 0 && m.status === 'ready'
              return (
                <li key={m.id} className={cn('border-b last:border-b-0', (botActive || m.status === 'recording') && 'bg-primary/[0.04]')}>
                  <Link to={`/meetings/${m.id}`}
                    className="group flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3.5 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:grid md:grid-cols-[minmax(0,1fr)_10rem_6rem_7rem_9rem_7rem] md:gap-x-4 md:px-5 md:py-4">
                    <span className="w-full min-w-0 md:w-auto">
                      <span className="block truncate text-[15px] font-semibold group-hover:text-primary">{m.title}</span>
                      <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {projectName(m.project_id) && <span className="eyebrow rounded-[3px] border border-border bg-muted px-1.5 py-px text-muted-foreground">{projectName(m.project_id)}</span>}
                        {review && <span className="inline-flex items-center gap-1 rounded-[3px] bg-mark px-1.5 py-px text-xs font-semibold text-mark-foreground dark:bg-mark/25"><MessageSquareText className="size-3" />{m.pending_review} to review</span>}
                      </span>
                    </span>
                    <span className="text-sm tabular-nums">
                      <span className="font-semibold md:block">{dayLabel(when)}</span>{' '}
                      <span className="text-muted-foreground">{fmtTime(when)}</span>
                    </span>
                    <span>
                      {m.duration_s
                        ? <span className="timecode rounded-[3px] border border-primary/25 bg-primary/8 px-1.5 py-0.5 text-xs text-primary">{fmtDuration(m.duration_s)}</span>
                        : <span className="text-sm italic text-muted-foreground">Not recorded</span>}
                    </span>
                    <span className={cn('text-sm tabular-nums text-muted-foreground', !m.task_count && 'hidden md:inline')}>{m.task_count ? <><span className="font-semibold text-foreground">{m.task_count}</span> {m.task_count === 1 ? 'task' : 'tasks'}</> : '—'}</span>
                    <span className="ml-auto md:ml-0">{botActive ? <BotBadge status={m.bot_status} /> : review ? <StatusPill tone="review">Review</StatusPill> : <MeetingStatusBadge status={m.status} stage={m.processing_stage} />}</span>
                    <span className="hidden md:block md:text-right">
                      <span className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 text-sm font-semibold shadow-sm transition-colors group-hover:border-primary/40 group-hover:text-primary">
                        {m.status === 'draft' ? 'Capture' : 'Inspect'} <ArrowRight className="size-3.5" />
                      </span>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      )}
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
