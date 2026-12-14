import { CircleCheckBig, Target } from 'lucide-react'
import { useState } from 'react'
import { EvidenceList, PriorityBadge } from '@/components/items'
import { Badge } from '@/components/ui/core'
import type { AnyItem, EvidenceItem, Feature, Meeting, MeetingItems } from '@/lib/types'
import { fmtDate, fmtTs } from '@/lib/utils'
import { TaskList } from './DraftTasks'
import { typeLabel } from '@/lib/review'
import { DomainStatus, ItemCard } from './ItemCard'

function Section({ id, title, count, children }: { id: string; title: string; count?: number; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-40 border-t border-border pt-6 first:border-t-0 first:pt-0">
      <h2 id={`${id}-h`} className="mb-4 flex items-baseline gap-2.5 text-[20px] font-semibold leading-tight tracking-[-0.015em]">
        {title}
        {count !== undefined && <span className="text-sm font-medium tabular-nums text-muted-foreground">{count}</span>}
      </h2>
      {children}
    </section>
  )
}

/**
 * The meeting as minutes: what was decided, built, blocked and promised, each with the words it came from.
 * Reviewing happens in the Review tab; here anything still pending carries a "To review" link back to it.
 */
export function ReportView({ items, onJump, onReview, left, reviewable }: {
  meeting: Meeting; items: MeetingItems; onJump: (e: EvidenceItem) => void; onReview: (id: string) => void; left: number; reviewable: number
}) {
  const [showRejected, setShowRejected] = useState(false)
  const keep = <T extends { review_status: string }>(xs: T[]) => (showRejected ? xs : xs.filter((x) => x.review_status !== 'rejected'))

  const points = keep(items.key_points)
  const decisions = [...keep(items.decisions)].sort((a, b) => Number(a.finality !== 'final') - Number(b.finality !== 'final'))
  const ideas = keep(items.ideas)
  const features = keep(items.features)
  const issues = keep(items.issues)
  const tasks = keep(items.tasks)
  const questions = [...keep(items.questions)].sort((a, b) => Number(a.answered) - Number(b.answered))
  const byModule = features.reduce<Record<string, Feature[]>>((acc, f) => ((acc[f.module || 'General'] ??= []).push(f), acc), {})
  const deadlines = tasks.filter((t) => t.due_date || t.due_raw_text).sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9'))
  // One row per quote, listing every item it supports, instead of repeating the quote per item.
  const refs = new Map<string, { e: EvidenceItem; types: Set<string> }>()
  for (const i of [...points, ...decisions, ...ideas, ...features, ...issues, ...questions] as AnyItem[])
    for (const e of i.evidence) (refs.get(e.segment_id) ?? refs.set(e.segment_id, { e, types: new Set() }).get(e.segment_id)!).types.add(typeLabel(i.type))
  const references = [...refs.values()].sort((a, b) => a.e.start_ms - b.e.start_ms)
  const s = items.summary
  const reviewed = reviewable - left
  const card = (i: AnyItem, meta?: React.ReactNode, extra?: React.ReactNode) =>
    <ItemCard key={i.id} item={i} onJump={onJump} meta={meta} mode="read" onReview={onReview}>{extra}</ItemCard>

  const sections: { id: string; title: string; count?: number; body: React.ReactNode }[] = [
    { id: 'summary', title: 'Summary', body: s ? (
      <div className="max-w-[72ch] space-y-5">
        <p dir="auto" className="text-[16px] leading-[1.7]">{s.executive_summary}</p>
        {(s.objectives.length > 0 || s.outcomes.length > 0) && (
          <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            {s.objectives.length > 0 && <div><h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Target className="size-4 text-primary" />Objectives</h3><ul className="list-disc space-y-1.5 pl-4 text-sm text-muted-foreground marker:text-primary">{s.objectives.map((o) => <li key={o} dir="auto">{o}</li>)}</ul></div>}
            {s.outcomes.length > 0 && <div><h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><CircleCheckBig className="size-4 text-primary" />Outcomes</h3><ul className="list-disc space-y-1.5 pl-4 text-sm text-muted-foreground marker:text-primary">{s.outcomes.map((o) => <li key={o} dir="auto">{o}</li>)}</ul></div>}
          </div>
        )}
        {s.overall_status && <p className="text-sm"><span className="font-semibold">Where things stand:</span> <span className="text-muted-foreground">{s.overall_status}</span></p>}
        <EvidenceList evidence={s.evidence} onJump={onJump} compact />
      </div>
    ) : <p className="text-sm text-muted-foreground">No summary was generated for this meeting.</p> },
    { id: 'decisions', title: 'Decisions', count: decisions.length, body: <div className="space-y-3">{decisions.map((d) => card(d, <DomainStatus value={d.finality} />, d.reasoning && <p className="mt-1.5 text-sm"><span className="font-semibold">Why:</span> <span className="text-muted-foreground">{d.reasoning}</span></p>))}</div> },
    { id: 'tasks', title: 'Tasks', count: tasks.length, body: <TaskList tasks={tasks} onReview={onReview} /> },
    { id: 'features', title: 'Features & requirements', count: features.length, body: (
      <div className="space-y-5">
        {Object.entries(byModule).map(([mod, fs]) => (
          <div key={mod}>
            <h3 className="mb-2 text-sm font-semibold text-primary">{mod}</h3>
            <div className="space-y-3">
              {fs.map((f) => card(f, <><DomainStatus value={f.status} /><Badge variant="outline">{f.kind}</Badge></>, (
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
    ) },
    { id: 'problems', title: 'Problems & blockers', count: issues.length, body: <div className="space-y-3">{issues.map((i) => card(i, <><DomainStatus value={i.status} /><Badge variant="outline">{i.kind}</Badge>{i.severity && <PriorityBadge priority={i.severity} />}</>, i.suggested_solution && <p className="mt-1.5 text-sm"><span className="font-semibold">Suggested fix:</span> <span className="text-muted-foreground">{i.suggested_solution}</span></p>))}</div> },
    { id: 'deadlines', title: 'Deadlines', count: deadlines.length, body: (
      <ul className="divide-y overflow-hidden rounded-lg border bg-card">
        {deadlines.map((t) => (
          <li key={t.id} className="grid gap-1 px-4 py-3 text-sm sm:grid-cols-[1fr_auto] sm:items-center sm:gap-4">
            <span dir="auto" className="font-medium">{t.title}</span>
            <span className="flex items-center gap-2 text-muted-foreground">
              {t.due_raw_text && <span dir="auto" className="speech italic">“{t.due_raw_text}”</span>}
              <span aria-hidden>→</span>
              <Badge variant={t.due_needs_confirmation ? 'warning' : 'secondary'}>{t.due_date ? fmtDate(t.due_date) : 'Date to confirm'}</Badge>
            </span>
          </li>
        ))}
      </ul>
    ) },
    { id: 'discussion', title: 'Discussion', count: points.length, body: <div className="space-y-3">{points.map((k) => card(k, <Badge variant="outline" className="capitalize">{k.category}</Badge>))}</div> },
    { id: 'ideas', title: 'Ideas', count: ideas.length, body: <div className="space-y-3">{ideas.map((i) => card(i, <DomainStatus value={i.status} />, i.suggested_by && <p className="mt-1.5 text-sm text-muted-foreground">Suggested by {i.suggested_by}</p>))}</div> },
    { id: 'questions', title: 'Questions', count: questions.length, body: <div className="space-y-3">{questions.map((q) => card(q, <Badge variant="outline">{q.answered ? 'Answered' : 'Still open'}</Badge>, q.asked_by && <p className="mt-1.5 text-xs text-muted-foreground">Asked by {q.asked_by}</p>))}</div> },
    { id: 'references', title: 'Every quote, in order', count: references.length, body: (
      <ol className="divide-y overflow-hidden rounded-lg border bg-card">
        {references.map(({ e, types }) => (
          <li key={e.segment_id}>
            <button type="button" onClick={() => onJump(e)} className="grid w-full grid-cols-[3.5rem_1fr] items-baseline gap-3 px-4 py-2.5 text-left hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:grid-cols-[3.5rem_1fr_auto] cursor-pointer">
              <span className="timecode w-fit rounded-[3px] border border-border bg-card px-1.5 py-px text-xs text-primary">{fmtTs(e.start_ms)}</span>
              <span className="min-w-0 text-sm"><span className="mr-1.5 text-xs font-semibold text-muted-foreground">{e.speaker}</span><span dir="auto" className="speech italic">{e.quote}</span></span>
              <span className="col-start-2 flex flex-wrap gap-1 sm:col-start-auto">{[...types].map((t) => <Badge key={t} variant="outline">{t}</Badge>)}</span>
            </button>
          </li>
        ))}
      </ol>
    ) },
  ]
  const shown = sections.filter((x) => x.count === undefined || x.count > 0)

  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_240px]">
      <div className="min-w-0 space-y-8">
        {shown.map((x) => <Section key={x.id} id={x.id} title={x.title} count={x.count}>{x.body}</Section>)}
      </div>
      <aside className="sticky top-40 hidden h-fit space-y-5 xl:block">
        <nav className="text-sm" aria-label="Report sections">
          <p className="mb-2 px-2 font-semibold">In this report</p>
          <ul className="space-y-px">
            {shown.map((x) => (
              <li key={x.id}>
                <a href={`#${x.id}`} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {x.title}{x.count !== undefined && <span className="ml-auto text-xs font-semibold tabular-nums">{x.count}</span>}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="border-t pt-4 text-sm">
          <div className="flex items-center justify-between font-semibold"><span>Checked</span><span className="tabular-nums text-primary">{reviewed} of {reviewable}</span></div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${reviewable ? (reviewed / reviewable) * 100 : 100}%` }} /></div>
          {left > 0 && <button type="button" onClick={() => onReview('')} className="mt-2 text-xs font-semibold text-mark-foreground hover:underline cursor-pointer">{left} left to review</button>}
          <label className="mt-4 flex cursor-pointer items-center gap-2 border-t pt-3 text-muted-foreground">
            <input type="checkbox" className="accent-[var(--primary)]" checked={showRejected} onChange={(e) => setShowRejected(e.target.checked)} /> Show rejected items
          </label>
        </div>
      </aside>
    </div>
  )
}
