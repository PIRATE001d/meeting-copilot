import { useQueryClient } from '@tanstack/react-query'
import { AudioLines } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Button, Card, Field, Input, NativeSelect } from '@/components/ui/core'
import { api } from '@/lib/api'
import { useWorkspaces } from '@/lib/queries'
import { useApp } from '@/lib/store'
import type { Workspace } from '@/lib/types'

function Shell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground"><AudioLines className="size-5" /></div>
          <span className="text-lg font-semibold">Meeting Copilot</span>
        </div>
        <Card className="p-6">
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="mb-5 mt-1 text-sm text-muted-foreground">{subtitle}</p>
          {children}
        </Card>
      </div>
    </div>
  )
}

function useAuthSubmit(path: string) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const loc = useLocation()
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const submit = async (body: object) => {
    setLoading(true)
    setError(null)
    try {
      await api(path, { method: 'POST', json: body })
      await qc.resetQueries()
      navigate((loc.state as { from?: string } | null)?.from ?? '/', { replace: true })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }
  return { submit, error, loading }
}

export function LoginPage() {
  const { submit, error, loading } = useAuthSubmit('/auth/login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  return (
    <Shell title="Sign in" subtitle="Welcome back. Your meetings are waiting.">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit({ email, password }) }}>
        <Field label="Email"><Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password"><Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="w-full" loading={loading}>Sign in</Button>
        <p className="text-center text-sm text-muted-foreground">No account? <Link className="text-primary hover:underline" to="/register">Create one</Link></p>
      </form>
    </Shell>
  )
}

export function RegisterPage() {
  const { submit, error, loading } = useAuthSubmit('/auth/register')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  return (
    <Shell title="Create your account" subtitle="Turn meetings into decisions and tasks, automatically.">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit({ name, email, password }) }}>
        <Field label="Name"><Input required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Email"><Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password" hint="At least 8 characters."><Input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="w-full" loading={loading}>Create account</Button>
        <p className="text-center text-sm text-muted-foreground">Already have an account? <Link className="text-primary hover:underline" to="/login">Sign in</Link></p>
      </form>
    </Shell>
  )
}

export const TIMEZONES: string[] = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf('timeZone')
  } catch {
    return ['UTC']
  }
})()

export function OnboardingPage() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const setWorkspace = useApp((s) => s.setWorkspace)
  const wss = useWorkspaces()
  const [name, setName] = useState('')
  const [tz, setTz] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <Shell title="Create a workspace" subtitle="A workspace holds your team, projects, meetings and tasks.">
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault()
        setLoading(true)
        try {
          const ws = await api<Workspace>('/workspaces', { method: 'POST', json: { name, timezone: tz } })
          setWorkspace(ws.id)
          await qc.invalidateQueries({ queryKey: ['workspaces'] })
          navigate('/team?welcome=1')
        } catch (err) {
          setError((err as Error).message)
        } finally {
          setLoading(false)
        }
      }}>
        <Field label="Workspace name"><Input required placeholder="Acme product team" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Timezone" hint="Used to turn “tomorrow” or “by Friday” into real dates.">
          <NativeSelect value={tz} onChange={(e) => setTz(e.target.value)}>
            {TIMEZONES.map((t) => <option key={t}>{t}</option>)}
          </NativeSelect>
        </Field>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="w-full" loading={loading}>Create workspace</Button>
        {!!wss.data?.length && <Button type="button" variant="ghost" className="w-full" onClick={() => navigate('/')}>Cancel</Button>}
      </form>
    </Shell>
  )
}
