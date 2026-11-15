import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleX } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge, ErrorBox, Skeleton } from '@/components/ui/core'
import { api } from '@/lib/api'
import { onError, useWorkspaces, useWs } from '@/lib/queries'
import { cn, fmtDate } from '@/lib/utils'

type CalendarEvent = {
  title: string
  start: string
  end: string
  organizer_email: string | null
  meet_url: string | null
  meeting_id: string | null
  will_join: boolean
}
type CalendarStatus = {
  configured: boolean
  enabled: boolean
  mine: boolean
  mine_elsewhere: boolean
  synced_at: string | null
  error: string | null
  upcoming: CalendarEvent[]
}

function EventStatus({ e }: { e: CalendarEvent }) {
  if (e.meeting_id) {
    return <Link to={`/meetings/${e.meeting_id}`} className="text-xs font-semibold text-primary hover:underline">Bot sent</Link>
  }
  if (e.will_join) return <Badge variant="success">Will join</Badge>
  if (!e.meet_url) return <Badge variant="secondary">No Meet link</Badge>
  return <Badge variant="secondary">Auto-join is off</Badge>
}

/** Settings → Calendar auto-join: the notetaker joins Meet events its Google account is invited to. */
export function CalendarAutoJoin() {
  const ws = useWs()
  const qc = useQueryClient()
  const current = useWorkspaces().data?.find((w) => w.id === ws)
  const isAdmin = current?.role === 'owner' || current?.role === 'admin'
  const isViewer = current?.role === 'viewer'
  const calendar = useQuery({
    queryKey: ['calendar', ws],
    queryFn: () => api<CalendarStatus>(`/workspaces/${ws}/calendar`),
    refetchInterval: 60_000,
  })
  const toggle = useMutation({
    // PATCH rewrites name, timezone and bot_name unconditionally, so send the current values back unchanged.
    mutationFn: (calendar_auto_join: boolean) => api(`/workspaces/${ws}`, {
      method: 'PATCH',
      json: { name: current?.name, timezone: current?.timezone, bot_name: current?.bot_name ?? null, calendar_auto_join },
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workspaces'] })
      qc.invalidateQueries({ queryKey: ['calendar', ws] })
    },
    onError,
  })
  const mine = useMutation({
    mutationFn: (on: boolean) => api(`/workspaces/${ws}/calendar/mine`, { method: 'PUT', json: { on } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['calendar'] }),
    onError,
  })

  const data = calendar.data
  const configured = data?.configured ?? false
  const enabled = current?.calendar_auto_join ?? false
  const canChange = isAdmin && configured && !!current && !toggle.isPending
  const canChangeMine = !isViewer && configured && !!current && !mine.isPending

  return (
    <div className="space-y-4">
      <label className={cn('flex items-center justify-between gap-4 text-sm', !canChange && 'opacity-70')}>
        <span className="font-semibold">Join meetings the notetaker is invited to</span>
        <input
          type="checkbox"
          role="switch"
          className="size-4 shrink-0 accent-primary"
          checked={enabled}
          disabled={!canChange}
          onChange={(e) => toggle.mutate(e.target.checked)}
        />
      </label>
      <label className={cn('flex items-center justify-between gap-4 text-sm', !canChangeMine && 'opacity-70')}>
        <span className="font-semibold">Send meetings I invite the notetaker to here</span>
        <input
          type="checkbox"
          role="switch"
          className="size-4 shrink-0 accent-primary"
          checked={data?.mine ?? false}
          disabled={!canChangeMine}
          onChange={(e) => mine.mutate(e.target.checked)}
        />
      </label>
      <p className="text-sm text-muted-foreground">
        Invite the notetaker's Google account to a Google Meet event and it joins a minute or two before the start.
        Each person chooses one workspace for their own invites; invites from anyone else are ignored.
        {!isAdmin && ' Only admins can turn auto-join on for the workspace.'}
        {isViewer && " Viewers can't send meetings here."}
        {data?.mine_elsewhere && ' Your invites go to another workspace now; switching this on moves them here.'}
      </p>

      {calendar.isLoading && <Skeleton className="h-24" />}
      {calendar.error && <ErrorBox error={calendar.error} />}
      {data && !data.configured && (
        <p className="rounded-lg border bg-secondary px-3.5 py-2.5 text-sm text-muted-foreground">
          Not set up. An admin needs to set <code className="font-mono text-[13px]">BOT_CALENDAR_ICS_URL</code> in <code className="font-mono text-[13px]">.env</code> to
          the notetaker Google account's "Secret address in iCal format", then restart the bot worker.
        </p>
      )}
      {data?.configured && data.error && (
        <div role="alert" className="flex gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3.5 text-sm text-destructive">
          <CircleX className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{data.error}</span>
        </div>
      )}
      {data?.configured && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold">Upcoming</h3>
            {data.synced_at && <span className="text-xs text-muted-foreground">Last read {fmtDate(data.synced_at, true)}</span>}
          </div>
          {data.upcoming.length === 0 ? (
            <p className="text-sm text-muted-foreground">No upcoming meetings with the notetaker invited.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {data.upcoming.map((e) => (
                <li key={`${e.start}-${e.title}-${e.organizer_email ?? ''}`} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <div className="min-w-0 text-sm">
                    <p className="truncate font-semibold">{e.title}</p>
                    <p className="truncate text-muted-foreground">
                      {fmtDate(e.start, true)}{e.organizer_email && ` · ${e.organizer_email}`}
                    </p>
                  </div>
                  <EventStatus e={e} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
