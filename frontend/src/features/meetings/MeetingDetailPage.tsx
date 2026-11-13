import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CalendarDays, Check, CheckCheck, Clock, Download, FileText, MoreHorizontal, RefreshCw, ScrollText, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { MeetingStatusBadge, stageLabel } from '@/components/items'
import { Avatar, Button, ErrorBox, Skeleton } from '@/components/ui/core'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlay'
import { api } from '@/lib/api'
import { onError, useBulkReview, useInvalidate, useItems, useMeeting, useWs } from '@/lib/queries'
import type { EvidenceItem, MeetingItems } from '@/lib/types'
import { useCrumb } from '@/lib/store'
import { cn, fmtDate, fmtDuration } from '@/lib/utils'
import { CapturePanel } from './CapturePanel'
import { BotStatusCard } from './NotetakerBot'
import { LiveTranscriptPanel, useLiveWatch } from './LiveTranscriptPanel'
import { BOT_ACTIVE } from '@/lib/types'
import { ReportView } from './ReportView'
import { TranscriptView, type TranscriptHandle } from './TranscriptView'

const STAGES = ['ingest', 'transcribe', 'diarize', 'extract']

/** Live transcript of a recording running in another tab or device. */
function RemoteLiveTranscript({ workspaceId, meetingId }: { workspaceId: string; meetingId: string }) {
  const live = useLiveWatch(workspaceId, meetingId, true)
  return <LiveTranscriptPanel className="mt-5" segments={live.segments} partial={live.partial}
    emptyText={live.state === 'live' ? 'Listening. Words appear a second or two after someone speaks.' : 'Connecting to the live transcript…'} />
}

function pendingItems(items: MeetingItems) {
  const all = [...items.key_points, ...items.decisions, ...items.ideas, ...items.features, ...items.issues, ...items.questions]
  return all.filter((i) => i.review_status === 'pending')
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
  const bulk = useBulkReview()
  const transcriptRef = useRef<TranscriptHandle>(null)
  const [highlight, setHighlight] = useState<string | null>(null)
  const tab = params.get('tab') === 'transcript' ? 'transcript' : 'report'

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
  const pending = items.data ? pendingItems(items.data) : []
  const confident = pending.filter((i) => !i.needs_review)
  const flagged = pending.length - confident.length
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
            <MeetingStatusBadge status={m.status} stage={m.processing_stage} />
          </div>
          <dl className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-border bg-secondary px-3.5 py-2 text-sm text-muted-foreground">
            <div className="flex items-center gap-1.5"><dt className="sr-only">Date</dt><CalendarDays className="size-4" /><dd>{fmtDate(when, true)}</dd></div>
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
              <DropdownMenuItem className="text-destructive" onSelect={() => confirm('Delete this meeting, its recording and every item extracted from it? This cannot be undone.') && del.mutate()}>
                <Trash2 className="!text-destructive" /> Delete meeting
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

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
          <div className="eyebrow mb-2 flex items-center gap-2 text-primary"><span className="live-dot size-1.5 rounded-full bg-primary" />{m.status === 'recording' ? 'Live' : 'Processing'}</div>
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
        <Tabs value={tab} onValueChange={(v) => setParams(v === 'report' ? {} : { tab: v }, { replace: true })}>
          <TabsList className="mb-6">
            <TabsTrigger value="report"><FileText className="size-4" /> Report</TabsTrigger>
            <TabsTrigger value="transcript"><ScrollText className="size-4" /> Transcript</TabsTrigger>
          </TabsList>
          {pending.length > 0 && tab === 'report' && (
            <div className="sticky top-3 z-20 mb-8 flex lg:top-[4.25rem] flex-wrap items-center justify-between gap-3 rounded-xl border bg-card/95 px-4 py-3 shadow-[0_8px_24px_-16px_rgb(8_20_16/0.4)] backdrop-blur sm:px-5">
              <p className="text-sm">
                <span className="mark font-semibold"><span key={pending.length} className="motion-tick">{pending.length}</span> {pending.length === 1 ? 'item' : 'items'} to review</span>
                {flagged > 0 && <span className="ml-2 text-muted-foreground">{flagged} flagged for a closer look</span>}
              </p>
              {confident.length > 0 && (
                <Button size="sm" loading={bulk.isPending}
                  onClick={() => {
                    const picked = confident.map((i) => ({ type: i.type, id: i.id }))
                    bulk.mutate({ items: picked, review_status: 'approved' }, {
                      onSuccess: () => toast.success(`Approved ${picked.length} ${picked.length === 1 ? 'item' : 'items'}`, {
                        action: { label: 'Undo', onClick: () => bulk.mutate({ items: picked, review_status: 'pending' }) },
                      }),
                    })
                  }}>
                  <CheckCheck /> Approve {confident.length} unflagged
                </Button>
              )}
            </div>
          )}
          <TabsContent value="report" className="focus-visible:outline-none">
            {items.error && <ErrorBox error={items.error} />}
            {items.isLoading && <Skeleton className="h-96" />}
            {items.data && <ReportView meeting={m} items={items.data} onJump={jump} />}
          </TabsContent>
          <TabsContent value="transcript" forceMount hidden={tab !== 'transcript'} className="focus-visible:outline-none">
            <TranscriptView ref={transcriptRef} meeting={m} highlight={highlight} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}
