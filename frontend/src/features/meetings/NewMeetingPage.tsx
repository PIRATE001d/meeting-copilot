import { useMutation } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Page } from '@/app/layout'
import { Avatar, Button, Card, Field, Input, NativeSelect } from '@/components/ui/core'
import { TIMEZONES } from '@/features/auth/pages'
import { api } from '@/lib/api'
import { onError, useMembers, useProjects, useWorkspaces, useWs } from '@/lib/queries'
import type { Meeting } from '@/lib/types'
import { cn } from '@/lib/utils'

const LANGUAGES = [
  ['', 'Auto-detect (mixed languages OK)'], ['en', 'English'], ['fr', 'French'], ['ar', 'Arabic'], ['es', 'Spanish'],
  ['de', 'German'], ['it', 'Italian'], ['pt', 'Portuguese'], ['nl', 'Dutch'], ['tr', 'Turkish'],
] as const

function localNow() {
  const d = new Date()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}

export function NewMeetingPage() {
  const ws = useWs()
  const navigate = useNavigate()
  const members = useMembers()
  const projects = useProjects()
  const workspace = useWorkspaces().data?.find((w) => w.id === ws)
  const [title, setTitle] = useState('')
  const [projectId, setProjectId] = useState('')
  const [when, setWhen] = useState(localNow())
  const [tz, setTz] = useState<string>('')
  const [lang, setLang] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [guests, setGuests] = useState<string[]>([])
  const [guest, setGuest] = useState('')
  const timezone = tz || workspace?.timezone || 'UTC'

  const create = useMutation({
    mutationFn: () => {
      const memberParts = (members.data ?? []).filter((m) => selected.includes(m.id))
        .map((m) => ({ display_name: m.display_name, member_id: m.id, aliases: m.aliases }))
      return api<Meeting>(`/workspaces/${ws}/meetings`, {
        method: 'POST',
        json: {
          title, project_id: projectId || null, timezone, language_hint: lang || null,
          // the picker shows the browser's local time; send it as an absolute instant
          scheduled_at: when ? new Date(when).toISOString() : null,
          participants: [...memberParts, ...guests.map((g) => ({ display_name: g }))],
        },
      })
    },
    onSuccess: (m) => navigate(`/meetings/${m.id}`),
    onError,
  })

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  const addGuest = () => {
    const g = guest.trim()
    if (g && !guests.includes(g)) setGuests([...guests, g])
    setGuest('')
  }

  return (
    <Page title="New meeting" description="Add who's attending so the AI can match speakers and assignees to real people.">
      <form className="grid gap-6 lg:grid-cols-[1fr_340px]" onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
        <Card className="space-y-4 p-5">
          <Field label="Title"><Input required autoFocus placeholder="Sprint planning — authentication" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Project">
              <NativeSelect value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">No project</option>
                {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Language" hint="Leave on auto-detect if people switch languages.">
              <NativeSelect value={lang} onChange={(e) => setLang(e.target.value)}>
                {LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Date & time" hint="Relative deadlines (“tomorrow”, “by Friday”) are computed from this.">
              <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
            </Field>
            <Field label="Meeting timezone">
              <NativeSelect value={timezone} onChange={(e) => setTz(e.target.value)}>
                {TIMEZONES.map((t) => <option key={t}>{t}</option>)}
              </NativeSelect>
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => navigate(-1)}>Cancel</Button>
            <Button type="submit" loading={create.isPending}>Create meeting</Button>
          </div>
        </Card>

        <Card className="p-5">
          <h3 className="text-sm font-semibold">Participants</h3>
          <p className="mb-3 mt-0.5 text-xs text-muted-foreground">Team members can receive tasks. Guests are recognized as speakers only.</p>
          <div className="space-y-1">
            {members.data?.map((m) => (
              <button type="button" key={m.id} onClick={() => toggle(m.id)}
                className={cn('flex w-full items-center gap-2.5 rounded-md border px-2.5 py-1.5 text-left text-sm cursor-pointer',
                  selected.includes(m.id) ? 'border-primary bg-primary/5' : 'border-transparent hover:bg-accent')}>
                <Avatar name={m.display_name} />
                <span className="flex-1 truncate">{m.display_name}</span>
                <input type="checkbox" readOnly checked={selected.includes(m.id)} className="accent-[var(--primary)]" tabIndex={-1} />
              </button>
            ))}
          </div>
          {guests.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {guests.map((g) => (
                <span key={g} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs">
                  {g} <button type="button" onClick={() => setGuests(guests.filter((x) => x !== g))} aria-label={`Remove ${g}`}><X className="size-3" /></button>
                </span>
              ))}
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <Input placeholder="Add a guest" value={guest} onChange={(e) => setGuest(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addGuest() } }} />
            <Button type="button" variant="outline" size="icon" onClick={addGuest} aria-label="Add guest"><Plus /></Button>
          </div>
        </Card>
      </form>
    </Page>
  )
}
