import { useMutation } from '@tanstack/react-query'
import { Pencil, Plus, Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Page } from '@/app/layout'
import { ConfirmDialog } from '@/components/ui/confirm'
import { Avatar, Badge, Button, Card, ErrorBox, Field, Input, NativeSelect, Skeleton } from '@/components/ui/core'
import { Dialog, DialogContent } from '@/components/ui/overlay'
import { api } from '@/lib/api'
import { onError, useInvalidate, useMembers, useWorkspaces, useWs } from '@/lib/queries'
import type { Member, Role } from '@/lib/types'
import { useQueryClient } from '@tanstack/react-query'

export function TeamPage() {
  const ws = useWs()
  const me = useWorkspaces().data?.find((w) => w.id === ws)
  const members = useMembers()
  const [params] = useSearchParams()
  const [editing, setEditing] = useState<Member | 'new' | null>(params.get('welcome') ? 'new' : null)
  const qc = useQueryClient()
  const [removing, setRemoving] = useState<Member | null>(null)
  const isAdmin = me?.role === 'owner' || me?.role === 'admin'
  const remove = useMutation({
    mutationFn: (id: string) => api(`/workspaces/${ws}/members/${id}`, { method: 'DELETE' }),
    onSuccess: () => { setRemoving(null); qc.invalidateQueries({ queryKey: ['members'] }) },
    onError,
  })

  return (
    <Page title="Team" description="The people in your meetings. Tasks can only go to someone listed here, and nicknames help match the names people actually say."
      actions={isAdmin && <Button onClick={() => setEditing('new')}><Plus /> Add member</Button>}>
      {params.get('welcome') && (
        <Card className="mb-6 border-primary/30 bg-primary/[0.04] p-5 text-sm">
          <p className="text-[15px] font-semibold">Start by adding your teammates</p>
          <p className="mt-0.5 text-muted-foreground">Tasks are only assigned to people listed here. Teammates don't need an account; if you add their email, they're linked when they sign up.</p>
        </Card>
      )}
      {members.error && <ErrorBox error={members.error} />}
      {members.isLoading && <Skeleton className="h-48" />}
      {members.data && (
        <Card className="divide-y">
          {members.data.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:flex-nowrap sm:px-5">
              <Avatar name={m.display_name} className="size-9 text-xs" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 font-semibold">
                  {m.display_name}
                  {m.id === me?.member_id && <Badge variant="secondary">You</Badge>}
                  {!m.user_id && <Badge variant="outline">No account</Badge>}
                </div>
                <div className="text-sm text-muted-foreground">
                  {m.email ?? 'No email'}{m.aliases.length > 0 && <span className="ml-2">Also called {m.aliases.map((a, i) => <span key={a}>{i > 0 && ', '}<span dir="auto" className="speech italic text-foreground">“{a}”</span></span>)}</span>}
                </div>
              </div>
              <Badge variant="secondary" className="capitalize">{m.role}</Badge>
              {(isAdmin || m.id === me?.member_id) && (
                <Button size="icon-sm" variant="ghost" onClick={() => setEditing(m)} aria-label={`Edit ${m.display_name}`}><Pencil /></Button>
              )}
              {isAdmin && m.id !== me?.member_id && (
                <Button size="icon-sm" variant="ghost" aria-label={`Remove ${m.display_name}`}
                  onClick={() => setRemoving(m)}><Trash2 /></Button>
              )}
            </div>
          ))}
        </Card>
      )}
      {members.data?.length === 1 && !editing && (
        <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground"><Users className="size-4" /> It's just you for now. Add teammates so tasks can be assigned to them.</p>
      )}
      <ConfirmDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)} title={`Remove ${removing?.display_name ?? ''} from the workspace?`}
        description="They lose access to its meetings and tasks. Tasks assigned to them stay on the board, unassigned."
        confirmLabel="Remove member" loading={remove.isPending} onConfirm={() => removing && remove.mutate(removing.id)} />
      {editing && <MemberDialog member={editing === 'new' ? null : editing} canSetRole={isAdmin} onClose={() => setEditing(null)} />}
    </Page>
  )
}

function MemberDialog({ member, canSetRole, onClose }: { member: Member | null; canSetRole: boolean; onClose: () => void }) {
  const ws = useWs()
  const invalidate = useInvalidate()
  const qc = useQueryClient()
  const [name, setName] = useState(member?.display_name ?? '')
  const [email, setEmail] = useState(member?.email ?? '')
  const [role, setRole] = useState<Role>(member?.role ?? 'member')
  const [aliases, setAliases] = useState((member?.aliases ?? []).join(', '))
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        display_name: name, email: email || null, aliases: aliases.split(',').map((a) => a.trim()).filter(Boolean),
      }
      if (canSetRole) body.role = role
      return member
        ? api(`/workspaces/${ws}/members/${member.id}`, { method: 'PATCH', json: body })
        : api(`/workspaces/${ws}/members`, { method: 'POST', json: body })
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['members'] }); qc.invalidateQueries({ queryKey: ['workspaces'] }); invalidate(); onClose() },
    onError,
  })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={member ? `Edit ${member.display_name}` : 'Add team member'}>
        <form className="space-y-4 p-5 sm:p-6" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
          <Field label="Name" hint="As people say it in meetings."><Input required autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Nicknames and spellings" hint="Separate with commas, for example “Mohammed, Med, Mo”.">
            <Input value={aliases} onChange={(e) => setAliases(e.target.value)} />
          </Field>
          <Field label="Email (optional)"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          {canSetRole && (
            <Field label="Role">
              <NativeSelect value={role} onChange={(e) => setRole(e.target.value as Role)}>
                <option value="viewer">Viewer: can read everything</option>
                <option value="member">Member: records meetings, reviews, manages tasks</option>
                <option value="admin">Admin: also manages the team and projects</option>
                <option value="owner">Owner</option>
              </NativeSelect>
            </Field>
          )}
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>{member ? 'Save changes' : 'Add member'}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
