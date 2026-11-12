import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FolderKanban, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Page } from '@/app/layout'
import { Button, Card, EmptyState, Field, Input, Skeleton, Textarea } from '@/components/ui/core'
import { Dialog, DialogContent } from '@/components/ui/overlay'
import { api } from '@/lib/api'
import { onError, useMeetings, useProjects, useTasks, useWs } from '@/lib/queries'

export function ProjectsPage() {
  const projects = useProjects()
  const meetings = useMeetings()
  const tasks = useTasks()
  const [open, setOpen] = useState(false)
  return (
    <Page title="Projects" description="Keep related meetings and tasks together. A project description is given to the AI as background."
      actions={<Button onClick={() => setOpen(true)}><Plus /> New project</Button>}>
      {projects.isLoading && <Skeleton className="h-40" />}
      {projects.data?.length === 0 && (
        <EmptyState icon={FolderKanban} title="Create your first project" description="Then pick it when you set up a meeting, and filter tasks by it on the board."
          action={<Button size="sm" onClick={() => setOpen(true)}><Plus /> New project</Button>} />
      )}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {projects.data?.map((p) => {
          const pm = meetings.data?.filter((m) => m.project_id === p.id) ?? []
          const pt = tasks.data?.filter((t) => t.project_id === p.id) ?? []
          const done = pt.filter((t) => t.status === 'done').length
          return (
            <Card key={p.id} className="flex flex-col p-5">
              <h3 className="text-lg font-bold tracking-[-0.01em]">{p.name}</h3>
              {p.description ? <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{p.description}</p> : <p className="mt-1 text-sm text-muted-foreground/70">No description</p>}
              <div className="mt-auto pt-5">
                {pt.length > 0 && (
                  <div className="mb-2 h-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={done} aria-valuemax={pt.length} aria-label="Tasks done"><div className="h-full bg-primary" style={{ width: `${(done / pt.length) * 100}%` }} /></div>
                )}
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="text-muted-foreground">{pm.length} {pm.length === 1 ? 'meeting' : 'meetings'}</span>
                  <Link to={`/tasks?project=${p.id}`} className="font-semibold text-primary hover:underline">{done} of {pt.length} tasks done</Link>
                </div>
              </div>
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
        <form className="space-y-4 p-5 sm:p-6" onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
          <Field label="Name"><Input required autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Description" hint="Shared with the AI as context for this project's meetings."><Textarea value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={create.isPending}>Create project</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
