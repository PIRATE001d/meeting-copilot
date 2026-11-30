import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Bot, Check, CircleDot, DoorOpen, Link2, Loader2, LogOut, Rocket, Send, UserCheck, VideoOff } from 'lucide-react'
import { useState } from 'react'
import { ConfirmDialog } from '@/components/ui/confirm'
import { Button, Card, Field, Input, StatusPill } from '@/components/ui/core'
import { api } from '@/lib/api'
import { onError, useWorkspaces, useWs } from '@/lib/queries'
import { BOT_ACTIVE, type BotStatus, type Meeting } from '@/lib/types'
import { cn } from '@/lib/utils'
import { LiveTranscriptPanel, useLiveWatch } from './LiveTranscriptPanel'

export const DEFAULT_BOT_NAME = 'Saidso Notetaker'
export const MEET_RE = /^(https?:\/\/)?meet\.google\.com\/([\w-]+\/)*[a-z]{3}-[a-z]{4}-[a-z]{3}(\?\S*)?$/i

const STEPS: { key: BotStatus[]; label: string }[] = [
  { key: ['queued', 'launching'], label: 'Starting' },
  { key: ['joining'], label: 'Joining' },
  { key: ['waiting_admission'], label: 'Waiting to be admitted' },
  { key: ['in_call'], label: 'Taking notes' },
  { key: ['leaving', 'done'], label: 'Done' },
]

export function useSendBot(meetingId: string) {
  const ws = useWs()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { meet_url: string; bot_name?: string }) =>
      api(`/workspaces/${ws}/meetings/${meetingId}/bot`, { method: 'POST', json: body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['meeting'] }),
    onError,
  })
}

