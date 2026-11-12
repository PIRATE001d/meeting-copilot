import { CircleDot, Mic, MicOff, MonitorSpeaker, Pause, Play, Square, Users } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Badge, Button } from '@/components/ui/core'
import { cn, fmtTs } from '@/lib/utils'
import { groupTurns, hasMultipleSpeakers, type LiveSegment, speakerLabel } from './liveTurns'

// Captures mic audio at 16 kHz and posts Int16 PCM chunks (~100 ms = 1,600 samples) to the main thread.
const WORKLET = `
class PcmCapture extends AudioWorkletProcessor {
  constructor() { super(); this.buf = []; this.len = 0 }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (ch) {
      const out = new Int16Array(ch.length)
      for (let i = 0; i < ch.length; i++) {
        const s = Math.max(-1, Math.min(1, ch[i]))
        out[i] = s < 0 ? s * 0x8000 : s * 0x7fff
      }
      this.buf.push(out); this.len += out.length
      if (this.len >= 1600) {
        const all = new Int16Array(this.len); let o = 0
        for (const b of this.buf) { all.set(b, o); o += b.length }
        let peak = 0; for (let i = 0; i < all.length; i += 8) peak = Math.max(peak, Math.abs(all[i]))
        this.port.postMessage({ pcm: all.buffer, peak: peak / 32768 }, [all.buffer])
        this.buf = []; this.len = 0
      }
    }
    return true
  }
}
registerProcessor('pcm-capture', PcmCapture)
`

type State = 'idle' | 'connecting' | 'listening' | 'paused' | 'finalizing' | 'done' | 'error'
export type CaptureMode = 'call' | 'room'

const canCaptureTab = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia

class CaptureError extends Error {}

/** Ask the user to pick the meeting tab (Google Meet, Teams or Zoom web) and share its audio. */
async function captureTabAudio(): Promise<MediaStream> {
  const display = await navigator.mediaDevices.getDisplayMedia({
    video: true, // Chrome requires video to offer tab audio; the video track is dropped right away
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false } as MediaTrackConstraints,
    // Chrome-specific hints: offer tabs first, hide this app's own tab
    preferCurrentTab: false, selfBrowserSurface: 'exclude', surfaceSwitching: 'include', systemAudio: 'include',
  } as DisplayMediaStreamOptions)
  display.getVideoTracks().forEach((t) => t.stop())
  if (display.getAudioTracks().length === 0) {
    display.getTracks().forEach((t) => t.stop())
    throw new CaptureError('No tab audio was shared. Pick the Meet tab and turn on “Also share tab audio”.')
  }
  return display
}

