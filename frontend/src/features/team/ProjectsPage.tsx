import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FolderKanban, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Page } from '@/app/layout'
import { Badge, Button, Card, EmptyState, Field, Input, Skeleton, Textarea } from '@/components/ui/core'
import { Dialog, DialogContent } from '@/components/ui/overlay'
import { api } from '@/lib/api'
import { onError, useMeetings, useProjects, useTasks, useWs } from '@/lib/queries'

export function ProjectsPage() {
  const projects = useProjects()
  const meetings = useMeetings()
  const tasks = useTasks()
  const [open, setOpen] = useState(false)
  return (
    <Page title="Projects" description="Group meetings and tasks by project."
      actions={<Button onClick={() => setOpen(true)}><Plus /> New project</Button>}>
      {projects.isLoading && <Skeleton className="h-40" />}
      {projects.data?.length === 0 && (
        <EmptyState icon={FolderKanban} title="No projects yet" description="Projects keep related meetings and tasks together."
          action={<Button size="sm" onClick={() => setOpen(true)}><Plus /> New project</Button>} />
      )}
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {projects.data?.map((p) => {
          const pm = meetings.data?.filter((m) => m.project_id === p.id) ?? []
          const pt = tasks.data?.filter((t) => t.project_id === p.id) ?? []
          const done = pt.filter((t) => t.status === 'done').length
          return (
            <Card key={p.id} className="p-4">
              <h3 className="font-medium">{p.name}</h3>
              {p.description && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{p.description}</p>}
              <div className="mt-3 flex gap-2">
                <Badge variant="secondary">{pm.length} meetings</Badge>
                <Link to={`/tasks?project=${p.id}`}><Badge variant="secondary">{done}/{pt.length} tasks done</Badge></Link>
              </div>
              {pt.length > 0 && (
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full bg-success" style={{ width: `${(done / pt.length) * 100}%` }} /></div>
              )}
            </Card>
          )
        })}
      </div>
      {open && <NewProject onClose={() => setOpen(false)} />}
    </Page>
  )
}

function NewProject({ onClose }: { onClose: () => void }) {
  const ws = useWs()
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const create = useMutation({
    mutationFn: () => api(`/workspaces/${ws}/projects`, { method: 'POST', json: { name, description } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['projects'] }); onClose() },
    onError,
  })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="New project">
        <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
          <Field label="Name"><Input required autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Description" hint="Shared with the AI as context for this project's meetings."><Textarea value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={create.isPending}>Create</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
