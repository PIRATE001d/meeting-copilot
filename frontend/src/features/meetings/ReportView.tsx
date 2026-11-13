import { CircleCheckBig, ListOrdered, Target } from 'lucide-react'
import { useState } from 'react'
import { EvidenceList, PriorityBadge } from '@/components/items'
import { Avatar, Badge } from '@/components/ui/core'
import { useMembers } from '@/lib/queries'
import type { AnyItem, EvidenceItem, Feature, Meeting, MeetingItems } from '@/lib/types'
import { fmtDate, fmtDuration, fmtTs } from '@/lib/utils'
import { DraftTasks } from './DraftTasks'
import { ItemCard, StatusPill } from './ItemCard'

const SECTIONS = ['Overview', 'Summary', 'Discussion', 'Decisions', 'Ideas', 'Features', 'Problems', 'Tasks', 'Assignments', 'Deadlines', 'Q&A', 'Pending', 'Follow-ups', 'References']

function Section({ n, title, count, children, hidden }: {
  n: number; title: string; icon?: React.ComponentType<{ className?: string }>; count?: number; children: React.ReactNode; hidden?: boolean
}) {
  if (hidden) return null
  return (
    <section id={`s${n}`} className="motion-rise scroll-mt-40 rounded-xl border bg-card p-5 shadow-sm sm:p-7" style={{ animationDelay: `${Math.min(n, 8) * 50}ms` }}>
      <h3 className="mb-5 flex items-baseline gap-3">
        <span className="text-[26px] font-light leading-none tabular-nums text-outline">{String(n).padStart(2, '0')}</span>
        <span className="border-b-2 border-primary pb-1 text-[20px] font-semibold leading-tight tracking-[-0.015em]">{title}</span>
        {count !== undefined && <span className="eyebrow ml-auto text-muted-foreground">{count} {count === 1 ? 'item' : 'items'}</span>}
      </h3>
      <div>{children}</div>
    </section>
  )
}

const None = ({ text = 'Nothing identified.' }: { text?: string }) => <p className="text-sm text-muted-foreground">{text}</p>

