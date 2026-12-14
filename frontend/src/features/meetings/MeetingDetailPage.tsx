import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CalendarDays, Check, ClipboardCheck, Clock, Download, FileText, MoreHorizontal, RefreshCw, ScrollText, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { MeetingStatusBadge, stageLabel } from '@/components/items'
import { ConfirmDialog } from '@/components/ui/confirm'
import { Avatar, Button, ErrorBox, Skeleton } from '@/components/ui/core'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlay'
import { api } from '@/lib/api'
import { onError, useInvalidate, useItems, useMeeting, useWs } from '@/lib/queries'
import { reviewQueue, reviewableCount } from '@/lib/review'
import type { EvidenceItem } from '@/lib/types'
import { useCrumb } from '@/lib/store'
import { cn, fmtDate, fmtDuration } from '@/lib/utils'
import { CapturePanel } from './CapturePanel'
import { BotStatusCard } from './NotetakerBot'
import { LiveTranscriptPanel, useLiveWatch } from './LiveTranscriptPanel'
import { BOT_ACTIVE } from '@/lib/types'
import { ReportView } from './ReportView'
import { ReviewQueue } from './ReviewQueue'
import { TranscriptView, type TranscriptHandle } from './TranscriptView'

const STAGES = ['ingest', 'transcribe', 'diarize', 'extract']

/** Live transcript of a recording running in another tab or device. */
function RemoteLiveTranscript({ workspaceId, meetingId }: { workspaceId: string; meetingId: string }) {
  const live = useLiveWatch(workspaceId, meetingId, true)
  return <LiveTranscriptPanel className="mt-5" segments={live.segments} partial={live.partial}
    emptyText={live.state === 'live' ? 'Listening. Words appear a second or two after someone speaks.' : 'Connecting to the live transcript…'} />
}

