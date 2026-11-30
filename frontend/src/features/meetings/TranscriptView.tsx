import { useMutation } from '@tanstack/react-query'
import { Check, Pencil, Play, RefreshCw, Search, Sparkles, Users, X } from 'lucide-react'
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Avatar, Button, Card, EmptyState, Input, NativeSelect, Skeleton, StatusPill, Textarea } from '@/components/ui/core'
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

export const TranscriptView = forwardRef<TranscriptHandle, { meeting: Meeting; highlight?: string | null; onRerun?: () => void; rerunning?: boolean }>(function TranscriptView({ meeting, highlight, onRerun, rerunning }, ref) {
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
  const turns = segments.reduce<Segment[][]>((acc, seg) => {
    const cur = acc[acc.length - 1]
    if (!q && cur && cur[0]!.speaker_id === seg.speaker_id) cur.push(seg)
    else acc.push([seg])
    return acc
  }, [])
  const talk = tr.data.segments.reduce<Record<string, number>>((acc, seg) => {
    const k = seg.speaker_id ?? ''
    acc[k] = (acc[k] ?? 0) + Math.max(0, seg.end_ms - seg.start_ms)
    return acc
  }, {})
  const talkTotal = Object.values(talk).reduce((a, b) => a + b, 0) || 1
  const seek = (ms: number) => { if (audio.current) { audio.current.currentTime = ms / 1000; audio.current.play().catch(() => undefined) } }
  const onTime = () => {
    const t = (audio.current?.currentTime ?? 0) * 1000
    const i = tr.data!.segments.findIndex((s) => t >= s.start_ms && t < s.end_ms)
    setPlayingIdx(i >= 0 ? i : null)
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Card className="flex min-h-0 flex-col overflow-hidden shadow-sm">
        <div className="flex items-center gap-2 border-b px-4 py-2.5">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <Input className="h-9 border-0 bg-transparent px-1 focus-visible:ring-0" aria-label="Search the transcript" placeholder="Search what was said" value={q} onChange={(e) => setQ(e.target.value)} />
          {q && <span className="shrink-0 rounded-[3px] bg-mark px-1.5 py-px text-xs font-semibold tabular-nums text-mark-foreground dark:bg-mark/25">{segments.length} {segments.length === 1 ? 'match' : 'matches'}</span>}
        </div>
        {tr.data.has_audio && (
          <div className="border-b bg-card px-4 py-3">
            <audio ref={audio} controls preload="metadata" className="h-9 w-full" onTimeUpdate={onTime}
              src={`/api/v1/workspaces/${ws}/meetings/${meeting.id}/audio`} />
          </div>
        )}
        <div ref={container} className="max-h-[70vh] space-y-3 overflow-y-auto bg-secondary p-3 scrollbar-thin sm:p-4">
          {turns.map((turn) => {
            const first = turn[0]!
            const last = turn[turn.length - 1]!
            const name = speakerName(speakers[first.speaker_id ?? ''])
            const live = turn.some((s) => s.idx === playingIdx)
            return (
              <article key={first.id} className={cn('rounded-lg border bg-card p-4 transition-colors', live ? 'border-primary ring-1 ring-primary' : 'border-border')}>
                <header className="mb-2 flex items-center gap-2.5">
                  <Avatar name={name} className="size-7" />
                  <span className={cn('text-sm font-bold', colorOf(first.speaker_id))}>{name}</span>
                  {live && <span className="eyebrow rounded-[3px] bg-primary px-1.5 py-px text-primary-foreground">Speaking</span>}
                  <button type="button" onClick={() => seek(first.start_ms)}
                    className="timecode ml-auto inline-flex items-center gap-1 rounded-[3px] border border-border bg-secondary px-1.5 py-0.5 text-xs text-muted-foreground hover:border-primary/40 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer">
                    <Play className="size-3" />{fmtTs(first.start_ms)} – {fmtTs(last.end_ms)}
                  </button>
                </header>
                <div className="space-y-0.5 border-l-2 border-border pl-3">
                  {turn.map((s) => (
                    <div key={s.id} data-seg={s.id} className={cn('group relative -ml-3 flex gap-2 rounded-r-md py-0.5 pl-3 transition-colors', playingIdx === s.idx && 'bg-accent')}>
                      <button type="button" className="timecode w-10 shrink-0 self-start pt-[5px] text-left text-[11px] text-outline opacity-70 hover:text-primary hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                        onClick={() => seek(s.start_ms)}>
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
                        <p dir="auto" className="speech flex-1 text-start text-[16.5px] leading-[1.6]">
                          <span className={cn(active === s.id && 'mark')}>{s.text}</span>
                          {s.edited && <span className="ml-1.5 font-sans text-xs text-muted-foreground">edited</span>}
                          <button type="button" onClick={() => { setEditing(s.id); setDraft(s.text) }}
                            className="ml-1.5 inline-flex rounded align-middle text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 cursor-pointer" aria-label="Correct this line">
                            <Pencil className="size-3" />
                          </button>
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </article>
            )
          })}
          {segments.length > 0 && <p className="eyebrow py-2 text-center text-muted-foreground">End of transcript · {tr.data.segments.length} lines</p>}
        </div>
      </Card>

      <Card className="h-fit p-5 shadow-sm lg:sticky lg:top-[4.5rem]">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold"><Users className="size-4 text-muted-foreground" />Who is speaking</h3>
        <p className="mt-1 text-sm text-muted-foreground">Match each voice to a participant, then re-run the AI analysis so the report and its owners use the right names.</p>
        {onRerun && <Button size="sm" variant="outline" className="mb-5 mt-3" onClick={onRerun} loading={rerunning}><RefreshCw /> Re-run AI analysis</Button>}
        <div className="space-y-5">
          {tr.data.speakers.map((sp) => {
            const suggestion = sp.suggested_participant_id && !sp.confirmed ? participants[sp.suggested_participant_id] : null
            return (
              <div key={sp.id} className="space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span className={cn('font-bold', colorOf(sp.id))}>{sp.label === 'UNKNOWN' ? 'Unknown Speaker' : sp.label.replace('SPEAKER_', 'Speaker ')}</span>
                  {sp.confirmed ? <StatusPill tone="success">Confirmed</StatusPill> : <StatusPill>Not confirmed</StatusPill>}
                </div>
                <div className="flex items-center gap-2 text-xs tabular-nums text-muted-foreground">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${((talk[sp.id] ?? 0) / talkTotal) * 100}%` }} /></div>
                  <span className="w-20 text-right">{fmtTs(talk[sp.id] ?? 0)} · {Math.round(((talk[sp.id] ?? 0) / talkTotal) * 100)}%</span>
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