/** Form shown on a draft meeting: paste the Meet link and send the bot. */
export function SendBotForm({ meeting }: { meeting: Meeting }) {
  const [url, setUrl] = useState(meeting.meet_url ?? '')
  const ws = useWs()
  const wsBotName = useWorkspaces().data?.find((w) => w.id === ws)?.bot_name
  const [name, setName] = useState(meeting.bot_name ?? wsBotName ?? DEFAULT_BOT_NAME)
  const send = useSendBot(meeting.id)
  const valid = MEET_RE.test(url.trim())
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); send.mutate({ meet_url: url.trim(), bot_name: name.trim() || undefined }) }}>
      <div className="grid gap-4 sm:grid-cols-[1fr_300px]">
        <Field label="Google Meet link">
          <div className="relative">
            <Link2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input autoFocus className="h-11 pl-9 text-[15px]" placeholder="https://meet.google.com/abc-defg-hij" value={url} onChange={(e) => setUrl(e.target.value)} />
            {valid && <span className="absolute right-2 top-1/2 -translate-y-1/2"><StatusPill tone="success">Valid link</StatusPill></span>}
          </div>
        </Field>
        <Field label="Bot name in the call" hint="Everyone in the call sees this name.">
          <div className="relative">
            <Bot className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="h-11 pl-9 text-[15px]" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </div>
        </Field>
      </div>
      {meeting.bot_status === 'failed' && meeting.bot_error && (
        <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">The last attempt stopped: {meeting.bot_error}</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-secondary p-3 sm:p-4">
        <div className="flex items-center gap-3">
          <span className={cn('flex size-10 items-center justify-center rounded-lg', valid ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}><Rocket className="size-5" /></span>
          <div>
            <p className="font-semibold">{valid ? 'Ready to send the notetaker' : 'Paste a Google Meet link to continue'}</p>
            <p className={cn('text-sm', url && !valid ? 'text-destructive' : 'text-muted-foreground')}>
              {url && !valid ? "That doesn't look like a Google Meet link." : valid ? url.trim().replace(/^https?:\/\//, '') : 'Like meet.google.com/abc-defg-hij'}
            </p>
          </div>
        </div>
        <Button type="submit" size="lg" disabled={!valid} loading={send.isPending}><Send /> Send notetaker now <ArrowRight /></Button>
      </div>
      <div className="pt-2">
        <div className="eyebrow mb-3 text-muted-foreground">How the notetaker behaves in the call</div>
        <ul className="grid gap-3 text-sm sm:grid-cols-3">
          <li className="rounded-lg border border-border bg-secondary p-4">
            <p className="mb-1.5 flex items-center gap-2 font-semibold"><VideoOff className="size-4 text-primary" />Muted and silent</p>
            <p className="leading-relaxed text-muted-foreground">Joins as <b className="font-semibold text-foreground">“{name || DEFAULT_BOT_NAME}”</b> with camera and mic off, and says in the chat that it's taking notes.</p>
          </li>
          <li className="rounded-lg border border-border bg-secondary p-4">
            <p className="mb-1.5 flex items-center gap-2 font-semibold"><UserCheck className="size-4 text-primary" />One-click admit</p>
            <p className="leading-relaxed text-muted-foreground">Someone in the call may need to click <b className="font-semibold text-foreground">Admit</b> when it knocks.</p>
          </li>
          <li className="rounded-lg border border-border bg-secondary p-4">
            <p className="mb-1.5 flex items-center gap-2 font-semibold"><LogOut className="size-4 text-primary" />Leaves on its own</p>
            <p className="leading-relaxed text-muted-foreground">It leaves when everyone else does (or when you remove it), then the report is generated.</p>
          </li>
        </ul>
      </div>
    </form>
  )
}

/** Live status while the bot is working (or why it stopped). */
export function BotStatusCard({ meeting }: { meeting: Meeting }) {
  const ws = useWs()
  const [asking, setAsking] = useState(false)
  const qc = useQueryClient()
  const remove = useMutation({
    mutationFn: () => api(`/workspaces/${ws}/meetings/${meeting.id}/bot`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['meeting'] }),
    onError,
  })
  const status = meeting.bot_status!
  const active = BOT_ACTIVE.includes(status)
  const current = STEPS.findIndex((s) => s.key.includes(status))
  const name = meeting.bot_name ?? DEFAULT_BOT_NAME
  const inCall = status === 'in_call' || status === 'leaving'
  const live = useLiveWatch(ws, meeting.id, inCall)

  return (
    <Card className={cn('p-5 sm:p-6', status === 'waiting_admission' && 'border-warning/60', status === 'in_call' && 'border-live/40')}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className={cn('flex size-11 shrink-0 items-center justify-center rounded-full', status === 'in_call' ? 'bg-live/12 text-live' : 'bg-primary/12 text-primary')}>
            {status === 'in_call' ? <CircleDot className="live-dot size-5" /> : active ? <Loader2 className="size-5 animate-spin" /> : <Bot className="size-5" />}
          </div>
          <div>
            <p className="text-lg font-semibold">
              {status === 'in_call' ? `${name} is taking notes` : status === 'waiting_admission' ? `${name} is waiting in the lobby` : status === 'leaving' ? 'Leaving the call…' : status === 'failed' ? 'The notetaker stopped' : `${name} is on its way`}
            </p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {status === 'waiting_admission' ? 'Ask the host to click “Admit” in Google Meet.' : status === 'in_call' ? 'The transcript appears below as people speak. The report is generated as soon as the call ends.' : status === 'leaving' ? 'Saving the live transcript and starting the report.' : meeting.meet_url}
            </p>
            {status === 'failed' && meeting.bot_error && <p className="mt-1 text-sm text-destructive">{meeting.bot_error}</p>}
          </div>
        </div>
        {active && status !== 'leaving' && (
          <Button variant="outline" onClick={() => setAsking(true)} loading={remove.isPending}>
            <DoorOpen /> Remove bot
          </Button>
        )}
      </div>
      <ConfirmDialog open={asking} onOpenChange={setAsking} title={`Remove ${name} from the call?`}
        description="It leaves Google Meet now. Everything recorded so far is kept and the report is generated from it."
        confirmLabel="Remove from call" tone="default" loading={remove.isPending}
        onConfirm={() => remove.mutate(undefined, { onSettled: () => setAsking(false) })} />
      {inCall && (
        <div className="mt-6 border-t pt-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="eyebrow flex items-center gap-2 text-muted-foreground">
              <span className={cn('size-1.5 rounded-full', live.state === 'live' ? 'live-dot bg-live' : 'bg-outline')} />Live transcript
            </div>
            <ol className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground" aria-label="Notetaker progress">
              {STEPS.map((s, i) => (
                <li key={s.label} className={cn('flex items-center gap-1', i === current && 'font-semibold text-foreground')}>
                  {i < current ? <Check className="size-3.5 text-success" /> : <span className={cn('size-1.5 rounded-full', i === current ? 'bg-mark' : 'bg-outline')} />}
                  {s.label}
                </li>
              ))}
            </ol>
          </div>
          <LiveTranscriptPanel segments={live.segments} partial={live.partial} className="h-96"
            emptyText={live.state === 'live' ? 'Listening. Words appear a second or two after someone speaks.' : 'Connecting to the call audio…'} />
        </div>
      )}
      {active && !inCall && (
        <ol className="mt-6 border-t pt-5">
          <li className="eyebrow mb-4 text-muted-foreground">Notetaker progress</li>
          {STEPS.map((s, i) => (
            <li key={s.label} className="relative flex gap-3 pb-5 last:pb-0">
              {i < STEPS.length - 1 && <span className={cn('absolute left-[15px] top-8 h-[calc(100%-1.75rem)] w-px', i < current ? 'bg-primary/50' : 'bg-border')} />}
              <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full border',
                i < current ? 'border-transparent bg-success/14 text-success' : i === current ? 'border-transparent bg-mark text-mark-foreground dark:bg-mark/25' : 'border-border bg-secondary text-outline')}>
                {i < current ? <Check className="size-4" /> : i === current ? <CircleDot className="live-dot size-4" /> : <span className="size-1.5 rounded-full bg-current" />}
              </span>
              <div className="pt-1">
                <p className={cn('flex items-center gap-2 text-sm', i <= current ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
                  {s.label}{i === current && <StatusPill tone="review">Now</StatusPill>}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  )
}

export function BotBadge({ status }: { status: BotStatus | null }) {
  if (!status || !BOT_ACTIVE.includes(status)) return null
  if (status === 'in_call') return <StatusPill tone="live" pulse>In the call</StatusPill>
  if (status === 'waiting_admission') return <StatusPill tone="review" pulse>In the lobby</StatusPill>
  return <StatusPill tone="primary" pulse>Joining</StatusPill>
}

