import { CalendarClock, CheckSquare, Gavel, Inbox, Mic, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Page } from '@/app/layout'
import { MeetingStatusBadge, PriorityBadge } from '@/components/items'
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, EmptyState, ErrorBox, Skeleton } from '@/components/ui/core'
import { useMe, useOverview } from '@/lib/queries'
import { fmtDate, fmtDuration } from '@/lib/utils'

export function OverviewPage() {
  const me = useMe()
  const ov = useOverview()
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'

  return (
    <Page
      title={`${greeting}, ${me.data?.name.split(' ')[0] ?? ''}`}
      description="What needs your attention across meetings and tasks."
      actions={<Button asChild><Link to="/meetings/new"><Plus /> New meeting</Link></Button>}
    >
      {ov.error && <ErrorBox error={ov.error} />}
      {ov.isLoading && <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-48" />)}</div>}
      {ov.data && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            {ov.data.needs_review.length > 0 && (
              <Card className="border-primary/30 bg-primary/[0.03]">
                <CardHeader><CardTitle className="flex items-center gap-2"><Inbox className="size-4 text-primary" /> Waiting for your review</CardTitle></CardHeader>
                <CardContent className="space-y-1">
                  {ov.data.needs_review.slice(0, 5).map((r) => (
                    <Link key={r.meeting_id} to={`/meetings/${r.meeting_id}?tab=report`} className="flex items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-accent">
                      <span className="truncate">{r.title ?? 'Meeting'}</span>
                      <Badge>{r.pending} to review</Badge>
                    </Link>
                  ))}
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Mic className="size-4 text-muted-foreground" /> Recent meetings</CardTitle>
                <Button asChild size="sm" variant="ghost"><Link to="/meetings">View all</Link></Button>
              </CardHeader>
              <CardContent>
                {ov.data.recent_meetings.length === 0 ? (
                  <EmptyState icon={Mic} title="No meetings yet" description="Upload a recording, paste a transcript, or record live to get your first report."
                    action={<Button asChild size="sm"><Link to="/meetings/new"><Plus /> New meeting</Link></Button>} />
                ) : (
                  <div className="divide-y">
                    {ov.data.recent_meetings.map((m) => (
                      <Link key={m.id} to={`/meetings/${m.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:text-primary">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{m.title}</div>
                          <div className="text-xs text-muted-foreground">{fmtDate(m.scheduled_at ?? m.created_at, true)} · {fmtDuration(m.duration_s)}</div>
                        </div>
                        <MeetingStatusBadge status={m.status} stage={m.processing_stage} />
                      </Link>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><Gavel className="size-4 text-muted-foreground" /> Recent decisions</CardTitle></CardHeader>
              <CardContent>
                {ov.data.recent_decisions.length === 0 ? <p className="text-sm text-muted-foreground">Decisions from your meetings will show up here.</p> : (
                  <ul className="space-y-2.5">
                    {ov.data.recent_decisions.map((d) => (
                      <li key={d.id} className="text-sm">
                        <Link to={`/meetings/${d.meeting_id}`} className="font-medium hover:text-primary">{d.title}</Link>
                        <div className="text-xs text-muted-foreground">
                          {d.meeting_title} · {d.finality === 'provisional' ? 'provisional' : 'final'}{d.review_status === 'pending' && ' · pending review'}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><CheckSquare className="size-4 text-muted-foreground" /> My tasks</CardTitle>
                <Button asChild size="sm" variant="ghost"><Link to="/tasks?mine=1">All</Link></Button>
              </CardHeader>
              <CardContent>
                {ov.data.my_tasks.length === 0 ? <p className="text-sm text-muted-foreground">Nothing assigned to you. 🎉</p> : (
                  <ul className="space-y-2">
                    {ov.data.my_tasks.map((t) => (
                      <li key={t.id}>
                        <Link to={`/tasks?task=${t.id}`} className="block rounded-md px-2 py-1.5 hover:bg-accent">
                          <div className="text-sm">{t.title}</div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                            {t.due_date && <span>Due {fmtDate(t.due_date)}</span>}
                            <PriorityBadge priority={t.priority} source={t.priority_source} />
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><CalendarClock className="size-4 text-muted-foreground" /> Upcoming deadlines</CardTitle></CardHeader>
              <CardContent>
                {ov.data.upcoming_deadlines.length === 0 ? <p className="text-sm text-muted-foreground">No deadlines in the next two weeks.</p> : (
                  <ul className="space-y-2">
                    {ov.data.upcoming_deadlines.map((t) => {
                      const overdue = t.due_date! < new Date().toISOString().slice(0, 10)
                      return (
                        <li key={t.id} className="flex items-center justify-between gap-2 text-sm">
                          <Link to={`/tasks?task=${t.id}`} className="truncate hover:text-primary">{t.title}</Link>
                          <Badge variant={overdue ? 'destructive' : 'secondary'}>{fmtDate(t.due_date)}</Badge>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Activity</CardTitle></CardHeader>
              <CardContent>
                {ov.data.activity.length === 0 ? <p className="text-sm text-muted-foreground">No activity yet.</p> : (
                  <ul className="space-y-2 text-xs text-muted-foreground">
                    {ov.data.activity.map((a) => (
                      <li key={a.id}><span className="font-medium text-foreground">{a.actor_name ?? 'Someone'}</span> {a.action.replace('_', ' ')} a {a.entity_type.replace('_', ' ')} · {fmtDate(a.created_at, true)}</li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </Page>
  )
}
