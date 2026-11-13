import { Bot, FileAudio, FileText, MonitorSpeaker, UploadCloud, Users } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button, Card, Textarea } from '@/components/ui/core'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlay'
import { api, uploadWithProgress } from '@/lib/api'
import { useWs } from '@/lib/queries'
import { cn } from '@/lib/utils'
import type { Meeting } from '@/lib/types'
import { LiveRecorder } from './LiveRecorder'
import { SendBotForm } from './NotetakerBot'

const EXAMPLE = `[00:00:05] Ahmed: We need to implement authentication.
[00:00:12] Mohamed: I think Google login would be better.
[00:00:20] Ahmed: Agreed. Let's include Google authentication in the next release.
[00:00:28] Youssef: I can handle the backend.`

const CHANNELS = [
  { value: 'bot', icon: Bot, label: 'Send notetaker', sub: 'Google Meet' },
  { value: 'call', icon: MonitorSpeaker, label: 'Record a tab', sub: 'Browser' },
  { value: 'room', icon: Users, label: 'In the room', sub: 'Microphone' },
  { value: 'upload', icon: UploadCloud, label: 'Upload', sub: 'Audio / video' },
  { value: 'text', icon: FileText, label: 'Paste text', sub: 'Transcript' },
] as const

export function CapturePanel({ meeting, onStarted }: { meeting: Meeting; onStarted: () => void }) {
  const meetingId = meeting.id
  const ws = useWs()
  const [progress, setProgress] = useState<number | null>(null)
  const [drag, setDrag] = useState(false)
  const [text, setText] = useState('')
  const [importing, setImporting] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const upload = async (file: File) => {
    setProgress(0)
    try {
      await uploadWithProgress(`/workspaces/${ws}/meetings/${meetingId}/recordings`, file, setProgress)
      toast.success('Upload complete — transcription started')
      onStarted()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setProgress(null)
    }
  }

  const importText = async () => {
    setImporting(true)
    try {
      await api(`/workspaces/${ws}/meetings/${meetingId}/transcript-import`, { method: 'POST', json: { text } })
      onStarted()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setImporting(false)
    }
  }

  const readFile = async (f: File) => setText(await f.text())

  return (
    <Card className="p-5 shadow-sm sm:p-7">
      <div className="eyebrow mb-2 text-primary">Capture</div>
      <h2 className="text-[22px] font-bold tracking-[-0.02em]">How do you want to capture this meeting?</h2>
      <p className="mb-6 mt-1.5 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">Send the notetaker into a Google Meet call, record the call or the room from this browser, or use a recording or transcript you already have.</p>
      <Tabs defaultValue="bot">
        <TabsList indicator={false} className="mb-7 grid grid-cols-2 gap-1 rounded-lg border border-border bg-secondary p-1 sm:grid-cols-5">
          {CHANNELS.map(({ value, icon: Icon, label, sub }) => (
            <TabsTrigger key={value} value={value}
              className="mb-0 h-auto flex-col gap-1 rounded-md border-b-0 px-2 py-3 text-center data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm">
              <Icon className="size-5" />
              <span className="text-sm font-semibold">{label}</span>
              <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{sub}</span>
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="upload">
          <div
            onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) upload(f) }}
            className={cn('flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-outline/40 bg-secondary px-6 py-14 text-center transition-colors', drag && 'border-primary bg-primary/5')}
          >
            <FileAudio className="mb-3 size-8 text-primary" />
            {progress === null ? (
              <>
                <p className="font-semibold">Drop an audio or video file here</p>
                <p className="mt-1 text-sm text-muted-foreground">MP3, WAV, M4A, MP4, WebM, OGG… up to 1 GB</p>
                <Button className="mt-4" variant="outline" onClick={() => input.current?.click()}>Choose file</Button>
                <input ref={input} type="file" accept="audio/*,video/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = '' }} />
              </>
            ) : (
              <div className="w-full max-w-xs">
                <p className="mb-2 text-sm font-medium">Uploading… {Math.round(progress * 100)}%</p>
                <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-[width]" style={{ width: `${progress * 100}%` }} /></div>
              </div>
            )}
          </div>
        </TabsContent>
        <TabsContent value="bot">
          <SendBotForm meeting={meeting} />
        </TabsContent>
        <TabsContent value="call">
          <LiveRecorder mode="call" workspaceId={ws} meetingId={meetingId} onDone={onStarted} />
        </TabsContent>
        <TabsContent value="room">
          <LiveRecorder mode="room" workspaceId={ws} meetingId={meetingId} onDone={onStarted} />
        </TabsContent>
        <TabsContent value="text" className="space-y-3">
          <Textarea className="min-h-56 text-sm leading-relaxed" aria-label="Transcript text" placeholder={EXAMPLE} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-sm text-muted-foreground">One line per utterance: <code>[hh:mm:ss] Name: text</code> or <code>Name: text</code>. WebVTT/SRT exports from Meet, Teams and Zoom work too.</p>
            <div className="flex shrink-0 gap-2">
              <Button variant="outline" asChild><label className="cursor-pointer">Load file<input type="file" accept=".txt,.vtt,.srt,text/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f) }} /></label></Button>
              <Button onClick={importText} loading={importing} disabled={!text.trim()}>Analyze transcript</Button>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </Card>
  )
}
