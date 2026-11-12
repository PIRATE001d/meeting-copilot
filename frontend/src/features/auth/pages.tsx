import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight, AudioLines, CalendarDays, CheckCheck, Eye, EyeOff, Languages, Link2, Mail, Quote, Radio, ShieldCheck, SquareCheckBig, User } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Button, Field, Input, NativeSelect } from '@/components/ui/core'
import { api } from '@/lib/api'
import { useWorkspaces } from '@/lib/queries'
import { useApp } from '@/lib/store'
import type { Workspace } from '@/lib/types'
import { cn } from '@/lib/utils'

/** The product in one picture: a spoken line, marked, becoming a task with an owner and a date. */
function Hero() {
  return (
    <div className="relative hidden flex-col overflow-hidden bg-[#10302a] p-10 text-[#e6f0eb] lg:flex xl:p-14">
      {/* Ruled-paper grid, like minutes on squared paper. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:32px_32px]" />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[#3a3f1c]/50 to-transparent" />

      <div className="relative flex items-center gap-3">
        <div className="flex size-11 items-center justify-center rounded-lg bg-[#1f5d50] text-white ring-1 ring-white/15"><AudioLines className="size-5" /></div>
        <div>
          <div className="text-xl font-bold tracking-[-0.02em] text-white">Meeting Copilot</div>
          <div className="eyebrow text-[#96d2c2]">Marked-up minutes</div>
        </div>
      </div>

      <figure className="relative my-auto max-w-xl py-12">
        <div className="eyebrow mb-6 inline-flex items-center gap-2 rounded-md border border-white/15 bg-white/[0.04] px-2.5 py-1.5 text-[#e6f0eb]">
          <Radio className="size-3.5 text-[#ff8a7a]" /> Transcript evidence
        </div>
        <div className="flex items-center gap-3 text-sm text-[#b9cdc6]">
          <span className="timecode rounded-[3px] border border-[#96d2c2]/40 bg-[#96d2c2]/10 px-1.5 py-0.5 text-[#96d2c2]">00:23</span>
          <span className="font-semibold text-white">Ahmed</span>
          <span>· Google Meet</span>
        </div>
        <blockquote className="speech mt-3 text-[36px] italic leading-[1.25] text-white xl:text-[42px]">
          “Mohamed, can you handle the{' '}
          <span className="mark mark-draw text-white [--mark:#8a7a1f] [--mark-strength:90%]">authentication API</span>
          {' '}by Friday?”
        </blockquote>
        <p className="eyebrow mt-6 border-l-2 border-[#96d2c2]/40 pl-3 text-[#9fb6ae]">Extracted with an exact citation</p>
        <figcaption className="mt-6 max-w-md rounded-xl border border-white/10 border-l-[3px] border-l-[#ffde64] bg-white/[0.06] p-4 shadow-2xl backdrop-blur">
          <div className="flex items-start gap-3">
            <SquareCheckBig className="mt-0.5 size-5 shrink-0 text-[#ffde64]" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="eyebrow text-[#ffde64]">Draft action item</span>
                <span className="inline-flex items-center gap-1 rounded-md border border-[#89d7a0]/30 bg-[#89d7a0]/10 px-2 py-0.5 text-xs font-semibold text-[#89d7a0]"><CheckCheck className="size-3.5" /> Approved</span>
              </div>
              <div className="mt-1.5 text-[17px] font-semibold text-white">Handle the authentication API</div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[#c7d8d2]">
                <span className="flex items-center gap-1.5"><span className="flex size-5 items-center justify-center rounded-full bg-[#1f5d50] text-[10px] font-bold text-white">M</span>Mohamed</span>
                <span className="flex items-center gap-1.5"><CalendarDays className="size-3.5" />Due Friday</span>
              </div>
              <div className="timecode mt-2 flex items-center gap-1.5 text-xs text-[#96d2c2]"><Quote className="size-3.5" />from the 00:23 mark</div>
            </div>
          </div>
        </figcaption>
      </figure>

      <div className="relative">
        <ul className="flex flex-wrap gap-x-7 gap-y-2 border-t border-white/10 pt-6 text-sm text-[#c7d8d2]">
          <li className="flex items-center gap-2"><Link2 className="size-4 text-[#96d2c2]" />Timestamped quotes</li>
          <li className="flex items-center gap-2"><ShieldCheck className="size-4 text-[#ffde64]" />Human review first</li>
          <li className="flex items-center gap-2"><Languages className="size-4 text-[#96d2c2]" />EN · FR · Darija</li>
        </ul>
        <p className="speech mt-8 max-w-md text-[17px] italic leading-relaxed text-[#9fb6ae]">
          “Every decision and task links back to the moment it was said, so you can check it before it reaches the board.”
        </p>
      </div>
    </div>
  )
}

function Shell({ title, subtitle, tabs, children }: { title: string; subtitle: string; tabs?: 'login' | 'register'; children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-2">
      <Hero />
      <div className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-10 flex items-center gap-2.5 font-semibold lg:hidden">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"><AudioLines className="size-4" /></div>
            Meeting Copilot
          </div>
          {tabs && (
            <nav className="mb-10 flex gap-8 border-b border-border" aria-label="Account">
              {([['login', 'Sign in', '/login'], ['register', 'Create account', '/register']] as const).map(([k, l, to]) => (
                <Link key={k} to={to} aria-current={tabs === k ? 'page' : undefined}
                  className={cn('-mb-px border-b-2 pb-3 text-[17px] font-semibold transition-colors', tabs === k ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>{l}</Link>
              ))}
            </nav>
          )}
          <h1 className="text-[34px] font-bold leading-[1.1] tracking-[-0.03em]">{title}</h1>
          <p className="mb-8 mt-3 text-[15px] leading-relaxed text-muted-foreground">{subtitle}</p>
          {children}
        </div>
      </div>
    </div>
  )
}

/** A text input with a trailing icon (email) or a show/hide toggle (password). */
function IconInput({ icon: Icon, type, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { icon?: React.ComponentType<{ className?: string }> }) {
  const [show, setShow] = useState(false)
  const pw = type === 'password'
  return (
    <div className="relative">
      <Input type={pw && show ? 'text' : type} className="h-11 pr-10 text-[15px]" {...props} />
      {pw ? (
        <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer">
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      ) : Icon && <Icon className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />}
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
    <Shell tabs="login" title="Pick up where your last meeting left off." subtitle="Review pending decisions, check extracted tasks against the transcript, and keep your team in sync.">
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); submit({ email, password }) }}>
        <Field label="Email"><IconInput icon={Mail} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password"><IconInput type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
        <Button type="submit" size="lg" className="h-12 w-full text-base" loading={loading}>Sign in to workspace <ArrowRight /></Button>
        <p className="pt-2 text-center text-sm text-muted-foreground">New here? <Link className="font-semibold text-primary hover:underline" to="/register">Create an account</Link></p>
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
    <Shell tabs="register" title="Create your account" subtitle="Turn what your team says into decisions and tasks you can check.">
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); submit({ name, email, password }) }}>
        <Field label="Name"><IconInput icon={User} required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Email"><IconInput icon={Mail} type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password" hint="At least 8 characters."><IconInput type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
        <Button type="submit" size="lg" className="h-12 w-full text-base" loading={loading}>Create account <ArrowRight /></Button>
        <p className="pt-2 text-center text-sm text-muted-foreground">Already have an account? <Link className="font-semibold text-primary hover:underline" to="/login">Sign in</Link></p>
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
