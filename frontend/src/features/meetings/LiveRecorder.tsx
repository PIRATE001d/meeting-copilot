import { CircleDot, Mic, MicOff, Pause, Play, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Badge, Button } from '@/components/ui/core'
import { cn, fmtTs } from '@/lib/utils'

// Captures mic audio at 16 kHz and posts Int16 PCM chunks (~250 ms) to the main thread.
const WORKLET = `
class PcmCapture extends AudioWorkletProcessor {
  constructor() { super(); this.buf = []; this.len = 0; this.muted = false;
    this.port.onmessage = (e) => { if (e.data && 'muted' in e.data) this.muted = e.data.muted } }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (ch) {
      const out = new Int16Array(ch.length)
      for (let i = 0; i < ch.length; i++) {
        const s = this.muted ? 0 : Math.max(-1, Math.min(1, ch[i]))
        out[i] = s < 0 ? s * 0x8000 : s * 0x7fff
      }
      this.buf.push(out); this.len += out.length
      if (this.len >= 4000) {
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

interface LiveSegment { start_ms: number; end_ms?: number; text: string }
type State = 'idle' | 'connecting' | 'listening' | 'paused' | 'finalizing' | 'done' | 'error'

export function LiveRecorder({ workspaceId, meetingId, onDone }: { workspaceId: string; meetingId: string; onDone: () => void }) {
  const [state, setState] = useState<State>('idle')
  const [segments, setSegments] = useState<LiveSegment[]>([])
  const [partial, setPartial] = useState<LiveSegment | null>(null)
  const [muted, setMuted] = useState(false)
  const [level, setLevel] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const wsRef = useRef<WebSocket | null>(null)
  const ctxRef = useRef<AudioContext | null>(null)
  const nodeRef = useRef<AudioWorkletNode | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const pausedRef = useRef(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  const cleanupAudio = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    nodeRef.current?.disconnect()
    ctxRef.current?.close().catch(() => undefined)
    streamRef.current = null
    nodeRef.current = null
    ctxRef.current = null
  }

  useEffect(() => () => { cleanupAudio(); wsRef.current?.close() }, [])
  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }) }, [segments, partial])
  useEffect(() => {
    if (state !== 'listening') return
    const t = setInterval(() => setElapsed((e) => e + 1), 1000)
    return () => clearInterval(t)
  }, [state])

  const start = async () => {
    setState('connecting')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })
      streamRef.current = stream
      const ctx = new AudioContext({ sampleRate: 16000 })
      ctxRef.current = ctx
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }))
      await ctx.audioWorklet.addModule(url)
      const node = new AudioWorkletNode(ctx, 'pcm-capture')
      nodeRef.current = node
      ctx.createMediaStreamSource(stream).connect(node)

      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      const ws = new WebSocket(`${proto}://${location.host}/api/v1/workspaces/${workspaceId}/meetings/${meetingId}/live`)
      ws.binaryType = 'arraybuffer'
      wsRef.current = ws
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data)
        if (msg.type === 'segment') { setSegments((s) => [...s, msg]); setPartial(null) }
        else if (msg.type === 'partial') setPartial(msg)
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
      toast.error(e instanceof DOMException && e.name === 'NotAllowedError' ? 'Microphone permission denied' : (e as Error).message)
    }
  }

  const send = (type: string) => wsRef.current?.readyState === WebSocket.OPEN && wsRef.current.send(JSON.stringify({ type }))
  const pause = () => { pausedRef.current = true; send('pause') }
  const resume = () => { pausedRef.current = false; send('resume') }
  const stop = () => { cleanupAudio(); send('stop'); setState('finalizing') }
  const toggleMute = () => { nodeRef.current?.port.postMessage({ muted: !muted }); setMuted(!muted) }

  const active = state === 'listening' || state === 'paused'
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {state === 'idle' || state === 'error' ? (
          <Button onClick={start}><Mic /> Start listening</Button>
        ) : state === 'connecting' ? (
          <Button loading>Connecting…</Button>
        ) : active ? (
          <>
            {state === 'listening'
              ? <Button variant="outline" onClick={pause}><Pause /> Pause</Button>
              : <Button variant="outline" onClick={resume}><Play /> Resume</Button>}
            <Button variant="outline" onClick={toggleMute} aria-pressed={muted}>{muted ? <MicOff /> : <Mic />}{muted ? 'Unmute' : 'Mute mic'}</Button>
            <Button variant="destructive" onClick={stop}><Square /> Stop & analyze</Button>
          </>
        ) : (
          <Button loading>{state === 'finalizing' ? 'Saving recording…' : 'Done'}</Button>
        )}
        {active && (
          <div className="flex items-center gap-2">
            <Badge variant={state === 'listening' ? 'destructive' : 'secondary'}>
              <CircleDot className={cn(state === 'listening' && 'animate-pulse')} />{state === 'listening' ? 'Listening' : 'Paused'}
            </Badge>
            <span className="font-mono text-sm tabular-nums text-muted-foreground">{fmtTs(elapsed * 1000)}</span>
            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className="h-full bg-success transition-[width] duration-150" style={{ width: `${Math.min(100, level * 180)}%` }} />
            </div>
          </div>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Recording is visible and under your control. The live transcript is a preview — when you stop, the full recording is
        re-transcribed with speaker detection and analyzed.
      </p>
      <div ref={scrollRef} className="h-72 overflow-y-auto rounded-lg border bg-muted/30 p-4 text-sm scrollbar-thin">
        {segments.length === 0 && !partial && (
          <p className="text-muted-foreground">{active ? 'Listening… the transcript appears after a few seconds of speech.' : 'Live transcript will appear here.'}</p>
        )}
        {segments.map((s, i) => (
          <p key={i} className="mb-1.5"><span className="mr-2 font-mono text-xs text-muted-foreground">{fmtTs(s.start_ms)}</span>{s.text}</p>
        ))}
        {partial && <p className="text-muted-foreground italic"><span className="mr-2 font-mono text-xs">{fmtTs(partial.start_ms)}</span>{partial.text}</p>}
      </div>
    </div>
  )
}