export function ReportView({ meeting, items, onJump }: { meeting: Meeting; items: MeetingItems; onJump: (e: EvidenceItem) => void }) {
  const members = useMembers()
  const [showRejected, setShowRejected] = useState(false)
  const keep = <T extends { review_status: string }>(xs: T[]) => (showRejected ? xs : xs.filter((x) => x.review_status !== 'rejected'))
  const memberName = (id: string | null) => members.data?.find((m) => m.id === id)?.display_name

  const decisions = keep(items.decisions)
  const features = keep(items.features)
  const tasks = keep(items.tasks)
  const questions = keep(items.questions)
  const issues = keep(items.issues)
  const finalDecisions = decisions.filter((d) => d.finality === 'final')
  const pending = [...decisions.filter((d) => d.finality === 'provisional'), ...features.filter((f) => ['proposed', 'under_discussion'].includes(f.status))]
  const answered = questions.filter((q) => q.answered)
  const followUps = [...questions.filter((q) => !q.answered || q.follow_up), ...issues.filter((i) => i.status === 'open')]
  const byModule = features.reduce<Record<string, Feature[]>>((acc, f) => ((acc[f.module || 'General'] ??= []).push(f), acc), {})
  const assignments = tasks.reduce<Record<string, typeof tasks>>((acc, t) => ((acc[memberName(t.assignee_member_id) ?? 'Unassigned'] ??= []).push(t), acc), {})
  const deadlines = tasks.filter((t) => t.due_date || t.due_raw_text).sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9'))
  const allRefs = [...decisions, ...features, ...keep(items.ideas), ...issues, ...questions, ...keep(items.key_points)]
    .flatMap((i) => i.evidence.map((e) => ({ e, i: i as AnyItem })))
    .sort((a, b) => a.e.start_ms - b.e.start_ms)
  const s = items.summary
  const everything = [...items.key_points, ...items.decisions, ...items.ideas, ...items.features, ...items.issues, ...items.questions, ...items.tasks]
  const reviewable = everything.length
  const reviewed = everything.filter((i) => i.review_status !== 'pending').length

  const counts: (number | null)[] = [null, null, keep(items.key_points).length, finalDecisions.length, keep(items.ideas).length, features.length, issues.length, tasks.length,
    Object.keys(assignments).length, deadlines.length, answered.length, pending.length, followUps.length, allRefs.length]
  const card = (i: AnyItem, meta?: React.ReactNode, extra?: React.ReactNode) => <ItemCard key={i.id} item={i} onJump={onJump} meta={meta}>{extra}</ItemCard>

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_260px]">
      <div className="min-w-0 space-y-5">
        <Section n={1} title="Meeting overview">
          <dl className="grid gap-2.5 text-sm sm:grid-cols-3">
            <div className="rounded-lg border border-border bg-secondary px-3.5 py-3"><dt className="eyebrow text-muted-foreground">Date</dt><dd className="mt-1 font-semibold">{fmtDate(meeting.scheduled_at ?? meeting.started_at ?? meeting.created_at, true)}</dd></div>
            <div className="rounded-lg border border-border bg-secondary px-3.5 py-3"><dt className="eyebrow text-muted-foreground">Length</dt><dd className="mt-1 font-semibold">{fmtDuration(meeting.duration_s)}</dd></div>
            <div className="rounded-lg border border-border bg-secondary px-3.5 py-3"><dt className="eyebrow text-muted-foreground">Timezone</dt><dd className="mt-1 font-semibold">{meeting.timezone}</dd></div>
            <div className="rounded-lg border border-border bg-secondary px-3.5 py-3 sm:col-span-3">
              <dt className="eyebrow flex justify-between text-muted-foreground">Participants<span>{meeting.participants.length}</span></dt>
              <dd className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
                {meeting.participants.map((p) => <span key={p.id} className="inline-flex items-center gap-1.5 font-medium"><Avatar name={p.display_name} />{p.display_name}</span>)}
                {!meeting.participants.length && <span className="text-muted-foreground">None listed</span>}
              </dd>
            </div>
          </dl>
        </Section>

        <Section n={2} title="Executive summary">
          {s ? (
            <div className="max-w-[72ch] space-y-5">
              <p className="text-[16px] leading-[1.7]">{s.executive_summary}</p>
              {(s.objectives.length > 0 || s.outcomes.length > 0) && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {s.objectives.length > 0 && <div className="rounded-lg border border-border bg-secondary p-4"><h4 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Target className="size-4 text-primary" />Objectives</h4><ul className="list-disc space-y-1.5 pl-4 text-sm text-muted-foreground marker:text-primary">{s.objectives.map((o) => <li key={o}>{o}</li>)}</ul></div>}
                  {s.outcomes.length > 0 && <div className="rounded-lg border border-border bg-secondary p-4"><h4 className="mb-2 flex items-center gap-2 text-sm font-semibold"><CircleCheckBig className="size-4 text-primary" />Outcomes</h4><ul className="list-disc space-y-1.5 pl-4 text-sm text-muted-foreground marker:text-primary">{s.outcomes.map((o) => <li key={o}>{o}</li>)}</ul></div>}
                </div>
              )}
              {s.overall_status && <p className="text-sm"><span className="font-semibold">Where things stand:</span> <span className="text-muted-foreground">{s.overall_status}</span></p>}
              <EvidenceList evidence={s.evidence} onJump={onJump} compact />
            </div>
          ) : <None text="No summary was generated for this meeting." />}
        </Section>

        <Section n={3} title="Main discussion points" count={keep(items.key_points).length} hidden={!keep(items.key_points).length}>
          <div className="space-y-3">{keep(items.key_points).map((k) => card(k, <Badge variant="outline" className="capitalize">{k.category}</Badge>))}{!items.key_points.length && <None />}</div>
        </Section>

        <Section n={4} title="Decisions made" count={finalDecisions.length} hidden={!finalDecisions.length}>
          <div className="space-y-3">{finalDecisions.map((d) => card(d, <StatusPill value={d.finality} />, d.reasoning && <p className="mt-1.5 text-sm"><span className="font-semibold">Why:</span> <span className="text-muted-foreground">{d.reasoning}</span></p>))}{!finalDecisions.length && <None text="No explicit decisions." />}</div>
        </Section>

        <Section n={5} title="Proposed ideas" count={keep(items.ideas).length} hidden={!keep(items.ideas).length}>
          <div className="space-y-3">{keep(items.ideas).map((i) => card(i, <StatusPill value={i.status} />, i.suggested_by && <p className="mt-1.5 text-sm text-muted-foreground">Suggested by {i.suggested_by}</p>))}{!items.ideas.length && <None />}</div>
        </Section>

        <Section n={6} title="Features & requirements" count={features.length} hidden={!features.length}>
          {Object.keys(byModule).length === 0 && <None />}
          <div className="space-y-5">
            {Object.entries(byModule).map(([mod, fs]) => (
              <div key={mod}>
                <h4 className="mb-2 text-sm font-semibold text-primary">{mod}</h4>
                <div className="space-y-3">
                  {fs.map((f) => card(f, <><StatusPill value={f.status} /><Badge variant="outline">{f.kind}</Badge></>, (
                    <div className="mt-2.5 space-y-1.5 text-sm">
                      {f.purpose && <p><span className="font-medium">Purpose:</span> <span className="text-muted-foreground">{f.purpose}</span></p>}
                      {f.problem && <p><span className="font-medium">Problem:</span> <span className="text-muted-foreground">{f.problem}</span></p>}
                      {f.expected_behavior && <p><span className="font-medium">Expected behavior:</span> <span className="text-muted-foreground">{f.expected_behavior}</span></p>}
                      {f.functional_reqs.length > 0 && <div><span className="font-medium">Requirements:</span><ul className="ml-4 list-disc text-muted-foreground">{f.functional_reqs.map((r) => <li key={r}>{r}</li>)}</ul></div>}
                      {f.nonfunctional_reqs.length > 0 && <div><span className="font-medium">Non-functional:</span><ul className="ml-4 list-disc text-muted-foreground">{f.nonfunctional_reqs.map((r) => <li key={r}>{r}</li>)}</ul></div>}
                      {f.technical_notes && <p><span className="font-medium">Technical:</span> <span className="text-muted-foreground">{f.technical_notes}</span></p>}
                      {f.dependencies.length > 0 && <p><span className="font-medium">Depends on:</span> <span className="text-muted-foreground">{f.dependencies.join(', ')}</span></p>}
                      {f.people.length > 0 && <p><span className="font-medium">People:</span> <span className="text-muted-foreground">{f.people.join(', ')}</span></p>}
                    </div>
                  )))}
                </div>
              </div>
            ))}
          </div>
        </Section>

        <Section n={7} title="Problems & blockers" count={issues.length} hidden={!issues.length}>
          <div className="space-y-3">{issues.map((i) => card(i, <><StatusPill value={i.status} /><Badge variant="outline">{i.kind}</Badge>{i.severity && <PriorityBadge priority={i.severity} />}</>, i.suggested_solution && <p className="mt-1.5 text-sm"><span className="font-semibold">Suggested fix:</span> <span className="text-muted-foreground">{i.suggested_solution}</span></p>))}{!issues.length && <None />}</div>
        </Section>

        <Section n={8} title="Tasks & action items" count={tasks.length}>
          <DraftTasks tasks={tasks} onJump={onJump} />
        </Section>

        <Section n={9} title="Task assignments" hidden={!Object.keys(assignments).length}>
          {Object.keys(assignments).length === 0 ? <None /> : (
            <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
              {Object.entries(assignments).sort(([a], [b]) => (a === 'Unassigned' ? 1 : b === 'Unassigned' ? -1 : a.localeCompare(b))).map(([who, ts]) => (
                <div key={who}>
                  <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold">{who !== 'Unassigned' && <Avatar name={who} />}{who}<span className="font-medium tabular-nums text-muted-foreground">{ts.length}</span></div>
                  <ul className="space-y-1 border-l-2 border-primary/30 pl-4 text-sm text-muted-foreground">{ts.map((t) => <li key={t.id}>{t.title}</li>)}</ul>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section n={10} title="Deadlines & important dates" count={deadlines.length} hidden={!deadlines.length}>
          {deadlines.length === 0 ? <None text="No deadlines mentioned." /> : (
            <ul className="divide-y overflow-hidden rounded-lg border bg-background">
              {deadlines.map((t) => (
                <li key={t.id} className="grid gap-1 px-4 py-3 text-sm sm:grid-cols-[1fr_auto] sm:items-center sm:gap-4">
                  <span className="font-medium">{t.title}</span>
                  <span className="flex items-center gap-2 text-muted-foreground">
                    {t.due_raw_text && <span className="speech italic">“{t.due_raw_text}”</span>}
                    <span aria-hidden>→</span>
                    <Badge variant={t.due_needs_confirmation ? 'warning' : 'secondary'}>{t.due_date ? fmtDate(t.due_date) : 'Date to confirm'}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section n={11} title="Questions & answers" count={answered.length} hidden={!answered.length}>
          <div className="space-y-3">{answered.map((q) => card(q, q.asked_by ? <span className="text-xs text-muted-foreground">asked by {q.asked_by}</span> : null))}{!answered.length && <None text="No answered questions." />}</div>
        </Section>

        <Section n={12} title="Pending decisions" count={pending.length} hidden={!pending.length}>
          <div className="space-y-3">{pending.map((p) => card(p, <StatusPill value={'finality' in p ? p.finality : p.status} />))}{!pending.length && <None text="Nothing waiting for approval." />}</div>
        </Section>

        <Section n={13} title="Follow-up topics" count={followUps.length} hidden={!followUps.length}>
          <div className="space-y-3">{followUps.map((f) => card(f, <Badge variant="outline">{f.type === 'question' ? 'open question' : 'open issue'}</Badge>))}{!followUps.length && <None />}</div>
        </Section>

        <Section n={14} title="References & timestamps" count={allRefs.length} hidden={!allRefs.length}>
          {allRefs.length === 0 ? <None /> : (
            <ol className="divide-y overflow-hidden rounded-lg border bg-background">
              {allRefs.map(({ e, i }, k) => (
                <li key={k}>
                  <button type="button" onClick={() => onJump(e)} className="grid w-full grid-cols-[3.5rem_1fr] items-baseline gap-3 px-4 py-2.5 text-left hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:grid-cols-[3.5rem_1fr_auto] cursor-pointer">
                    <span className="timecode w-fit rounded-[3px] border border-border bg-card px-1.5 py-px text-xs text-primary">{fmtTs(e.start_ms)}</span>
                    <span className="min-w-0 text-sm"><span className="mr-1.5 text-xs font-semibold text-muted-foreground">{e.speaker}</span><span className="speech italic">{e.quote}</span></span>
                    <span className="col-start-2 text-xs capitalize text-muted-foreground sm:col-start-auto">{i.type.replace('_', ' ')}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </Section>
      </div>

      <aside className="sticky top-40 hidden h-fit space-y-3 xl:block">
        <nav className="rounded-xl border bg-card p-3 text-sm shadow-sm" aria-label="Report sections">
          <p className="mb-2 flex items-center justify-between px-2 pt-1 font-semibold"><span className="flex items-center gap-2"><ListOrdered className="size-4 text-muted-foreground" />In this report</span><span className="eyebrow text-muted-foreground">Jump to</span></p>
          <ol className="space-y-px">
            {SECTIONS.map((t, i) => {
              const c = counts[i]
              const num = <span className="w-5 text-xs tabular-nums text-outline">{String(i + 1).padStart(2, '0')}</span>
              return (
                <li key={t}>
                  {c === 0 ? (
                    <span className="flex items-center gap-2 px-2 py-1.5 text-muted-foreground/55">{num}{t}<span className="ml-auto text-xs">none</span></span>
                  ) : (
                    <a href={`#s${i + 1}`} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {num}{t}{c != null && <span className="ml-auto rounded-[3px] bg-muted px-1.5 text-xs font-semibold tabular-nums">{c}</span>}
                    </a>
                  )}
                </li>
              )
            })}
          </ol>
        </nav>
        <div className="rounded-xl border bg-card p-4 text-sm shadow-sm">
          <div className="flex items-center justify-between font-semibold"><span>Review progress</span><span className="tabular-nums text-primary">{reviewable ? Math.round((reviewed / reviewable) * 100) : 100}%</span></div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${reviewable ? (reviewed / reviewable) * 100 : 100}%` }} /></div>
          <div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>{reviewed} of {reviewable} reviewed</span>{reviewable - reviewed > 0 && <span className="font-semibold text-mark-foreground">{reviewable - reviewed} waiting</span>}</div>
          <label className="mt-4 flex cursor-pointer items-center gap-2 border-t pt-3 text-muted-foreground">
            <input type="checkbox" className="accent-[var(--primary)]" checked={showRejected} onChange={(e) => setShowRejected(e.target.checked)} /> Show rejected items
          </label>
        </div>
      </aside>
    </div>
  )
}