export function LiveRecorder({ workspaceId, meetingId, onDone, mode = 'call' }: { workspaceId: string; meetingId: string; onDone: () => void; mode?: CaptureMode }) {
  const [state, setState] = useState<State>('idle')
  const [segments, setSegments] = useState<LiveSegment[]>([])
  const [partial, setPartial] = useState<LiveSegment | null>(null)
  const [muted, setMuted] = useState(false)
  const [level, setLevel] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const wsRef = useRef<WebSocket | null>(null)
  const ctxRef = useRef<AudioContext | null>(null)
  const nodeRef = useRef<AudioWorkletNode | null>(null)
  const streamsRef = useRef<MediaStream[]>([])
  const micGainRef = useRef<GainNode | null>(null)
  const [hasMic, setHasMic] = useState(true)
  const pausedRef = useRef(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const nearBottomRef = useRef(true)
  const breakNextRef = useRef(false) // an utterance_end arrived: the next segment opens a new paragraph
  const turns = useMemo(() => groupTurns(segments), [segments])
  const showSpeakers = useMemo(() => hasMultipleSpeakers(segments), [segments])

  const cleanupAudio = () => {
    streamsRef.current.forEach((st) => st.getTracks().forEach((t) => t.stop()))
    nodeRef.current?.disconnect()
    ctxRef.current?.close().catch(() => undefined)
    streamsRef.current = []
    micGainRef.current = null
    nodeRef.current = null
    ctxRef.current = null
  }

  useEffect(() => () => { cleanupAudio(); wsRef.current?.close() }, [])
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
  useEffect(() => {
    if (state !== 'listening') return
    const t = setInterval(() => setElapsed((e) => e + 1), 1000)
    return () => clearInterval(t)
  }, [state])

  const start = async () => {
    setState('connecting')
    try {
      // In call mode the other participants come from the meeting tab; the mic adds your own voice.
      const tab = mode === 'call' ? await captureTabAudio() : null
      if (tab) streamsRef.current.push(tab)
      let mic: MediaStream | null = null
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })
        streamsRef.current.push(mic)
      } catch (err) {
        if (!tab) throw err // room mode needs the mic
        toast.warning('Microphone unavailable: recording the call audio only (your own voice won’t be captured).')
      }
      setHasMic(!!mic)

      const ctx = new AudioContext({ sampleRate: 16000 })
      ctxRef.current = ctx
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }))
      await ctx.audioWorklet.addModule(url)
      const node = new AudioWorkletNode(ctx, 'pcm-capture')
      nodeRef.current = node
      if (tab) ctx.createMediaStreamSource(tab).connect(node) // inputs are summed (mixed) by the node
      if (mic) {
        const gain = ctx.createGain()
        micGainRef.current = gain
        ctx.createMediaStreamSource(mic).connect(gain).connect(node)
      }
      // Stopping the share from Chrome's “Stop sharing” bar ends the recording cleanly.
      tab?.getAudioTracks()[0]?.addEventListener('ended', () => stopRef.current())

      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      const ws = new WebSocket(`${proto}://${location.host}/api/v1/workspaces/${workspaceId}/meetings/${meetingId}/live`)
      ws.binaryType = 'arraybuffer'
      wsRef.current = ws
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data)
        if (msg.type === 'segment') {
          const seg: LiveSegment = { start_ms: msg.start_ms, end_ms: msg.end_ms, text: msg.text, speaker: msg.speaker ?? undefined, confidence: msg.confidence ?? undefined, breakBefore: breakNextRef.current }
          breakNextRef.current = false
          setSegments((s) => [...s, seg])
          setPartial(null)
        } else if (msg.type === 'partial') setPartial({ start_ms: msg.start_ms, text: msg.text, speaker: msg.speaker ?? undefined })
        else if (msg.type === 'utterance_end') { breakNextRef.current = true; setPartial(null) }
        else if (msg.type === 'status') {
          if (msg.state === 'error') toast.error(msg.message ?? 'Live transcription error')
          else setState(msg.state)
        } else if (msg.type === 'done') { setState('done'); onDone() }
      }
      ws.onclose = (e) => {
        cleanupAudio()
        if (e.code === 4401) { setState('error'); toast.error('Not allowed to record this meeting') }
        else if (e.code === 4409) { setState('error'); toast.error('This meeting is already being processed') }
        else setState((s) => (s === 'done' ? s : s === 'finalizing' ? 'done' : 'error'))
      }
      node.port.onmessage = (e) => {
        setLevel(e.data.peak)
        if (!pausedRef.current && ws.readyState === WebSocket.OPEN) ws.send(e.data.pcm)
      }
    } catch (e) {
      cleanupAudio()
      setState('error')
      const denied = e instanceof DOMException && e.name === 'NotAllowedError'
      toast.error(denied ? (mode === 'call' ? 'Screen/tab sharing or microphone was not allowed' : 'Microphone permission denied') : (e as Error).message)
    }
  }

  const send = (type: string) => wsRef.current?.readyState === WebSocket.OPEN && wsRef.current.send(JSON.stringify({ type }))
  const pause = () => { pausedRef.current = true; send('pause') }
  const resume = () => { pausedRef.current = false; send('resume') }
  const stop = () => { cleanupAudio(); send('stop'); setState('finalizing') }
  const stopRef = useRef(stop)
  stopRef.current = stop
  const toggleMute = () => {
    if (micGainRef.current) micGainRef.current.gain.value = muted ? 1 : 0
    setMuted(!muted)
  }

  const active = state === 'listening' || state === 'paused'
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {state === 'idle' || state === 'error' ? (
          <Button onClick={start} disabled={mode === 'call' && !canCaptureTab}>
            {mode === 'call' ? <><MonitorSpeaker /> Choose meeting tab & start</> : <><Users /> Start recording the room</>}
          </Button>
        ) : state === 'connecting' ? (
          <Button loading>Connecting…</Button>
        ) : active ? (
          <>
            {state === 'listening'
              ? <Button variant="outline" onClick={pause}><Pause /> Pause</Button>
              : <Button variant="outline" onClick={resume}><Play /> Resume</Button>}
            {hasMic && <Button variant="outline" onClick={toggleMute} aria-pressed={muted}>{muted ? <MicOff /> : <Mic />}{muted ? 'Unmute my mic' : 'Mute my mic'}</Button>}
            <Button variant="destructive" onClick={stop}><Square /> Stop & analyze</Button>
          </>
        ) : (
          <Button loading>{state === 'finalizing' ? 'Saving recording…' : 'Done'}</Button>
        )}
        {active && (
          <div className="flex items-center gap-2">
            <Badge variant={state === 'listening' ? 'default' : 'secondary'} className={cn(state === 'listening' && 'bg-live/12 text-live')}>
              <CircleDot className={cn(state === 'listening' && 'live-dot')} />{state === 'listening' ? 'Listening' : 'Paused'}
            </Badge>
            <span className="timecode text-sm text-foreground">{fmtTs(elapsed * 1000)}</span>
            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className="h-full bg-primary transition-[width] duration-150" style={{ width: `${Math.min(100, level * 180)}%` }} />
            </div>
          </div>
        )}
      </div>
      {mode === 'call' && state === 'idle' && (
        <ol className="list-decimal space-y-0.5 pl-5 text-sm text-muted-foreground">
          <li>Join your Google Meet (or Teams / Zoom web) call in another Chrome tab.</li>
          <li>Click the button above, choose the <b>Chrome tab</b> with the call, and turn on <b>“Also share tab audio”</b>.</li>
          <li>Keep that tab open. Stop here when the meeting ends, or click “Stop sharing” in Chrome.</li>
        </ol>
      )}
      {mode === 'call' && !canCaptureTab && (
        <p className="text-sm text-destructive">This browser can’t share tab audio. Use Chrome or Edge on desktop.</p>
      )}
      <p className="max-w-2xl text-sm text-muted-foreground">
        Recording is visible and under your control. Let participants know the meeting is being recorded. The live transcript is a preview — when you stop, the full recording is
        re-transcribed with speaker detection and analyzed.
      </p>
      <div ref={scrollRef} onScroll={onScroll} className="h-72 overflow-y-auto rounded-xl border bg-background p-4 scrollbar-thin" aria-live="polite">
        {segments.length === 0 && !partial && (
          <p className="text-sm text-muted-foreground">{active ? 'Listening. Words appear a few seconds after someone speaks.' : 'The live transcript appears here once you start.'}</p>
        )}
        {turns.map((t, i) => t.speaker === undefined ? (
          <p key={i} className="speech mb-2 text-base leading-relaxed"><span className="timecode mr-3 font-sans text-xs text-primary">{fmtTs(t.start_ms)}</span>{t.paragraphs[0].text}</p>
        ) : (
          <div key={i} className="mb-3">
            {showSpeakers && <div className="mb-0.5 text-xs font-medium text-muted-foreground">{speakerLabel(t.speaker)}</div>}
            {t.paragraphs.map((p, j) => (
              <p key={j} className="speech mb-1.5 text-base leading-relaxed"><span className="timecode mr-3 font-sans text-xs text-primary">{fmtTs(p.start_ms)}</span>{p.text}</p>
            ))}
          </div>
        ))}
        {partial && (
          <div>
            {showSpeakers && partial.speaker !== undefined && partial.speaker !== turns.at(-1)?.speaker && (
              <div className="mb-0.5 text-xs font-medium text-muted-foreground">{speakerLabel(partial.speaker)}</div>
            )}
            <p className="speech text-base italic text-muted-foreground"><span className="timecode mr-3 font-sans text-xs not-italic">{fmtTs(partial.start_ms)}</span>{partial.text}</p>
          </div>
        )}
      </div>
    </div>
  )
}
