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

// Speaker colours: muted ink tones that stay readable in both themes.
const COLORS = ['text-[#1f5d50] dark:text-[#6cc2a8]', 'text-[#7a4b8c] dark:text-[#c39ad4]', 'text-[#9a5a1c] dark:text-[#e0a86a]',
  'text-[#2f5f8f] dark:text-[#8db8e4]', 'text-[#a23d4f] dark:text-[#ec8f9d]', 'text-[#5d6b1f] dark:text-[#b9c76c]', 'text-[#4b5560] dark:text-[#b4bec8]']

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
  if (!tr.data?.segments.length) return <EmptyState title="No transcript yet" description="The transcript appears here once the recording has been processed." />

  const segments = tr.data.segments.filter((s) => !q || s.text.toLowerCase().includes(q.toLowerCase()))
  const onTime = () => {
    const t = (audio.current?.currentTime ?? 0) * 1000
    const i = tr.data!.segments.findIndex((s) => t >= s.start_ms && t < s.end_ms)
    setPlayingIdx(i >= 0 ? i : null)
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <Card className="flex min-h-0 flex-col overflow-hidden">
        <div className="flex items-center gap-2 border-b px-4 py-2">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <Input className="h-9 border-0 bg-transparent px-1 focus-visible:ring-0" aria-label="Search the transcript" placeholder="Search what was said" value={q} onChange={(e) => setQ(e.target.value)} />
          {q && <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{segments.length} {segments.length === 1 ? 'match' : 'matches'}</span>}
        </div>
        {tr.data.has_audio && (
          <div className="border-b bg-muted/40 px-4 py-3">
            <audio ref={audio} controls preload="metadata" className="h-9 w-full" onTimeUpdate={onTime}
              src={`/api/v1/workspaces/${ws}/meetings/${meeting.id}/audio`} />
          </div>
        )}
        <div ref={container} className="max-h-[68vh] overflow-y-auto px-2 py-3 scrollbar-thin sm:px-3">
          {segments.map((s: Segment, i) => {
            const prev = segments[i - 1]
            const sameSpeaker = prev && prev.speaker_id === s.speaker_id && !q
            return (
              <div key={s.id} data-seg={s.id}
                className={cn('group relative rounded-lg px-3 py-1 transition-colors',
                  playingIdx === s.idx && 'bg-accent/70 before:absolute before:inset-y-1 before:left-0 before:w-[3px] before:rounded-r-full before:bg-primary')}>
                {!sameSpeaker && (
                  <div className="mb-0.5 mt-3 flex items-center gap-2 pl-[3.75rem] text-sm">
                    <span className={cn('font-bold', colorOf(s.speaker_id))}>{speakerName(speakers[s.speaker_id ?? ''])}</span>
                  </div>
                )}
                <div className="flex gap-3">
                  <button type="button" className="timecode w-12 shrink-0 self-start rounded pt-[5px] text-left text-xs text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                    onClick={() => { if (audio.current) { audio.current.currentTime = s.start_ms / 1000; audio.current.play().catch(() => undefined) } }}
                    title={`${s.idx + 1 > 0 ? `S${String(s.idx + 1).padStart(4, '0')}` : ''}`}>
                    {fmtTs(s.start_ms)}
                  </button>
                  {editing === s.id ? (
                    <div className="flex-1 space-y-2">
                      <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} className="speech min-h-16 text-base" autoFocus aria-label="Corrected text" />
                      <div className="flex gap-1">
                        <Button size="sm" onClick={() => updateSegment.mutate({ id: s.id, text: draft })} loading={updateSegment.isPending}><Check /> Save</Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditing(null)}><X /></Button>
                      </div>
                    </div>
                  ) : (
                    <p className="speech flex-1 text-[16.5px] leading-[1.6]">
                      <span className={cn(active === s.id && 'mark')}>{s.text}</span>
                      {s.edited && <span className="ml-1.5 font-sans text-xs text-muted-foreground">edited</span>}
                      <button type="button" onClick={() => { setEditing(s.id); setDraft(s.text) }}
                        className="ml-1.5 inline-flex rounded align-middle text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 cursor-pointer" aria-label="Correct this line">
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

      <Card className="h-fit p-5 lg:sticky lg:top-4">
        <h3 className="text-[15px] font-semibold">Who is speaking</h3>
        <p className="mb-4 mt-1 text-sm text-muted-foreground">Match each voice to a participant. Re-run the AI analysis afterwards so the report uses the right names.</p>
        <div className="space-y-5">
          {tr.data.speakers.map((sp) => {
            const suggestion = sp.suggested_participant_id && !sp.confirmed ? participants[sp.suggested_participant_id] : null
            return (
              <div key={sp.id} className="space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span className={cn('font-bold', colorOf(sp.id))}>{sp.label === 'UNKNOWN' ? 'Unknown Speaker' : sp.label.replace('SPEAKER_', 'Speaker ')}</span>
                  {sp.confirmed ? <Badge variant="success"><Check />Confirmed</Badge> : <Badge variant="outline">Not confirmed</Badge>}
                </div>
                <NativeSelect value={sp.participant_id ?? ''} className="h-9 text-sm" aria-label="Participant for this voice"
                  onChange={(e) => updateSpeaker.mutate({ id: sp.id, participant_id: e.target.value || null })}>
                  <option value="">Not identified</option>
                  {meeting.participants.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}
                </NativeSelect>
                {suggestion && (
                  <Tooltip content={sp.suggestion_reason ?? 'Identified from the conversation'}>
                    <button type="button" onClick={() => updateSpeaker.mutate({ id: sp.id, accept_suggestion: true })}
                      className="flex w-full items-center gap-1.5 rounded-md bg-primary/8 px-2.5 py-1.5 text-left text-sm text-primary hover:bg-primary/15 cursor-pointer">
                      <Sparkles className="size-3.5" /> Sounds like <b>{suggestion.display_name}</b>. Use this name
                    </button>
                  </Tooltip>
                )}
              </div>
            )
          })}
          {meeting.participants.length === 0 && <p className="text-sm text-muted-foreground">Add participants to the meeting to map speakers.</p>}
        </div>
      </Card>
    </div>
  )
})
