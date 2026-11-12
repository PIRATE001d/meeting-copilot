import { ArrowRight, BadgeCheck, Bot, CalendarDays, CheckCircle2, CircleCheck, ClipboardCheck, Clock, Gavel, History, Mic, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Page } from '@/app/layout'
import { MeetingStatusBadge, PriorityBadge } from '@/components/items'
import { Avatar, Button, EmptyState, ErrorBox, SectionTitle, Skeleton, StatusPill } from '@/components/ui/core'
import { useMe, useOverview } from '@/lib/queries'
import { activitySentence, cn, daysUntil, dueLabel, fmtDate, fmtDuration, fmtTime, fmtTs } from '@/lib/utils'

export function OverviewPage() {
  const me = useMe()
  const ov = useOverview()
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const toReview = ov.data?.needs_review.reduce((n, r) => n + r.pending, 0) ?? 0

  return (
    <Page
      eyebrow={<>Meeting minutes · <span className="text-primary">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</span></>}
      title={`${greeting}, ${me.data?.name.split(' ')[0] ?? ''}`}
      description={ov.data ? (toReview ? <><span className="mr-1.5 rounded-[3px] bg-mark px-1.5 py-px font-semibold text-mark-foreground dark:bg-mark/25">{toReview} {toReview === 1 ? 'item' : 'items'}</span>extracted and waiting for you to check against the transcript.</> : 'Nothing is waiting for review.') : ' '}
      actions={<>
        <Button variant="outline" asChild><Link to="/meetings?send=1"><Bot /> Send notetaker</Link></Button>
        <Button asChild><Link to="/meetings/new"><Plus /> New meeting</Link></Button>
      </>}
    >
      {ov.error && <ErrorBox error={ov.error} />}
      {ov.isLoading && <div className="grid gap-6 lg:grid-cols-[1fr_340px]"><Skeleton className="h-80" /><Skeleton className="h-80" /></div>}
      {ov.data && (
        <div className="grid gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-10">
            {ov.data.needs_review.length > 0 ? (
              <section aria-labelledby="review-h">
                <SectionTitle icon={ClipboardCheck} count={ov.data.needs_review.length}
                  action={<span className="text-xs text-muted-foreground">Newest first</span>}>
                  <span id="review-h">Reports to review</span>
                </SectionTitle>
                <ul className="space-y-2">
                  {ov.data.needs_review.slice(0, 6).map((r) => (
                    <li key={r.meeting_id}>
                      <Link to={`/meetings/${r.meeting_id}?tab=report`}
                        className="group flex items-center gap-4 rounded-xl border bg-card p-3 shadow-sm transition-colors hover:border-outline/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-4">
                        <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-mark text-xl font-bold tabular-nums text-mark-foreground dark:bg-mark/25">{r.pending}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[16px] font-semibold">{r.title ?? 'Untitled meeting'}</span>
                          <span className="text-sm text-muted-foreground">{r.pending} {r.pending === 1 ? 'item' : 'items'} to approve, edit or reject</span>
                        </span>
                        <span className="hidden items-center gap-1.5 rounded-md border border-border bg-secondary px-3 py-1.5 text-sm font-semibold transition-colors group-hover:border-primary/40 group-hover:text-primary sm:flex">
                          Review items <ArrowRight className="size-4" />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : (
              <div className="flex items-center gap-3 rounded-xl border bg-card px-5 py-4 text-sm shadow-sm">
                <CheckCircle2 className="size-5 text-success" />
                <span><span className="font-semibold">You're caught up.</span> <span className="text-muted-foreground">New reports appear here after each meeting.</span></span>
              </div>
            )}

            <section>
              <SectionTitle icon={CalendarDays} action={<Link to="/meetings" className="flex items-center gap-1 text-sm font-semibold text-primary hover:underline">All meetings <ArrowRight className="size-4" /></Link>}>Recent meetings</SectionTitle>
              {ov.data.recent_meetings.length === 0 ? (
                <EmptyState icon={Mic} title="Record your first meeting"
                  description="Send the notetaker into a Google Meet call, record the room, upload a recording or paste a transcript."
                  action={<Button asChild size="sm"><Link to="/meetings/new"><Plus /> New meeting</Link></Button>} />
              ) : (
                <ol className="overflow-hidden rounded-xl border bg-card shadow-sm">
                  {ov.data.recent_meetings.map((m) => {
                    const when = m.scheduled_at ?? m.created_at
                    const today = new Date(when).toDateString() === new Date().toDateString()
                    return (
                      <li key={m.id} className="border-b last:border-b-0">
                        <Link to={`/meetings/${m.id}`}
                          className="group grid grid-cols-[5rem_1fr_auto] items-center gap-4 px-4 py-3.5 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                          <span className="border-r border-border pr-3 text-sm tabular-nums text-muted-foreground">
                            <span className={cn('block font-semibold', today ? 'text-primary' : 'text-foreground')}>{today ? 'Today' : fmtDate(when)}</span>
                            {fmtTime(when)}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-semibold group-hover:text-primary">{m.title}</span>
                            <span className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
                              <Clock className="size-3.5" />
                              {m.duration_s ? fmtDuration(m.duration_s) : <span className="italic">No recording yet</span>}
                              {(m.participants?.length ?? 0) > 0 && (
                                <span className="flex -space-x-1.5 pl-1">{m.participants!.slice(0, 4).map((p) => <Avatar key={p.id} name={p.display_name} className="size-5 text-[9px] ring-2 ring-card" />)}</span>
                              )}
                            </span>
                          </span>
                          <span className="flex items-center gap-3">
                            <MeetingStatusBadge status={m.status} stage={m.processing_stage} />
                            {m.status === 'ready' && <span className="hidden text-sm font-semibold text-primary md:inline">Open report</span>}
                          </span>
                        </Link>
                      </li>
                    )
                  })}
                </ol>
              )}
            </section>

            <section>
              <SectionTitle icon={Gavel} count={ov.data.recent_decisions.length}>Latest decisions</SectionTitle>
              {ov.data.recent_decisions.length === 0 ? (
                <p className="text-sm text-muted-foreground">Decisions agreed in your meetings collect here.</p>
              ) : (
                <ul className="space-y-3">
                  {ov.data.recent_decisions.map((d) => {
                    const quote = d.evidence?.[0]
                    return (
                      <li key={d.id}>
                        <Link to={`/meetings/${d.meeting_id}`} className="group flex gap-3 rounded-xl border border-l-[3px] border-l-primary bg-card p-4 shadow-sm hover:border-outline/50 hover:border-l-primary">
                          <BadgeCheck className="mt-0.5 size-5 shrink-0 text-primary" />
                          <span className="min-w-0">
                            <span className="block font-semibold leading-snug group-hover:text-primary">{d.title}</span>
                            {quote && <span className="speech mt-1 block text-[15px] italic leading-relaxed text-muted-foreground">“{quote.quote}”</span>}
                            <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                              <span>{d.meeting_title}</span>
                              {quote && <span className="timecode rounded-[3px] border border-border bg-secondary px-1.5 text-xs text-primary">{fmtTs(quote.start_ms)}</span>}
                              {d.finality === 'provisional' && <StatusPill tone="review">Provisional</StatusPill>}
                              {d.review_status === 'pending' ? <StatusPill>Not reviewed</StatusPill> : d.review_status !== 'rejected' && <StatusPill tone="success">Approved</StatusPill>}
                            </span>
                          </span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </div>

          <aside className="space-y-6">
            <section className="rounded-xl border bg-card p-5 shadow-sm">
              <SectionTitle icon={CircleCheck} className="border-b border-border pb-3" action={<Link to="/tasks?mine=1" className="flex items-center gap-1 text-sm font-semibold text-primary hover:underline">Open board <ArrowRight className="size-4" /></Link>}>Your tasks</SectionTitle>
              <div className="eyebrow mb-2 text-muted-foreground">Assigned to you</div>
              {ov.data.my_tasks.length === 0 ? <p className="text-sm text-muted-foreground">Nothing is assigned to you.</p> : (
                <ul className="space-y-1.5">
                  {ov.data.my_tasks.map((t) => (
                    <li key={t.id}>
                      <Link to={`/tasks?task=${t.id}`} className="block rounded-lg border border-border bg-secondary px-3 py-2.5 hover:border-outline/50">
                        <span className="block text-sm font-semibold leading-snug">{t.title}</span>
                        <span className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground">
                          {t.due_date && <span className={cn('rounded-[3px] px-1.5 py-px font-semibold', daysUntil(t.due_date) < 0 ? 'bg-destructive/12 text-destructive' : 'bg-mark text-mark-foreground dark:bg-mark/25')}>{dueLabel(t.due_date)}</span>}
                          <PriorityBadge priority={t.priority} source={t.priority_source} />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-5 border-t pt-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="eyebrow text-muted-foreground">Next two weeks</span>
                  <span className="text-xs text-muted-foreground">{ov.data.upcoming_deadlines.length} {ov.data.upcoming_deadlines.length === 1 ? 'item' : 'items'}</span>
                </div>
                {ov.data.upcoming_deadlines.length === 0 ? <p className="text-sm text-muted-foreground">No deadlines coming up.</p> : (
                  <ul className="space-y-3">
                    {ov.data.upcoming_deadlines.map((t) => {
                      const n = daysUntil(t.due_date!)
                      return (
                        <li key={t.id} className="flex items-start gap-3 text-sm">
                          <span className={cn('w-14 shrink-0 rounded-md py-1 text-center text-xs font-bold tabular-nums', n < 0 ? 'bg-destructive/12 text-destructive' : 'bg-mark text-mark-foreground dark:bg-mark/25')}>
                            {n < 0 ? 'Late' : n === 0 ? 'Today' : fmtDate(t.due_date)}
                          </span>
                          <Link to={`/tasks?task=${t.id}`} className="min-w-0 pt-0.5 font-medium leading-snug hover:text-primary">{t.title}</Link>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            </section>

            <section className="rounded-xl border bg-card p-5 shadow-sm">
              <SectionTitle icon={History} className="border-b border-border pb-3">Activity</SectionTitle>
              {ov.data.activity.length === 0 ? <p className="text-sm text-muted-foreground">Changes made by your team show up here.</p> : (
                <ol className="relative space-y-4 border-l border-border pl-4 text-sm">
                  {ov.data.activity.slice(0, 8).map((a) => (
                    <li key={a.id} className="relative">
                      <span className="absolute -left-[19.5px] top-1.5 size-1.5 rounded-full bg-primary ring-4 ring-card" />
                      <span className="block text-xs tabular-nums text-muted-foreground">{new Date(a.created_at).toDateString() === new Date().toDateString() ? fmtTime(a.created_at) : fmtDate(a.created_at)}</span>
                      <span className="text-muted-foreground"><span className="font-semibold text-foreground">{a.actor_name ?? 'Someone'}</span> {activitySentence(a.action, a.entity_type)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </aside>
        </div>
      )}
    </Page>
  )
}
