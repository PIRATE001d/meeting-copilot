import { useQueryClient } from '@tanstack/react-query'
import { AudioLines, CheckSquare } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Button, Field, Input, NativeSelect } from '@/components/ui/core'
import { api } from '@/lib/api'
import { useWorkspaces } from '@/lib/queries'
import { useApp } from '@/lib/store'
import type { Workspace } from '@/lib/types'

/** The product in one picture: a spoken line, marked, becoming a task with an owner and a date. */
function Hero() {
  return (
    <div className="relative hidden flex-col justify-between overflow-hidden bg-[#14322b] p-10 text-[#e9f1ed] lg:flex xl:p-14">
      <div className="flex items-center gap-2.5 font-semibold">
        <div className="flex size-8 items-center justify-center rounded-lg bg-[#e9f1ed] text-[#14322b]"><AudioLines className="size-4" /></div>
        Meeting Copilot
      </div>

      <figure className="max-w-lg">
        <div className="flex items-baseline gap-4 text-[#9fc3b6]">
          <span className="timecode text-sm">00:23</span>
          <span className="text-sm font-semibold">Ahmed</span>
        </div>
        <blockquote className="speech mt-2 text-[34px] leading-[1.3] text-white xl:text-[40px]">
          “Mohamed, can you handle the{' '}
          <span className="mark mark-draw text-[#14322b] [--mark-strength:92%]">authentication API</span>
          {' '}by Friday?”
        </blockquote>
        <figcaption className="mt-8 flex max-w-sm items-start gap-3 rounded-xl bg-white/[0.07] p-4 ring-1 ring-white/10">
          <CheckSquare className="mt-0.5 size-5 shrink-0 text-[#f6d55c]" />
          <span className="min-w-0 text-sm">
            <span className="block font-semibold text-white">Handle the authentication API</span>
            <span className="mt-1 block text-[#9fc3b6]">Mohamed, due Friday, from the 00:23 mark</span>
          </span>
        </figcaption>
      </figure>

      <p className="max-w-md text-[15px] leading-relaxed text-[#9fc3b6]">
        Every decision and task in your reports links back to the moment it was said, so you can check it before it reaches the board.
      </p>
    </div>
  )
}

function Shell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <Hero />
      <div className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-10 flex items-center gap-2.5 font-semibold lg:hidden">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"><AudioLines className="size-4" /></div>
            Meeting Copilot
          </div>
          <h1 className="text-[28px] font-bold leading-tight tracking-[-0.02em]">{title}</h1>
          <p className="mb-8 mt-2 text-[15px] text-muted-foreground">{subtitle}</p>
          {children}
        </div>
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
    <Shell title="Sign in" subtitle="Pick up where your last meeting left off.">
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); submit({ email, password }) }}>
        <Field label="Email"><Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password"><Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={loading}>Sign in</Button>
        <p className="text-sm text-muted-foreground">New here? <Link className="font-semibold text-primary hover:underline" to="/register">Create an account</Link></p>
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
    <Shell title="Create your account" subtitle="Turn what your team says into decisions and tasks you can check.">
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); submit({ name, email, password }) }}>
        <Field label="Name"><Input required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Email"><Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password" hint="At least 8 characters."><Input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={loading}>Create account</Button>
        <p className="text-sm text-muted-foreground">Already have an account? <Link className="font-semibold text-primary hover:underline" to="/login">Sign in</Link></p>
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
      <form className="space-y-5" onSubmit={async (e) => {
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
        {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={loading}>Create workspace</Button>
        {!!wss.data?.length && <Button type="button" variant="ghost" className="w-full" onClick={() => navigate('/')}>Cancel</Button>}
      </form>
    </Shell>
  )
}
