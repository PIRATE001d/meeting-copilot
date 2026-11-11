import { AlertTriangle, CalendarClock, CircleHelp, Gavel, Layers, Lightbulb, ListChecks, MessageSquare, Users } from 'lucide-react'
import { useState } from 'react'
import { EvidenceList, PriorityBadge } from '@/components/items'
import { Avatar, Badge, Card } from '@/components/ui/core'
import { useMembers } from '@/lib/queries'
import type { AnyItem, EvidenceItem, Feature, Meeting, MeetingItems } from '@/lib/types'
import { fmtDate, fmtDuration } from '@/lib/utils'
import { DraftTasks } from './DraftTasks'
import { ItemCard, StatusPill } from './ItemCard'

function Section({ n, title, icon: Icon, count, children }: {
  n: number; title: string; icon?: React.ComponentType<{ className?: string }>; count?: number; children: React.ReactNode
}) {
  return (
    <section id={`s${n}`} className="scroll-mt-4">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <span className="flex size-5 items-center justify-center rounded bg-muted text-[11px] text-muted-foreground">{n}</span>
        {Icon && <Icon className="size-4 text-muted-foreground" />}
        {title}
        {count !== undefined && <Badge variant="secondary">{count}</Badge>}
      </h3>
      {children}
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

  const card = (i: AnyItem, meta?: React.ReactNode, extra?: React.ReactNode) => <ItemCard key={i.id} item={i} onJump={onJump} meta={meta}>{extra}</ItemCard>

  return (
    <div className="grid gap-8 xl:grid-cols-[1fr_200px]">
      <div className="min-w-0 space-y-8">
        <Section n={1} title="Meeting overview" icon={Users}>
          <Card className="grid gap-4 p-4 text-sm sm:grid-cols-4">
            <div><div className="text-xs text-muted-foreground">Date</div>{fmtDate(meeting.scheduled_at ?? meeting.started_at ?? meeting.created_at, true)}</div>
            <div><div className="text-xs text-muted-foreground">Duration</div>{fmtDuration(meeting.duration_s)}</div>
            <div><div className="text-xs text-muted-foreground">Timezone</div>{meeting.timezone}</div>
            <div>
              <div className="text-xs text-muted-foreground">Participants</div>
              <div className="mt-1 flex -space-x-1.5">{meeting.participants.map((p) => <Avatar key={p.id} name={p.display_name} className="ring-2 ring-card" />)}</div>
            </div>
          </Card>
        </Section>

        <Section n={2} title="Executive summary">
          {s ? (
            <Card className="space-y-3 p-4 text-sm">
              <p className="leading-relaxed">{s.executive_summary}</p>
              {s.objectives.length > 0 && <div><div className="text-xs font-medium text-muted-foreground">Objectives</div><ul className="ml-4 list-disc">{s.objectives.map((o) => <li key={o}>{o}</li>)}</ul></div>}
              {s.outcomes.length > 0 && <div><div className="text-xs font-medium text-muted-foreground">Outcomes</div><ul className="ml-4 list-disc">{s.outcomes.map((o) => <li key={o}>{o}</li>)}</ul></div>}
              {s.overall_status && <p className="text-muted-foreground"><span className="font-medium text-foreground">Status:</span> {s.overall_status}</p>}
              <EvidenceList evidence={s.evidence} onJump={onJump} compact />
            </Card>
          ) : <None text="No summary generated." />}
        </Section>

        <Section n={3} title="Main discussion points" icon={MessageSquare} count={keep(items.key_points).length}>
          <div className="space-y-2">{keep(items.key_points).map((k) => card(k, <Badge variant="outline" className="capitalize">{k.category}</Badge>))}{!items.key_points.length && <None />}</div>
        </Section>

        <Section n={4} title="Decisions made" icon={Gavel} count={finalDecisions.length}>
          <div className="space-y-2">{finalDecisions.map((d) => card(d, <StatusPill value={d.finality} />, d.reasoning && <p className="mt-1 text-xs text-muted-foreground">Why: {d.reasoning}</p>))}{!finalDecisions.length && <None text="No explicit decisions." />}</div>
        </Section>

        <Section n={5} title="Proposed ideas" icon={Lightbulb} count={keep(items.ideas).length}>
          <div className="space-y-2">{keep(items.ideas).map((i) => card(i, <StatusPill value={i.status} />, i.suggested_by && <p className="mt-1 text-xs text-muted-foreground">Suggested by {i.suggested_by}</p>))}{!items.ideas.length && <None />}</div>
        </Section>

        <Section n={6} title="Features & requirements" icon={Layers} count={features.length}>
          {Object.keys(byModule).length === 0 && <None />}
          <div className="space-y-5">
            {Object.entries(byModule).map(([mod, fs]) => (
              <div key={mod}>
                <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{mod}</div>
                <div className="space-y-2">
                  {fs.map((f) => card(f, <><StatusPill value={f.status} /><Badge variant="outline">{f.kind}</Badge></>, (
                    <div className="mt-2 space-y-1.5 text-xs">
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

        <Section n={7} title="Problems & blockers" icon={AlertTriangle} count={issues.length}>
          <div className="space-y-2">{issues.map((i) => card(i, <><StatusPill value={i.status} /><Badge variant="outline">{i.kind}</Badge>{i.severity && <PriorityBadge priority={i.severity} />}</>, i.suggested_solution && <p className="mt-1 text-xs text-muted-foreground">Suggested: {i.suggested_solution}</p>))}{!issues.length && <None />}</div>
        </Section>

        <Section n={8} title="Tasks & action items" icon={ListChecks} count={tasks.length}>
          <DraftTasks tasks={tasks} onJump={onJump} />
        </Section>

        <Section n={9} title="Task assignments" icon={Users}>
          {Object.keys(assignments).length === 0 ? <None /> : (
            <div className="grid gap-2 sm:grid-cols-2">
              {Object.entries(assignments).sort(([a], [b]) => (a === 'Unassigned' ? 1 : b === 'Unassigned' ? -1 : a.localeCompare(b))).map(([who, ts]) => (
                <Card key={who} className="p-3">
                  <div className="mb-1.5 flex items-center gap-2 text-sm font-medium">{who !== 'Unassigned' && <Avatar name={who} />}{who}<Badge variant="secondary">{ts.length}</Badge></div>
                  <ul className="ml-4 list-disc text-sm text-muted-foreground">{ts.map((t) => <li key={t.id}>{t.title}</li>)}</ul>
                </Card>
              ))}
            </div>
          )}
        </Section>

        <Section n={10} title="Deadlines & important dates" icon={CalendarClock} count={deadlines.length}>
          {deadlines.length === 0 ? <None text="No deadlines mentioned." /> : (
            <Card className="divide-y">
              {deadlines.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                  <span className="truncate">{t.title}</span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                    “{t.due_raw_text}” → <Badge variant={t.due_needs_confirmation ? 'warning' : 'secondary'}>{t.due_date ? fmtDate(t.due_date) : 'to confirm'}</Badge>
                  </span>
                </div>
              ))}
            </Card>
          )}
        </Section>

        <Section n={11} title="Questions & answers" icon={CircleHelp} count={answered.length}>
          <div className="space-y-2">{answered.map((q) => card(q, q.asked_by ? <span className="text-xs text-muted-foreground">asked by {q.asked_by}</span> : null))}{!answered.length && <None text="No answered questions." />}</div>
        </Section>

        <Section n={12} title="Pending decisions" count={pending.length}>
          <div className="space-y-2">{pending.map((p) => card(p, <StatusPill value={'finality' in p ? p.finality : p.status} />))}{!pending.length && <None text="Nothing waiting for approval." />}</div>
        </Section>

        <Section n={13} title="Follow-up topics" count={followUps.length}>
          <div className="space-y-2">{followUps.map((f) => card(f, <Badge variant="outline">{f.type === 'question' ? 'open question' : 'open issue'}</Badge>))}{!followUps.length && <None />}</div>
        </Section>

        <Section n={14} title="References & timestamps" count={allRefs.length}>
          {allRefs.length === 0 ? <None /> : (
            <Card className="divide-y text-xs">
              {allRefs.map(({ e, i }, k) => (
                <button key={k} type="button" onClick={() => onJump(e)} className="flex w-full items-start gap-3 px-4 py-2 text-left hover:bg-accent cursor-pointer">
                  <span className="w-14 shrink-0 font-mono text-primary">{e.ref}</span>
                  <span className="min-w-0 flex-1"><span className="font-medium">{e.speaker}:</span> <span className="italic text-muted-foreground">“{e.quote}”</span></span>
                  <Badge variant="outline" className="shrink-0">{i.type.replace('_', ' ')}</Badge>
                </button>
              ))}
            </Card>
          )}
        </Section>
      </div>

      <nav className="sticky top-4 hidden h-fit space-y-0.5 text-xs xl:block">
        {['Overview', 'Summary', 'Discussion', 'Decisions', 'Ideas', 'Features', 'Problems', 'Tasks', 'Assignments', 'Deadlines', 'Q&A', 'Pending', 'Follow-ups', 'References'].map((t, i) => (
          <a key={t} href={`#s${i + 1}`} className="block rounded px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground">{i + 1}. {t}</a>
        ))}
        <label className="mt-3 flex items-center gap-2 px-2 text-muted-foreground">
          <input type="checkbox" checked={showRejected} onChange={(e) => setShowRejected(e.target.checked)} /> Show rejected
        </label>
      </nav>
    </div>
  )
}
