import { useMutation } from '@tanstack/react-query'
import { Check, Pencil, Search, Sparkles, X } from 'lucide-react'
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Badge, Button, Card, EmptyState, Input, NativeSelect, Skeleton, Textarea } from '@/components/ui/core'
import { Tooltip } from '@/components/ui/overlay'
import { api } from '@/lib/api'
import { onError, useInvalidate, useTranscript, useWs } from '@/lib/queries'
import type { Meeting, Segment, Speaker } from '@/lib/types'
import { cn, fmtTs } from '@/lib/utils'
import { useQueryClient } from '@tanstack/react-query'

const COLORS = ['text-indigo-600 dark:text-indigo-400', 'text-emerald-600 dark:text-emerald-400', 'text-amber-600 dark:text-amber-400',
  'text-rose-600 dark:text-rose-400', 'text-sky-600 dark:text-sky-400', 'text-violet-600 dark:text-violet-400', 'text-teal-600 dark:text-teal-400']

export interface TranscriptHandle { jumpTo: (segmentId: string, startMs: number) => void }

export const TranscriptView = forwardRef<TranscriptHandle, { meeting: Meeting; highlight?: string | null }>(function TranscriptView({ meeting, highlight }, ref) {
  const ws = useWs()
  const tr = useTranscript(meeting.id)
  const qc = useQueryClient()
  const invalidate = useInvalidate()
  const [q, setQ] = useState('')
  const [active, setActive] = useState<string | null>(highlight ?? null)
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const audio = useRef<HTMLAudioElement>(null)
  const container = useRef<HTMLDivElement>(null)
  const [playingIdx, setPlayingIdx] = useState<number | null>(null)

  const participants = useMemo(() => Object.fromEntries(meeting.participants.map((p) => [p.id, p])), [meeting.participants])
  const speakers = useMemo(() => Object.fromEntries((tr.data?.speakers ?? []).map((s) => [s.id, s])), [tr.data])
  const speakerName = (s?: Speaker) => {
    if (!s) return 'Unknown Speaker'
    if (s.participant_id && participants[s.participant_id]) return participants[s.participant_id]!.display_name
    return s.label === 'UNKNOWN' ? 'Unknown Speaker' : s.label.replace('SPEAKER_', 'Speaker ')
  }
  const colorOf = (id: string | null) => COLORS[(tr.data?.speakers.findIndex((s) => s.id === id) ?? 0) % COLORS.length]

  const scrollTo = (segmentId: string) => {
    setActive(segmentId)
    requestAnimationFrame(() => container.current?.querySelector(`[data-seg="${segmentId}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }))
  }
  useImperativeHandle(ref, () => ({
    jumpTo: (segmentId, startMs) => {
      scrollTo(segmentId)
      if (audio.current) { audio.current.currentTime = startMs / 1000; audio.current.play().catch(() => undefined) }
    },
  }))
  useEffect(() => { if (highlight && tr.data) scrollTo(highlight) }, [highlight, tr.data])

  const updateSpeaker = useMutation({
    mutationFn: ({ id, ...body }: { id: string; participant_id?: string | null; accept_suggestion?: boolean }) =>
      api(`/workspaces/${ws}/meetings/${meeting.id}/speakers/${id}`, { method: 'PATCH', json: body }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['transcript'] }); invalidate() },
    onError,
  })
  const updateSegment = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) =>
      api(`/workspaces/${ws}/meetings/${meeting.id}/segments/${id}`, { method: 'PATCH', json: { text } }),
    onSuccess: () => { setEditing(null); qc.invalidateQueries({ queryKey: ['transcript'] }) },
    onError,
  })

  if (tr.isLoading) return <Skeleton className="h-96" />
  if (!tr.data?.segments.length) return <EmptyState title="No transcript yet" />

  const segments = tr.data.segments.filter((s) => !q || s.text.toLowerCase().includes(q.toLowerCase()))
  const onTime = () => {
    const t = (audio.current?.currentTime ?? 0) * 1000
    const i = tr.data!.segments.findIndex((s) => t >= s.start_ms && t < s.end_ms)
    setPlayingIdx(i >= 0 ? i : null)
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
      <Card className="flex min-h-0 flex-col">
        <div className="flex items-center gap-2 border-b p-3">
          <Search className="size-4 text-muted-foreground" />
          <Input className="h-8 border-0 shadow-none focus-visible:ring-0" placeholder="Search transcript…" value={q} onChange={(e) => setQ(e.target.value)} />
          {q && <span className="shrink-0 text-xs text-muted-foreground">{segments.length} matches</span>}
        </div>
        {tr.data.has_audio && (
          <div className="border-b p-3">
            <audio ref={audio} controls preload="metadata" className="h-9 w-full" onTimeUpdate={onTime}
              src={`/api/v1/workspaces/${ws}/meetings/${meeting.id}/audio`} />
          </div>
        )}
        <div ref={container} className="max-h-[65vh] space-y-0.5 overflow-y-auto p-3 scrollbar-thin">
          {segments.map((s: Segment, i) => {
            const prev = segments[i - 1]
            const sameSpeaker = prev && prev.speaker_id === s.speaker_id && !q
            return (
              <div key={s.id} data-seg={s.id}
                className={cn('group rounded-md px-3 py-1.5 transition-colors',
                  active === s.id && 'bg-primary/10 ring-1 ring-primary/30', playingIdx === s.idx && 'bg-accent')}>
                {!sameSpeaker && (
                  <div className="mb-0.5 mt-1.5 flex items-center gap-2 text-xs">
                    <span className={cn('font-semibold', colorOf(s.speaker_id))}>{speakerName(speakers[s.speaker_id ?? ''])}</span>
                  </div>
                )}
                <div className="flex gap-3">
                  <button type="button" className="w-12 shrink-0 pt-0.5 text-left font-mono text-[11px] text-muted-foreground hover:text-primary cursor-pointer"
                    onClick={() => { if (audio.current) { audio.current.currentTime = s.start_ms / 1000; audio.current.play().catch(() => undefined) } }}
                    title={`${s.idx + 1 > 0 ? `S${String(s.idx + 1).padStart(4, '0')}` : ''}`}>
                    {fmtTs(s.start_ms)}
                  </button>
                  {editing === s.id ? (
                    <div className="flex-1 space-y-2">
                      <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} className="min-h-16 text-sm" autoFocus />
                      <div className="flex gap-1">
                        <Button size="sm" onClick={() => updateSegment.mutate({ id: s.id, text: draft })} loading={updateSegment.isPending}><Check /> Save</Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditing(null)}><X /></Button>
                      </div>
                    </div>
                  ) : (
                    <p className="flex-1 text-sm leading-relaxed">
                      {s.text}
                      {s.edited && <span className="ml-1.5 text-[10px] text-muted-foreground">(edited)</span>}
                      <button type="button" onClick={() => { setEditing(s.id); setDraft(s.text) }}
                        className="ml-1.5 inline-flex align-middle text-muted-foreground opacity-0 group-hover:opacity-100 cursor-pointer" aria-label="Edit segment">
                        <Pencil className="size-3" />
                      </button>
                    </p>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </Card>

      <Card className="h-fit p-4">
        <h3 className="text-sm font-semibold">Speakers</h3>
        <p className="mb-3 mt-0.5 text-xs text-muted-foreground">Map each detected voice to a participant. Re-run the AI analysis afterwards to use the new names.</p>
        <div className="space-y-3">
          {tr.data.speakers.map((sp) => {
            const suggestion = sp.suggested_participant_id && !sp.confirmed ? participants[sp.suggested_participant_id] : null
            return (
              <div key={sp.id} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className={cn('font-semibold', colorOf(sp.id))}>{sp.label === 'UNKNOWN' ? 'Unknown Speaker' : sp.label.replace('SPEAKER_', 'Speaker ')}</span>
                  {sp.confirmed ? <Badge variant="success"><Check />Confirmed</Badge> : <Badge variant="secondary">Unconfirmed</Badge>}
                </div>
                <NativeSelect value={sp.participant_id ?? ''} className="h-8 text-xs"
                  onChange={(e) => updateSpeaker.mutate({ id: sp.id, participant_id: e.target.value || null })}>
                  <option value="">Not identified</option>
                  {meeting.participants.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}
                </NativeSelect>
                {suggestion && (
                  <Tooltip content={sp.suggestion_reason ?? 'Identified from the conversation'}>
                    <button type="button" onClick={() => updateSpeaker.mutate({ id: sp.id, accept_suggestion: true })}
                      className="flex w-full items-center gap-1.5 rounded-md bg-primary/5 px-2 py-1 text-left text-xs text-primary hover:bg-primary/10 cursor-pointer">
                      <Sparkles className="size-3" /> AI suggests <b>{suggestion.display_name}</b> — accept
                    </button>
                  </Tooltip>
                )}
              </div>
            )
          })}
          {meeting.participants.length === 0 && <p className="text-xs text-muted-foreground">Add participants to the meeting to map speakers.</p>}
        </div>
      </Card>
    </div>
  )
})
