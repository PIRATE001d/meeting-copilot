import { AlertTriangle, Check, RotateCcw, Sparkles, X } from 'lucide-react'
import { Badge, Button, Mark, StatusPill } from '@/components/ui/core'
import { Tooltip } from '@/components/ui/overlay'
import type { EvidenceItem, Meeting, ReviewStatus } from '@/lib/types'
import { cn, fmtTs, reasonLabel } from '@/lib/utils'

const STAGE_LABEL: Record<string, string> = {
  queued: 'Queued', ingest: 'Preparing audio', transcribe: 'Transcribing', diarize: 'Identifying speakers',
  speakers: 'Matching speakers', extract: 'Analyzing with AI', done: 'Done', failed: 'Failed',
}

export function MeetingStatusBadge({ status, stage }: { status: Meeting['status']; stage?: string | null }) {
  if (status === 'processing')
    return <StatusPill tone="primary" pulse>{STAGE_LABEL[stage ?? 'queued'] ?? 'Processing'}</StatusPill>
  if (status === 'recording') return <StatusPill tone="live" pulse>Live</StatusPill>
  if (status === 'ready') return <StatusPill tone="success">Ready</StatusPill>
  if (status === 'failed') return <StatusPill tone="danger">Failed</StatusPill>
  return <StatusPill>Draft</StatusPill>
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
    <div className="flex items-start gap-2.5 border-b border-mark/70 bg-mark/35 px-4 py-2.5 text-sm text-mark-foreground dark:border-mark/30 dark:bg-mark/10 sm:px-5">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">
        <span className="font-semibold">AI flag: check this one closely</span>
        <ul className="mt-0.5 space-y-0.5 text-[13px] opacity-90">{reasons.map((r) => <li key={r}>{reasonLabel(r)}</li>)}</ul>
      </div>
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
      {shown.map((e, i) => (
        <button
          key={e.segment_id}
          type="button"
          onClick={() => onJump?.(e)}
          disabled={!onJump}
          className={cn('group flex w-full flex-col gap-1 rounded-md border-l-2 border-mark bg-secondary px-3 py-2 text-left disabled:cursor-default', onJump && 'cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
        >
          <span className="flex items-center gap-2">
            <span className="timecode rounded-[3px] border border-border bg-card px-1.5 py-px text-xs text-primary group-hover:border-primary/40">{fmtTs(e.start_ms)}</span>
            <span className="eyebrow text-muted-foreground">{e.speaker}</span>
          </span>
          <span dir="auto" className="speech text-[15px] italic leading-relaxed text-foreground">“<Mark delay={i * 160}>{e.quote}</Mark>”</span>
        </button>
      ))}
      {compact && evidence.length > 2 && <p className="pl-3 text-xs text-muted-foreground">{evidence.length - 2} more {evidence.length - 2 === 1 ? 'quote' : 'quotes'} in the transcript</p>}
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
      <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={busy} onClick={() => onSet('rejected')}><X /> Reject</Button>
      <Button size="sm" disabled={busy} onClick={() => onSet('approved')}><Check /> Approve</Button>
    </div>
  )
}

const PRIORITY_VARIANT = { critical: 'destructive', high: 'warning', medium: 'secondary', low: 'outline' } as const

export function PriorityBadge({ priority, source }: { priority: string | null; source?: string | null }) {
  if (!priority) return null
  return (
    <Badge variant={PRIORITY_VARIANT[priority as keyof typeof PRIORITY_VARIANT] ?? 'secondary'} className="eyebrow py-[3px]">
      {priority}{source === 'ai_suggested' && <Sparkles />}
    </Badge>
  )
}