export function MeetingDetailPage() {
  const { id } = useParams<{ id: string }>()
  const ws = useWs()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const invalidate = useInvalidate()
  const [params, setParams] = useSearchParams()
  const meeting = useMeeting(id!)
  const ready = meeting.data?.status === 'ready' || (meeting.data?.status === 'failed' && !!meeting.data?.duration_s)
  const items = useItems(id!, ready)
  const transcriptRef = useRef<TranscriptHandle>(null)
  const [highlight, setHighlight] = useState<string | null>(() => params.get('at'))
  const [deleting, setDeleting] = useState(false)
  const queue = useMemo(() => (items.data ? reviewQueue(items.data) : []), [items.data])
  const reviewable = items.data ? reviewableCount(items.data) : 0
  const asked = params.get('tab')
  // Open on Review while anything is pending; once the reviewer is in the Review tab it stays there, so the finish is seen.
  const tab = asked === 'transcript' || asked === 'report' || asked === 'review' ? asked : queue.length ? 'review' : 'report'
  const go = (t: string, focus?: string) => setParams(focus ? { tab: t, item: focus } : { tab: t }, { replace: true })

  const setCrumb = useCrumb((s) => s.setCrumb)
  useEffect(() => { setCrumb(meeting.data?.title ?? null); return () => setCrumb(null) }, [meeting.data?.title, setCrumb])

  const prevStatus = useRef(meeting.data?.status)
  useEffect(() => {
    const st = meeting.data?.status
    if (prevStatus.current && prevStatus.current !== st) {
      if (st === 'ready') { toast.success('Analysis complete'); invalidate(); qc.invalidateQueries({ queryKey: ['transcript'] }) }
      if (st === 'failed') toast.error('Processing failed')
    }
    prevStatus.current = st
  }, [meeting.data?.status, invalidate, qc])

  const rerun = useMutation({
    mutationFn: () => api(`/workspaces/${ws}/meetings/${id}/extract`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['meeting'] }),
    onError,
  })
  const del = useMutation({
    mutationFn: () => api(`/workspaces/${ws}/meetings/${id}`, { method: 'DELETE' }),
    onSuccess: () => { invalidate(); navigate('/meetings') },
    onError,
  })

  const jump = (e: EvidenceItem) => {
    setParams({ tab: 'transcript' }, { replace: true })
    setHighlight(e.segment_id)
    setTimeout(() => transcriptRef.current?.jumpTo(e.segment_id, e.start_ms), 50)
  }

  const exportMd = async () => {
    const md = await api<string>(`/workspaces/${ws}/meetings/${id}/report.md`)
    const blob = new Blob([md], { type: 'text/markdown' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${meeting.data?.title.replace(/[^\w-]+/g, '_') ?? 'meeting'}.md`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  if (meeting.error) return <div className="p-8"><ErrorBox error={meeting.error} /></div>
  if (!meeting.data) return <div className="space-y-4 p-8"><Skeleton className="h-10 w-1/3" /><Skeleton className="h-96" /></div>
  const m = meeting.data
  const botActive = !!m.bot_status && BOT_ACTIVE.includes(m.bot_status)
  const when = m.scheduled_at ?? m.started_at ?? m.created_at

  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-16 pt-5 sm:px-8 sm:pt-7">
      <Link to="/meetings" className="mb-4 inline-flex items-center gap-1 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ArrowLeft className="size-4" /> Meetings
      </Link>
      <header className="mb-7 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[28px] font-bold leading-tight tracking-[-0.025em] sm:text-[32px]">{m.title}</h1>
            <MeetingStatusBadge status={m.status} stage={m.processing_stage} pending={items.data ? queue.length : undefined} />
          </div>
          <dl className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-border bg-secondary px-3.5 py-2 text-sm text-muted-foreground">
            <div className="flex items-center gap-1.5"><dt className="sr-only">Date</dt><CalendarDays className="size-4" /><dd>{fmtDate(when, true)} ({m.timezone})</dd></div>
            <div className="flex items-center gap-1.5"><dt className="sr-only">Length</dt><Clock className="size-4" /><dd>{m.duration_s ? fmtDuration(m.duration_s) : 'Not recorded yet'}</dd></div>
            <div className="flex items-center gap-2">
              <dt className="sr-only">Participants</dt>
              {m.participants.length ? (
                <dd className="flex items-center gap-2">
                  <span className="flex -space-x-1.5">{m.participants.slice(0, 5).map((p) => <Avatar key={p.id} name={p.display_name} className="ring-2 ring-secondary" />)}</span>
                  <span className="max-w-[22rem] truncate">{m.participants.map((p) => p.display_name).join(', ')}</span>
                </dd>
              ) : <dd>No participants yet</dd>}
            </div>
          </dl>
        </div>
        <div className="flex items-center gap-2">
          {ready && <Button variant="outline" onClick={exportMd}><Download /> Export Markdown</Button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="More actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem disabled={!ready && m.status !== 'failed'} onSelect={() => rerun.mutate()}><RefreshCw /> Re-run AI analysis</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive" onSelect={() => setDeleting(true)}>
                <Trash2 className="!text-destructive" /> Delete meeting
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <ConfirmDialog open={deleting} onOpenChange={setDeleting} title={`Delete “${m.title}”?`}
        description="Its recording, transcript and extracted decisions, features and notes are deleted. Its tasks are kept but lose their link to this meeting. This can't be undone."
        confirmLabel="Delete meeting" loading={del.isPending} onConfirm={() => del.mutate()} />

      {m.status === 'failed' && (
        <div className="mb-6 rounded-xl border border-destructive/40 bg-destructive/5 p-5">
          <p className="font-semibold text-destructive">Processing stopped</p>
          <p className="mt-1 text-sm text-muted-foreground">{m.error}</p>
          {m.duration_s ? <Button size="sm" className="mt-3" onClick={() => rerun.mutate()} loading={rerun.isPending}><RefreshCw /> Retry AI analysis</Button> : null}
        </div>
      )}

      {botActive && <div className="mb-6"><BotStatusCard meeting={m} /></div>}

      {(m.status === 'draft' || (m.status === 'failed' && !m.duration_s)) && !botActive && (
        <CapturePanel meeting={m} onStarted={() => qc.invalidateQueries({ queryKey: ['meeting'] })} />
      )}

      {(m.status === 'processing' || (m.status === 'recording' && !botActive)) && (
        <section className="rounded-xl border bg-card p-5 shadow-sm sm:p-7" aria-live="polite">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-primary"><span className="live-dot size-1.5 rounded-full bg-primary" />{m.status === 'recording' ? 'Live' : 'Processing'}</div>
          <p key={m.processing_stage ?? m.status} className="motion-rise text-[20px] font-semibold tracking-[-0.015em]">{m.status === 'recording' ? 'Recording in another tab or device' : `${stageLabel(m.processing_stage)}…`}</p>
          <p className="mt-1 text-sm text-muted-foreground">{m.status === 'recording' ? 'The live transcript follows along below. The report is generated as soon as recording stops.' : "You can leave this page. Processing carries on in the background and the report opens here when it's ready."}</p>
          {m.status === 'recording' && <RemoteLiveTranscript workspaceId={ws} meetingId={m.id} />}
          {m.status === 'processing' && <ol className="mt-6 grid gap-4 sm:grid-cols-4">
            {STAGES.map((st, idx) => {
              const cur = STAGES.indexOf(m.processing_stage === 'speakers' ? 'diarize' : m.processing_stage ?? '')
              const pct = idx < cur ? 100 : idx === cur ? Math.max(5, m.processing_progress * 100) : 0
              return (
                <li key={st}>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className={cn('h-full rounded-full bg-primary transition-[width] duration-500 ease-(--ease-out)', idx === cur && 'motion-sheen')} style={{ width: `${pct}%` }} />
                  </div>
                  <div className={cn('mt-2 flex items-center gap-1.5 text-sm', idx <= cur ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
                    {idx < cur && <Check className="motion-stamp size-3.5 text-primary" />}{stageLabel(st)}
                  </div>
                </li>
              )
            })}
          </ol>}
        </section>
      )}

      {ready && (
        <Tabs value={tab} onValueChange={(v) => go(v)}>
          <TabsList className="mb-6">
            <TabsTrigger value="review"><ClipboardCheck className="size-4" /> Review
              {queue.length > 0 && <span className="timecode rounded-full bg-mark px-1.5 text-xs text-mark-foreground dark:bg-mark/30">{queue.length}</span>}
            </TabsTrigger>
            <TabsTrigger value="report"><FileText className="size-4" /> Report</TabsTrigger>
            <TabsTrigger value="transcript"><ScrollText className="size-4" /> Transcript</TabsTrigger>
          </TabsList>
          <TabsContent value="review" className="focus-visible:outline-none">
            {items.error && <ErrorBox error={items.error} />}
            {items.isLoading && <Skeleton className="h-96" />}
            {items.data && <ReviewQueue meeting={m} queue={queue} reviewable={reviewable} onJump={jump} focusId={params.get('item')}
              onNameSpeakers={() => go('transcript')} onDone={() => go('report')} />}
          </TabsContent>
          <TabsContent value="report" className="focus-visible:outline-none">
            {items.error && <ErrorBox error={items.error} />}
            {items.isLoading && <Skeleton className="h-96" />}
            {items.data && <ReportView meeting={m} items={items.data} onJump={jump} left={queue.length} reviewable={reviewable}
              onReview={(itemId) => go('review', itemId || undefined)} />}
          </TabsContent>
          <TabsContent value="transcript" forceMount hidden={tab !== 'transcript'} className="focus-visible:outline-none">
            <TranscriptView ref={transcriptRef} meeting={m} highlight={highlight} onRerun={() => rerun.mutate()} rerunning={rerun.isPending} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}
