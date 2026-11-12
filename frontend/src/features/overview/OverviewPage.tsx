import { ArrowUpRight, Bot, CheckCircle2, Mic, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Page } from '@/app/layout'
import { MeetingStatusBadge, PriorityBadge } from '@/components/items'
import { Button, EmptyState, ErrorBox, SectionTitle, Skeleton } from '@/components/ui/core'
import { useMe, useOverview } from '@/lib/queries'
import { activitySentence, cn, daysUntil, dueLabel, fmtDate, fmtDuration, fmtTime } from '@/lib/utils'

export function OverviewPage() {
  const me = useMe()
  const ov = useOverview()
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const toReview = ov.data?.needs_review.reduce((n, r) => n + r.pending, 0) ?? 0

  return (
    <Page
      title={`${greeting}, ${me.data?.name.split(' ')[0] ?? ''}`}
      description={ov.data ? (toReview ? `${toReview} extracted ${toReview === 1 ? 'item is' : 'items are'} waiting for you to check against the transcript.` : 'Nothing is waiting for review.') : ' '}
      actions={<>
        <Button variant="outline" asChild><Link to="/meetings?send=1"><Bot /> Send notetaker</Link></Button>
        <Button asChild><Link to="/meetings/new"><Plus /> New meeting</Link></Button>
      </>}
    >
      {ov.error && <ErrorBox error={ov.error} />}
      {ov.isLoading && <div className="grid gap-6 lg:grid-cols-[1fr_340px]"><Skeleton className="h-80" /><Skeleton className="h-80" /></div>}
      {ov.data && (
        <div className="grid gap-x-10 gap-y-10 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-10">
            {ov.data.needs_review.length > 0 ? (
              <section aria-labelledby="review-h">
                <SectionTitle count={ov.data.needs_review.length}><span id="review-h">Reports to review</span></SectionTitle>
                <ul className="overflow-hidden rounded-xl border bg-card">
                  {ov.data.needs_review.slice(0, 6).map((r) => (
                    <li key={r.meeting_id} className="border-b last:border-b-0">
                      <Link to={`/meetings/${r.meeting_id}?tab=report`}
                        className="group flex items-center gap-4 px-4 py-3.5 hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5">
                        <span className="mark inline-block min-w-10 text-center text-lg font-bold tabular-nums">{r.pending}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{r.title ?? 'Untitled meeting'}</span>
                          <span className="text-sm text-muted-foreground">{r.pending === 1 ? 'item' : 'items'} to approve, edit or reject</span>
                        </span>
                        <ArrowUpRight className="size-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : (
              <div className="flex items-center gap-3 rounded-xl border bg-card px-5 py-4 text-sm">
                <CheckCircle2 className="size-5 text-success" />
                <span><span className="font-semibold">You're caught up.</span> <span className="text-muted-foreground">New reports appear here after each meeting.</span></span>
              </div>
            )}

            <section>
              <SectionTitle action={<Button asChild size="sm" variant="ghost"><Link to="/meetings">All meetings</Link></Button>}>Recent meetings</SectionTitle>
              {ov.data.recent_meetings.length === 0 ? (
                <EmptyState icon={Mic} title="Record your first meeting"
                  description="Send the notetaker into a Google Meet call, record the room, upload a recording or paste a transcript."
                  action={<Button asChild size="sm"><Link to="/meetings/new"><Plus /> New meeting</Link></Button>} />
              ) : (
                <ol className="relative">
                  {ov.data.recent_meetings.map((m) => {
                    const when = m.scheduled_at ?? m.created_at
                    return (
                      <li key={m.id}>
                        <Link to={`/meetings/${m.id}`}
                          className="group grid grid-cols-[4.5rem_1fr_auto] items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <span className="text-sm tabular-nums text-muted-foreground">
                            <span className="block font-semibold text-foreground">{fmtDate(when)}</span>
                            {fmtTime(when)}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-semibold group-hover:text-primary">{m.title}</span>
                            <span className="text-sm text-muted-foreground">
                              {m.duration_s ? fmtDuration(m.duration_s) : 'No recording yet'}
                            </span>
                          </span>
                          <MeetingStatusBadge status={m.status} stage={m.processing_stage} />
                        </Link>
                      </li>
                    )
                  })}
                </ol>
              )}
            </section>

            <section>
              <SectionTitle count={ov.data.recent_decisions.length}>Latest decisions</SectionTitle>
              {ov.data.recent_decisions.length === 0 ? (
                <p className="text-sm text-muted-foreground">Decisions agreed in your meetings collect here.</p>
              ) : (
                <ul className="space-y-4 border-l-2 border-primary/30 pl-5">
                  {ov.data.recent_decisions.map((d) => (
                    <li key={d.id}>
                      <Link to={`/meetings/${d.meeting_id}`} className="font-semibold leading-snug hover:text-primary">{d.title}</Link>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                        <span>{d.meeting_title}</span>
                        {d.finality === 'provisional' && <span className="text-warning">Provisional</span>}
                        {d.review_status === 'pending' && <span>Not reviewed yet</span>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <aside className="space-y-10">
            <section className="rounded-xl border bg-card p-5">
              <SectionTitle action={<Button asChild size="sm" variant="ghost"><Link to="/tasks?mine=1">Open board</Link></Button>}>Your tasks</SectionTitle>
              {ov.data.my_tasks.length === 0 ? <p className="text-sm text-muted-foreground">Nothing is assigned to you.</p> : (
                <ul className="-mx-2 space-y-0.5">
                  {ov.data.my_tasks.map((t) => (
                    <li key={t.id}>
                      <Link to={`/tasks?task=${t.id}`} className="block rounded-md px-2 py-2 hover:bg-accent/60">
                        <span className="block text-sm font-medium leading-snug">{t.title}</span>
                        <span className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                          {t.due_date && <span className={cn(daysUntil(t.due_date) < 0 && 'font-semibold text-destructive')}>{dueLabel(t.due_date)}</span>}
                          <PriorityBadge priority={t.priority} source={t.priority_source} />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-6 border-t pt-5">
                <SectionTitle>Next two weeks</SectionTitle>
                {ov.data.upcoming_deadlines.length === 0 ? <p className="text-sm text-muted-foreground">No deadlines coming up.</p> : (
                  <ul className="space-y-2.5">
                    {ov.data.upcoming_deadlines.map((t) => {
                      const n = daysUntil(t.due_date!)
                      return (
                        <li key={t.id} className="flex items-baseline gap-3 text-sm">
                          <span className={cn('w-12 shrink-0 text-xs font-semibold tabular-nums', n < 0 ? 'text-destructive' : n <= 2 ? 'text-warning' : 'text-muted-foreground')}>
                            {n < 0 ? 'Late' : n === 0 ? 'Today' : fmtDate(t.due_date)}
                          </span>
                          <Link to={`/tasks?task=${t.id}`} className="min-w-0 truncate hover:text-primary">{t.title}</Link>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            </section>

            <section>
              <SectionTitle>Activity</SectionTitle>
              {ov.data.activity.length === 0 ? <p className="text-sm text-muted-foreground">Changes made by your team show up here.</p> : (
                <ul className="space-y-2.5 text-sm">
                  {ov.data.activity.slice(0, 10).map((a) => (
                    <li key={a.id} className="flex gap-3">
                      <span className="w-16 shrink-0 pt-px text-xs tabular-nums text-muted-foreground">{new Date(a.created_at).toDateString() === new Date().toDateString() ? fmtTime(a.created_at) : fmtDate(a.created_at)}</span>
                      <span className="min-w-0 text-muted-foreground"><span className="font-semibold text-foreground">{a.actor_name ?? 'Someone'}</span> {activitySentence(a.action, a.entity_type)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </aside>
        </div>
      )}
    </Page>
  )
}
