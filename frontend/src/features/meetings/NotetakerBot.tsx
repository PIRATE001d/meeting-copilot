import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Bot, Check, CircleDot, DoorOpen, Loader2, LogOut, Send, UserCheck } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, Field, Input } from '@/components/ui/core'
import { api } from '@/lib/api'
import { onError, useWs } from '@/lib/queries'
import { BOT_ACTIVE, type BotStatus, type Meeting } from '@/lib/types'
import { cn } from '@/lib/utils'

export const DEFAULT_BOT_NAME = 'Meeting Copilot Notetaker'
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
  const [name, setName] = useState(meeting.bot_name ?? DEFAULT_BOT_NAME)
  const send = useSendBot(meeting.id)
  const valid = MEET_RE.test(url.trim())
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); send.mutate({ meet_url: url.trim(), bot_name: name.trim() || undefined }) }}>
      <div className="grid gap-4 sm:grid-cols-[1fr_260px]">
        <Field label="Google Meet link">
          <Input autoFocus placeholder="https://meet.google.com/abc-defg-hij" value={url} onChange={(e) => setUrl(e.target.value)} />
        </Field>
        <Field label="Bot name in the call">
          <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </Field>
      </div>
      {meeting.bot_status === 'failed' && meeting.bot_error && (
        <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">The last attempt stopped: {meeting.bot_error}</p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={!valid} loading={send.isPending}><Send /> Send notetaker</Button>
        {url && !valid && <span className="text-xs text-destructive">That doesn't look like a Google Meet link.</span>}
      </div>
      <ul className="space-y-2 border-t pt-4 text-sm text-muted-foreground">
        <li className="flex gap-2.5"><Bot className="mt-0.5 size-4 shrink-0 text-primary" /><span> The bot joins as <b className="font-medium text-foreground">“{name || DEFAULT_BOT_NAME}”</b> with camera and mic off, and says in the chat that it's taking notes.</span></li>
        <li className="flex gap-2.5"><UserCheck className="mt-0.5 size-4 shrink-0 text-primary" /><span> Someone in the call may need to click <b className="font-medium text-foreground">Admit</b> when it knocks.</span></li>
        <li className="flex gap-2.5"><LogOut className="mt-0.5 size-4 shrink-0 text-primary" /><span> It leaves when everyone else does (or when you remove it), then the report is generated.</span></li>
      </ul>
    </form>
  )
}

/** Live status while the bot is working (or why it stopped). */
export function BotStatusCard({ meeting }: { meeting: Meeting }) {
  const ws = useWs()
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

  return (
    <Card className={cn('p-5 sm:p-6', status === 'waiting_admission' && 'border-warning/60', status === 'in_call' && 'border-live/40')}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className={cn('flex size-11 shrink-0 items-center justify-center rounded-full', status === 'in_call' ? 'bg-live/12 text-live' : 'bg-primary/12 text-primary')}>
            {status === 'in_call' ? <CircleDot className="live-dot size-5" /> : active ? <Loader2 className="size-5 animate-spin" /> : <Bot className="size-5" />}
          </div>
          <div>
            <p className="text-lg font-semibold">
              {status === 'in_call' ? `${name} is taking notes` : status === 'waiting_admission' ? `${name} is waiting in the lobby` : status === 'leaving' ? 'Leaving the call and saving the recording…' : status === 'failed' ? 'The notetaker stopped' : `${name} is on its way`}
            </p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {status === 'waiting_admission' ? 'Ask the host to click “Admit” in Google Meet.' : status === 'in_call' ? 'It will leave when the meeting ends. The report is generated right after.' : meeting.meet_url}
            </p>
            {status === 'failed' && meeting.bot_error && <p className="mt-1 text-sm text-destructive">{meeting.bot_error}</p>}
          </div>
        </div>
        {active && status !== 'leaving' && (
          <Button variant="outline" onClick={() => confirm(`Remove ${name} from the call? What was recorded so far is still analyzed.`) && remove.mutate()} loading={remove.isPending}>
            <DoorOpen /> Remove bot
          </Button>
        )}
      </div>
      {active && (
        <ol className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-5">
          {STEPS.map((s, i) => (
            <li key={s.label}>
              <div className={cn('h-1 rounded-full', i < current ? 'bg-primary' : i === current ? 'bg-primary/60 animate-pulse' : 'bg-muted')} />
              <div className={cn('mt-2 flex items-center gap-1 text-sm', i <= current ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
                {i < current && <Check className="size-3" />}{s.label}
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
  if (status === 'in_call') return <Badge className="bg-live/12 text-live"><Bot />In the call</Badge>
  if (status === 'waiting_admission') return <Badge variant="warning"><Bot />Waiting to be admitted</Badge>
  return <Badge><Bot />Joining</Badge>
}

