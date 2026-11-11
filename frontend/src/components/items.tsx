import { AlertTriangle, Check, CircleDot, Loader2, Quote, RotateCcw, Sparkles, X } from 'lucide-react'
import { Badge, Button } from '@/components/ui/core'
import { Tooltip } from '@/components/ui/overlay'
import type { EvidenceItem, Meeting, ReviewStatus } from '@/lib/types'
import { cn, fmtTs, reasonLabel } from '@/lib/utils'

const STAGE_LABEL: Record<string, string> = {
  queued: 'Queued', ingest: 'Preparing audio', transcribe: 'Transcribing', diarize: 'Identifying speakers',
  speakers: 'Matching speakers', extract: 'Analyzing with AI', done: 'Done', failed: 'Failed',
}

export function MeetingStatusBadge({ status, stage }: { status: Meeting['status']; stage?: string | null }) {
  if (status === 'processing')
    return <Badge variant="default"><Loader2 className="animate-spin" />{STAGE_LABEL[stage ?? 'queued'] ?? 'Processing'}</Badge>
  if (status === 'recording') return <Badge variant="destructive"><CircleDot className="animate-pulse" />Recording</Badge>
  if (status === 'ready') return <Badge variant="success">Ready</Badge>
  if (status === 'failed') return <Badge variant="destructive">Failed</Badge>
  return <Badge variant="secondary">Draft</Badge>
}

export const stageLabel = (s?: string | null) => STAGE_LABEL[s ?? 'queued'] ?? s ?? ''

export function ConfidenceBadge({ value }: { value: number | null }) {
  if (value == null) return null
  const pct = Math.round(value * 100)
  const variant = value >= 0.85 ? 'success' : value >= 0.6 ? 'secondary' : 'warning'
  return (
    <Tooltip content="How explicitly the transcript supports this item">
      <Badge variant={variant}>{pct}%</Badge>
    </Tooltip>
  )
}

export function ReviewFlags({ reasons, needsReview, status }: { reasons: string[]; needsReview: boolean; status: ReviewStatus }) {
  if (!needsReview || !reasons.length || status === 'approved' || status === 'rejected') return null
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {reasons.map((r) => (
        <Badge key={r} variant="warning"><AlertTriangle />{reasonLabel(r)}</Badge>
      ))}
    </div>
  )
}

export function ReviewStatusBadge({ status, ai = true }: { status: ReviewStatus; ai?: boolean }) {
  if (status === 'approved') return <Badge variant="success"><Check />Approved</Badge>
  if (status === 'edited') return <Badge variant="success"><Check />Edited</Badge>
  if (status === 'rejected') return <Badge variant="destructive"><X />Rejected</Badge>
  return ai ? <Badge variant="default"><Sparkles />AI · pending review</Badge> : null
}

export function EvidenceList({ evidence, onJump, compact }: { evidence: EvidenceItem[]; onJump?: (e: EvidenceItem) => void; compact?: boolean }) {
  if (!evidence.length) return null
  const shown = compact ? evidence.slice(0, 2) : evidence
  return (
    <div className="mt-2 space-y-1">
      {shown.map((e) => (
        <button
          key={e.segment_id}
          type="button"
          onClick={() => onJump?.(e)}
          className={cn('group flex w-full items-start gap-2 rounded-md px-2 py-1 text-left text-xs text-muted-foreground', onJump && 'hover:bg-accent cursor-pointer')}
        >
          <Quote className="mt-0.5 size-3 shrink-0" />
          <span className="min-w-0">
            <span className="font-mono text-[10px] text-primary">{fmtTs(e.start_ms)}</span>{' '}
            <span className="font-medium text-foreground/80">{e.speaker}:</span>{' '}
            <span className="italic">“{e.quote}”</span>
          </span>
        </button>
      ))}
      {compact && evidence.length > 2 && <p className="px-2 text-[11px] text-muted-foreground">+{evidence.length - 2} more references</p>}
    </div>
  )
}

export function ReviewButtons({ status, onSet, busy }: { status: ReviewStatus; onSet: (s: 'approved' | 'rejected' | 'pending') => void; busy?: boolean }) {
  if (status === 'approved' || status === 'edited' || status === 'rejected')
    return (
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => onSet('pending')}>
        <RotateCcw /> Undo
      </Button>
    )
  return (
    <div className="flex gap-1">
      <Button size="sm" variant="outline" disabled={busy} onClick={() => onSet('approved')}><Check /> Approve</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => onSet('rejected')} aria-label="Reject"><X /></Button>
    </div>
  )
}

const PRIORITY_VARIANT = { critical: 'destructive', high: 'warning', medium: 'secondary', low: 'outline' } as const

export function PriorityBadge({ priority, source }: { priority: string | null; source?: string | null }) {
  if (!priority) return null
  return (
    <Badge variant={PRIORITY_VARIANT[priority as keyof typeof PRIORITY_VARIANT] ?? 'secondary'} className="capitalize">
      {priority}{source === 'ai_suggested' && <Sparkles />}
    </Badge>
  )
}
