import { BookOpen, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Page } from '@/app/layout'
import { Badge, Card, EmptyState, ErrorBox, Input, Skeleton } from '@/components/ui/core'
import { useSearch } from '@/lib/queries'
import { fmtDate, fmtTs } from '@/lib/utils'

function Highlight({ text, q }: { text: string; q: string }) {
  const words = q.trim().split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (!words.length) return <>{text}</>
  const re = new RegExp(`(${words.join('|')})`, 'gi')
  return <>{text.split(re).map((p, i) => (i % 2 ? <mark key={i} className="rounded bg-primary/20 px-0.5 text-foreground">{p}</mark> : p))}</>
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
    <Page title="Knowledge Base" description="Search everything said and decided across your meetings.">
      <div className="relative mb-6">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input autoFocus className="h-11 pl-10 text-base" placeholder="e.g. authentication, Stripe, dashboard…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {debounced.trim().length < 2 && (
        <EmptyState icon={BookOpen} title="Search your meeting history"
          description="Find when something was decided, who committed to what, and every time a topic came up." />
      )}
      {res.error && <ErrorBox error={res.error} />}
      {res.isLoading && <Skeleton className="h-64" />}
      {res.data && (
        res.data.items.length === 0 && res.data.segments.length === 0 ? (
          <EmptyState title="No results" description="Try different words, or check spelling of names." />
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
            <div>
              <h2 className="mb-2 text-sm font-semibold">In transcripts <Badge variant="secondary">{res.data.segments.length}</Badge></h2>
              <div className="space-y-2">
                {res.data.segments.map((s) => (
                  <Link key={s.segment_id} to={`/meetings/${s.meeting_id}?tab=transcript`}>
                    <Card className="p-3 hover:border-primary/40">
                      <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                        <span><span className="font-medium text-foreground">{s.meeting_title}</span> · {fmtDate(s.meeting_date)}</span>
                        <span className="font-mono">{fmtTs(s.start_ms)}</span>
                      </div>
                      <p className="text-sm"><span className="font-medium">{s.speaker}:</span> <Highlight text={s.text} q={debounced} /></p>
                    </Card>
                  </Link>
                ))}
              </div>
            </div>
            <div>
              <h2 className="mb-2 text-sm font-semibold">Decisions, features & tasks <Badge variant="secondary">{res.data.items.length}</Badge></h2>
              <div className="space-y-2">
                {res.data.items.map((i) => (
                  <Link key={i.id} to={i.type === 'task' ? `/tasks?task=${i.id}` : `/meetings/${i.meeting_id}`}>
                    <Card className="p-3 hover:border-primary/40">
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="capitalize">{i.type.replace('_', ' ')}</Badge>
                        {i.status && <Badge variant="secondary" className="capitalize">{i.status.replace('_', ' ')}</Badge>}
                      </div>
                      <p className="mt-1.5 text-sm font-medium"><Highlight text={i.title} q={debounced} /></p>
                      <p className="text-xs text-muted-foreground">{i.meeting_title} · {fmtDate(i.created_at)}</p>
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
