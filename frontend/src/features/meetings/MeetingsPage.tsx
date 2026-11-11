import { Mic, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Page } from '@/app/layout'
import { MeetingStatusBadge } from '@/components/items'
import { Badge, Button, Card, EmptyState, ErrorBox, Input, NativeSelect, Skeleton } from '@/components/ui/core'
import { useMeetings, useProjects } from '@/lib/queries'
import { fmtDate, fmtDuration } from '@/lib/utils'

export function MeetingsPage() {
  const meetings = useMeetings()
  const projects = useProjects()
  const [q, setQ] = useState('')
  const [project, setProject] = useState('')
  const projectName = (id: string | null) => projects.data?.find((p) => p.id === id)?.name
  const rows = (meetings.data ?? []).filter(
    (m) => (!q || m.title.toLowerCase().includes(q.toLowerCase())) && (!project || m.project_id === project),
  )

  return (
    <Page title="Meetings" description="Every meeting becomes a structured, reviewable report."
      actions={<Button asChild><Link to="/meetings/new"><Plus /> New meeting</Link></Button>}>
      <div className="mb-4 flex gap-2">
        <Input placeholder="Filter by title…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
        <NativeSelect value={project} onChange={(e) => setProject(e.target.value)} className="max-w-48">
          <option value="">All projects</option>
          {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </NativeSelect>
      </div>
      {meetings.error && <ErrorBox error={meetings.error} />}
      {meetings.isLoading && <Skeleton className="h-64" />}
      {meetings.data && rows.length === 0 && (
        <EmptyState icon={Mic} title={meetings.data.length ? 'No meetings match' : 'No meetings yet'}
          description="Create a meeting, then upload a recording, paste a transcript or record live."
          action={<Button asChild size="sm"><Link to="/meetings/new"><Plus /> New meeting</Link></Button>} />
      )}
      {rows.length > 0 && (
        <Card className="overflow-hidden">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Meeting</th>
                <th className="px-4 py-2.5 font-medium">Date</th>
                <th className="px-4 py-2.5 font-medium">Duration</th>
                <th className="px-4 py-2.5 font-medium">Tasks</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((m) => (
                <tr key={m.id} className="hover:bg-accent/50">
                  <td className="px-4 py-3">
                    <Link to={`/meetings/${m.id}`} className="font-medium hover:text-primary">{m.title}</Link>
                    {projectName(m.project_id) && <div className="text-xs text-muted-foreground">{projectName(m.project_id)}</div>}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{fmtDate(m.scheduled_at ?? m.created_at, true)}</td>
                  <td className="px-4 py-3 text-muted-foreground">{fmtDuration(m.duration_s)}</td>
                  <td className="px-4 py-3">{m.task_count || '—'}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <MeetingStatusBadge status={m.status} stage={m.processing_stage} />
                      {m.pending_review > 0 && m.status === 'ready' && <Badge variant="warning">{m.pending_review} to review</Badge>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </Page>
  )
}
