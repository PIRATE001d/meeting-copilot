import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Page } from '@/app/layout'
import { Badge, Card, EmptyState, ErrorBox, Input, Skeleton } from '@/components/ui/core'
import { DomainStatus } from '@/features/meetings/ItemCard'
import { useSearch } from '@/lib/queries'
import { typeLabel } from '@/lib/review'
import { fmtDate, fmtTs } from '@/lib/utils'

function Highlight({ text, q }: { text: string; q: string }) {
  const words = q.trim().split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (!words.length) return <>{text}</>
  const re = new RegExp(`(${words.join('|')})`, 'gi')
  return <>{text.split(re).map((p, i) => (i % 2 ? <mark key={i} className="mark bg-transparent text-foreground">{p}</mark> : p))}</>
}

export function KnowledgePage() {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const [debounced, setDebounced] = useState(q)
  useEffect(() => {
    const t = setTimeout(() => { setDebounced(q); setParams(q ? { q } : {}, { replace: true }) }, 300)
    return () => clearTimeout(t)
  }, [q, setParams])
  const res = useSearch(debounced)

  return (
    <Page title="Search meetings" description="Find what was said, decided or promised in any meeting, and jump to the moment it happened.">
      <div className="relative mb-8 max-w-3xl">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
        <Input autoFocus aria-label="Search meetings" className="h-13 rounded-xl pl-12 text-[17px]" placeholder="Try “Stripe”, “checkout bug” or a teammate’s name" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {debounced.trim().length < 2 && (
        <div className="max-w-3xl">
          <p className="text-sm text-muted-foreground">Search the words people used, not just titles. For example:</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {['by Friday', 'checkout bug', 'Stripe', 'I’ll take care of it'].map((ex) => (
              <li key={ex}>
                <button type="button" onClick={() => setQ(ex)}
                  className="speech rounded-md border bg-card px-3 py-1.5 text-[15px] italic hover:border-primary/40 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer">
                  “{ex}”
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-muted-foreground">Results come from transcripts and from the decisions, features and tasks extracted from them.</p>
        </div>
      )}
      {res.error && <ErrorBox error={res.error} />}
      {res.isLoading && <Skeleton className="h-64" />}
      {res.data && (
        res.data.items.length === 0 && res.data.segments.length === 0 ? (
          <EmptyState title="Nothing matches that" description="Try fewer words, a synonym, or check how a name is spelled." />
        ) : (
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_380px]">
            <div>
              <h2 className="mb-3 flex items-baseline gap-2 text-[15px] font-semibold">Said in meetings <span className="text-sm font-medium tabular-nums text-muted-foreground">{res.data.segments.length}</span></h2>
              <div className="space-y-2.5">
                {res.data.segments.map((s) => (
                  <Link key={s.segment_id} to={`/meetings/${s.meeting_id}?tab=transcript&at=${s.segment_id}`} className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Card className="p-4 transition-colors hover:border-foreground/25">
                      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm text-muted-foreground">
                        <span className="min-w-0 truncate"><span className="font-semibold text-foreground">{s.meeting_title}</span><span className="ml-2">{fmtDate(s.meeting_date)}</span></span>
                        <span className="timecode text-xs text-primary">{fmtTs(s.start_ms)}</span>
                      </div>
                      <p className="leading-relaxed"><span className="mr-1.5 text-xs font-semibold text-muted-foreground">{s.speaker}</span><span dir="auto" className="speech text-[16px]"><Highlight text={s.text} q={debounced} /></span></p>
                    </Card>
                  </Link>
                ))}
              </div>
            </div>
            <div>
              <h2 className="mb-3 flex items-baseline gap-2 text-[15px] font-semibold">Decisions, features and tasks <span className="text-sm font-medium tabular-nums text-muted-foreground">{res.data.items.length}</span></h2>
              <div className="space-y-2.5">
                {res.data.items.map((i) => (
                  <Link key={i.id} to={i.type === 'task' ? `/tasks?task=${i.id}` : `/meetings/${i.meeting_id}`} className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Card className="p-4 transition-colors hover:border-foreground/25">
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline">{typeLabel(i.type)}</Badge>
                        {i.status && <DomainStatus value={i.status} />}
                      </div>
                      <p className="mt-2 font-semibold leading-snug"><Highlight text={i.title} q={debounced} /></p>
                      <p className="mt-0.5 text-sm text-muted-foreground">{i.meeting_title}, {fmtDate(i.created_at)}</p>
                    </Card>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        )
      )}
    </Page>
  )
}
