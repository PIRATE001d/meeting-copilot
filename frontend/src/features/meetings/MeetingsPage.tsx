import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Bot, Mic, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Page } from '@/app/layout'
import { MeetingStatusBadge } from '@/components/items'
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Input, NativeSelect, Skeleton } from '@/components/ui/core'
import { Dialog, DialogContent } from '@/components/ui/overlay'
import { api } from '@/lib/api'
import { onError, useWs } from '@/lib/queries'
import type { Meeting } from '@/lib/types'
import { BotBadge, DEFAULT_BOT_NAME, MEET_RE } from './NotetakerBot'
import { useMeetings, useProjects } from '@/lib/queries'
import { fmtDate, fmtDuration } from '@/lib/utils'

export function MeetingsPage() {
  const meetings = useMeetings()
  const projects = useProjects()
  const [q, setQ] = useState('')
  const [project, setProject] = useState('')
  const [sending, setSending] = useState(false)
  const projectName = (id: string | null) => projects.data?.find((p) => p.id === id)?.name
  const rows = (meetings.data ?? []).filter(
    (m) => (!q || m.title.toLowerCase().includes(q.toLowerCase())) && (!project || m.project_id === project),
  )

  return (
    <Page title="Meetings" description="Every meeting becomes a structured, reviewable report."
      actions={<>
        <Button variant="outline" asChild><Link to="/meetings/new"><Plus /> New meeting</Link></Button>
        <Button onClick={() => setSending(true)}><Bot /> Send notetaker</Button>
      </>}>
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
                      {m.bot_status && ['queued', 'launching', 'joining', 'waiting_admission', 'in_call'].includes(m.bot_status)
                        ? <BotBadge status={m.bot_status} />
                        : <MeetingStatusBadge status={m.status} stage={m.processing_stage} />}
                      {m.pending_review > 0 && m.status === 'ready' && <Badge variant="warning">{m.pending_review} to review</Badge>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {sending && <SendNotetakerDialog onClose={() => setSending(false)} />}
    </Page>
  )
}

/** Paste a Meet link → creates the meeting and sends the bot in one step. */
function SendNotetakerDialog({ onClose }: { onClose: () => void }) {
  const ws = useWs()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const valid = MEET_RE.test(url.trim())
  const go = useMutation({
    mutationFn: async () => {
      const m = await api<Meeting>(`/workspaces/${ws}/meetings`, {
        method: 'POST',
        json: { title: title.trim() || `Meeting ${new Date().toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`, scheduled_at: new Date().toISOString() },
      })
      await api(`/workspaces/${ws}/meetings/${m.id}/bot`, { method: 'POST', json: { meet_url: url.trim() } })
      return m
    },
    onSuccess: (m) => { qc.invalidateQueries({ queryKey: ['meetings'] }); navigate(`/meetings/${m.id}`) },
    onError,
  })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Send the notetaker to a call" description={`“${DEFAULT_BOT_NAME}” joins your Google Meet, takes notes and leaves when the call ends.`}>
        <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); go.mutate() }}>
          <Field label="Google Meet link"><Input autoFocus placeholder="https://meet.google.com/abc-defg-hij" value={url} onChange={(e) => setUrl(e.target.value)} /></Field>
          <Field label="Title (optional)" hint="Participants are added automatically from who speaks in the call.">
            <Input placeholder="Weekly product sync" value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!valid} loading={go.isPending}><Bot /> Send notetaker</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
