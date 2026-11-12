import { AlertTriangle, Check, CircleDot, Loader2, RotateCcw, Sparkles, X } from 'lucide-react'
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
  if (status === 'recording') return <Badge className="bg-live/12 text-live"><CircleDot className="live-dot" />Recording</Badge>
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
  return ai ? <Badge variant="outline"><Sparkles className="text-primary" />To review</Badge> : null
}

/** Quotes from the transcript, set as speech with a marker stroke. Clicking one plays that moment. */
export function EvidenceList({ evidence, onJump, compact }: { evidence: EvidenceItem[]; onJump?: (e: EvidenceItem) => void; compact?: boolean }) {
  if (!evidence.length) return null
  const shown = compact ? evidence.slice(0, 2) : evidence
  return (
    <div className="mt-3 space-y-1.5">
      {shown.map((e) => (
        <button
          key={e.segment_id}
          type="button"
          onClick={() => onJump?.(e)}
          disabled={!onJump}
          className={cn('group flex w-full items-baseline gap-3 rounded-md py-0.5 text-left disabled:cursor-default', onJump && 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
        >
          <span className="timecode w-11 shrink-0 text-xs text-primary group-hover:underline">{fmtTs(e.start_ms)}</span>
          <span className="min-w-0 text-sm leading-relaxed">
            <span className="mr-1.5 text-xs font-semibold text-muted-foreground">{e.speaker}</span>
            <span className="speech mark text-[15px] italic text-foreground">{e.quote}</span>
          </span>
        </button>
      ))}
      {compact && evidence.length > 2 && <p className="pl-14 text-xs text-muted-foreground">{evidence.length - 2} more {evidence.length - 2 === 1 ? 'quote' : 'quotes'} in the transcript</p>}
    </div>
  )
}

export function ReviewButtons({ status, onSet, busy }: { status: ReviewStatus; onSet: (s: 'approved' | 'rejected' | 'pending') => void; busy?: boolean }) {
  if (status === 'approved' || status === 'edited' || status === 'rejected')
    return (
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => onSet('pending')}>
        <RotateCcw /> Undo review
      </Button>
    )
  return (
    <div className="flex gap-1">
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => onSet('rejected')}><X /> Reject</Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => onSet('approved')}><Check /> Approve</Button>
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
