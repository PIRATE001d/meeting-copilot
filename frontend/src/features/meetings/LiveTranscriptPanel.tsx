import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cn, fmtTs } from '@/lib/utils'
import { groupTurns, hasMultipleSpeakers, type LiveSegment, turnLabel } from './liveTurns'

type LiveMsg = { type: string; [k: string]: unknown }

/** Live transcript state fed by `/live` (or `/live/watch`) messages. */
export function useLiveTranscript() {
  const [segments, setSegments] = useState<LiveSegment[]>([])
  const [partial, setPartial] = useState<LiveSegment | null>(null)
  const breakNextRef = useRef(false) // an utterance_end arrived: the next segment opens a new paragraph

  /** Applies one server message. Returns true when it was a transcript message. */
  const apply = useCallback((msg: LiveMsg): boolean => {
    if (msg.type === 'segment') {
      const seg = toSegment(msg)
      seg.breakBefore = breakNextRef.current
      breakNextRef.current = false
      setSegments((s) => [...s, seg])
      setPartial(null)
    } else if (msg.type === 'partial') setPartial(toSegment(msg))
    else if (msg.type === 'utterance_end') { breakNextRef.current = true; setPartial(null) }
    else if (msg.type === 'snapshot') {
      breakNextRef.current = false
      setSegments(((msg.segments as LiveMsg[]) ?? []).map(toSegment))
      setPartial(msg.partial ? toSegment(msg.partial as LiveMsg) : null)
    } else return false
    return true
  }, [])

  return { segments, partial, apply }
}

function toSegment(m: LiveMsg): LiveSegment {
  return {
    start_ms: m.start_ms as number,
    end_ms: (m.end_ms as number | undefined) ?? undefined,
    text: m.text as string,
    speaker: (m.speaker as number | undefined) ?? undefined,
    speaker_name: (m.speaker_name as string | undefined) ?? undefined,
    confidence: (m.confidence as number | undefined) ?? undefined,
  }
}

export type WatchState = 'connecting' | 'live' | 'idle' | 'done'

/**
 * Follows a live session started somewhere else (the notetaker bot, or a recorder in another tab)
 * through the read-only `/live/watch` socket. Reconnects while `enabled`.
 */
export function useLiveWatch(workspaceId: string, meetingId: string, enabled: boolean) {
  const t = useLiveTranscript()
  const [state, setState] = useState<WatchState>('connecting')
  const { apply } = t

  useEffect(() => {
    if (!enabled) return
    let ws: WebSocket | null = null
    let retry: ReturnType<typeof setTimeout> | undefined
    let attempt = 0
    let stopped = false
    let finished = false
    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      ws = new WebSocket(`${proto}://${location.host}/api/v1/workspaces/${workspaceId}/meetings/${meetingId}/live/watch`)
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data) as LiveMsg
        if (msg.type === 'snapshot') { attempt = 0; setState(msg.state === 'done' ? 'done' : 'live') }
        if (apply(msg)) return
        if (msg.type === 'done' || (msg.type === 'status' && msg.state === 'done')) { finished = true; setState('done') }
        else if (msg.type === 'status' && msg.state === 'idle') setState('idle')
      }
      ws.onclose = (e) => {
        if (stopped || finished || e.code === 4401) return
        // idle = the bot hasn't connected its audio yet (still joining): check again shortly
        retry = setTimeout(connect, Math.min(10_000, 1500 * 2 ** attempt++))
      }
    }
    connect()
    return () => { stopped = true; clearTimeout(retry); ws?.close() }
  }, [workspaceId, meetingId, enabled, apply])

  return { ...t, state }
}

/** Scrolling transcript box shared by the tab recorder and the notetaker bot card. */
export function LiveTranscriptPanel({ segments, partial, emptyText, className }: {
  segments: LiveSegment[]; partial: LiveSegment | null; emptyText: string; className?: string
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const nearBottomRef = useRef(true)
  const turns = useMemo(() => groupTurns(segments), [segments])
  const showSpeakers = useMemo(() => hasMultipleSpeakers(segments), [segments])

  // Follow new text only while the user is at the bottom; an instant jump avoids smooth-scroll
  // animations piling up when partials arrive every few hundred ms.
  useEffect(() => {
    const el = scrollRef.current
    if (el && nearBottomRef.current) el.scrollTop = el.scrollHeight
  }, [segments, partial])
  const onScroll = () => {
    const el = scrollRef.current
    if (el) nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
  }
  const last = turns.at(-1)
  const partialLabel = partial && turnLabel({ speaker: partial.speaker, name: partial.speaker_name })
  const lastLabel = last && turnLabel(last)

  return (
    <div ref={scrollRef} onScroll={onScroll} className={cn('h-72 overflow-y-auto rounded-xl border bg-background p-4 scrollbar-thin', className)} aria-live="polite">
      {segments.length === 0 && !partial && <p className="text-sm text-muted-foreground">{emptyText}</p>}
      {turns.map((t, i) => t.speaker === undefined && t.name === undefined ? (
        <p key={i} className="motion-settle speech mb-2 text-base leading-relaxed"><span className="timecode mr-3 font-sans text-xs text-primary">{fmtTs(t.start_ms)}</span>{t.paragraphs[0].text}</p>
      ) : (
        <div key={i} className="mb-3">
          {showSpeakers && <div className="mb-0.5 text-xs font-medium text-muted-foreground">{turnLabel(t)}</div>}
          {t.paragraphs.map((p, j) => (
            <p key={j} className="motion-settle speech mb-1.5 text-base leading-relaxed"><span className="timecode mr-3 font-sans text-xs text-primary">{fmtTs(p.start_ms)}</span>{p.text}</p>
          ))}
        </div>
      ))}
      {partial && (
        <div className="motion-rise">
          {showSpeakers && partialLabel && partialLabel !== lastLabel && (
            <div className="mb-0.5 text-xs font-medium text-muted-foreground">{partialLabel}</div>
          )}
          <p className="speech text-base italic text-muted-foreground"><span className="timecode mr-3 font-sans text-xs not-italic">{fmtTs(partial.start_ms)}</span>{partial.text}<span className="caret text-primary" aria-hidden /></p>
        </div>
      )}
    </div>
  )
}
