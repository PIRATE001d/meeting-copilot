import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CheckCheck, Download, FileText, MoreHorizontal, RefreshCw, ScrollText, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { MeetingStatusBadge, stageLabel } from '@/components/items'
import { Button, Card, ErrorBox, Skeleton } from '@/components/ui/core'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlay'
import { api } from '@/lib/api'
import { onError, useBulkReview, useInvalidate, useItems, useMeeting, useWs } from '@/lib/queries'
import type { EvidenceItem, MeetingItems } from '@/lib/types'
import { fmtDate, fmtDuration } from '@/lib/utils'
import { CapturePanel } from './CapturePanel'
import { BotStatusCard } from './NotetakerBot'
import { BOT_ACTIVE } from '@/lib/types'
import { ReportView } from './ReportView'
import { TranscriptView, type TranscriptHandle } from './TranscriptView'

const STAGES = ['ingest', 'transcribe', 'diarize', 'extract']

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

  return (
    <div className="mx-auto max-w-[1400px] px-8 py-7">
      <Link to="/meetings" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Meetings</Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight">{m.title}</h1>
            <MeetingStatusBadge status={m.status} stage={m.processing_stage} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {fmtDate(m.scheduled_at ?? m.started_at ?? m.created_at, true)} · {fmtDuration(m.duration_s)} · {m.participants.map((p) => p.display_name).join(', ') || 'No participants listed'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {ready && <Button variant="outline" onClick={exportMd}><Download /> Export</Button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="More actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem disabled={!ready && m.status !== 'failed'} onSelect={() => rerun.mutate()}><RefreshCw /> Re-run AI analysis</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive" onSelect={() => confirm('Delete this meeting, its recording and all extracted items?') && del.mutate()}>
                <Trash2 className="!text-destructive" /> Delete meeting
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {m.status === 'failed' && (
        <Card className="mb-6 border-destructive/40 p-4">
          <p className="font-medium text-destructive">Processing failed</p>
          <p className="mt-1 text-sm text-muted-foreground">{m.error}</p>
          {m.duration_s ? <Button size="sm" className="mt-3" onClick={() => rerun.mutate()} loading={rerun.isPending}><RefreshCw /> Retry AI analysis</Button> : null}
        </Card>
      )}

      {m.bot_status && BOT_ACTIVE.includes(m.bot_status) && <div className="mb-6"><BotStatusCard meeting={m} /></div>}

      {(m.status === 'draft' || (m.status === 'failed' && !m.duration_s)) && !(m.bot_status && BOT_ACTIVE.includes(m.bot_status)) && (
        <CapturePanel meeting={m} onStarted={() => qc.invalidateQueries({ queryKey: ['meeting'] })} />
      )}

      {(m.status === 'processing' || (m.status === 'recording' && !(m.bot_status && BOT_ACTIVE.includes(m.bot_status)))) && (
        <Card className="p-6">
          <p className="font-medium">{m.status === 'recording' ? 'Recording in progress in another tab or device' : `${stageLabel(m.processing_stage)}…`}</p>
          <p className="mt-1 text-sm text-muted-foreground">You can leave this page; processing continues in the background.</p>
          <div className="mt-5 grid grid-cols-4 gap-2">
            {STAGES.map((s) => {
              const cur = STAGES.indexOf(m.processing_stage === 'speakers' ? 'diarize' : m.processing_stage ?? '')
              const idx = STAGES.indexOf(s)
              const pct = idx < cur ? 100 : idx === cur ? Math.max(5, m.processing_progress * 100) : 0
              return (
                <div key={s}>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-[width] duration-500" style={{ width: `${pct}%` }} /></div>
                  <div className="mt-1.5 text-xs text-muted-foreground">{stageLabel(s)}</div>
                </div>
              )
            })}
          </div>
        </Card>
      )}

      {ready && (
        <Tabs value={tab} onValueChange={(v) => setParams(v === 'report' ? {} : { tab: v }, { replace: true })}>
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b">
            <TabsList className="border-b-0">
              <TabsTrigger value="report"><FileText className="size-4" /> Report</TabsTrigger>
              <TabsTrigger value="transcript"><ScrollText className="size-4" /> Transcript</TabsTrigger>
            </TabsList>
            {pending.length > 0 && tab === 'report' && (
              <div className="mb-2 flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">{pending.length} item{pending.length === 1 ? '' : 's'} pending review{pending.length - confident.length > 0 && ` · ${pending.length - confident.length} flagged`}</span>
                {confident.length > 0 && (
                  <Button size="sm" variant="outline" loading={bulk.isPending}
                    onClick={() => bulk.mutate({ items: confident.map((i) => ({ type: i.type, id: i.id })), review_status: 'approved' })}>
                    <CheckCheck /> Approve {confident.length} unflagged
                  </Button>
                )}
              </div>
            )}
          </div>
          <TabsContent value="report">
            {items.error && <ErrorBox error={items.error} />}
            {items.isLoading && <Skeleton className="h-96" />}
            {items.data && <ReportView meeting={m} items={items.data} onJump={jump} />}
          </TabsContent>
          <TabsContent value="transcript" forceMount hidden={tab !== 'transcript'}>
            <TranscriptView ref={transcriptRef} meeting={m} highlight={highlight} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}
