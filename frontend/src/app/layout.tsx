import { useQueryClient } from '@tanstack/react-query'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import {
  AudioLines, BookOpen, Bot, CheckSquare, ChevronsUpDown, FolderKanban, House, LogOut, Menu, Mic, Monitor, Moon, Plus, Settings, Sun, Users, X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Avatar, Button, Spinner } from '@/components/ui/core'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/overlay'
import { api, ApiError } from '@/lib/api'
import { useMe, useOverview, useWorkspaces } from '@/lib/queries'
import { useApp } from '@/lib/store'
import { cn } from '@/lib/utils'

function FullPageSpinner() {
  return <div className="flex h-dvh items-center justify-center"><Spinner className="size-6" /></div>
}

/** Requires a session; makes sure a valid workspace is selected. */
export function AuthGate() {
  const me = useMe()
  const wss = useWorkspaces(me.isSuccess)
  const { workspaceId, setWorkspace } = useApp()
  const loc = useLocation()

  useEffect(() => {
    if (!wss.data) return
    if (!wss.data.some((w) => w.id === workspaceId)) setWorkspace(wss.data[0]?.id ?? null)
  }, [wss.data, workspaceId, setWorkspace])

  if (me.isLoading || (me.isSuccess && wss.isLoading)) return <FullPageSpinner />
  if (me.error instanceof ApiError && me.error.status === 401) return <Navigate to="/login" replace state={{ from: loc.pathname }} />
  if (me.error) return <div className="p-8 text-sm text-destructive">Cannot reach the API: {me.error.message}</div>
  if (wss.data && wss.data.length === 0 && loc.pathname !== '/onboarding') return <Navigate to="/onboarding" replace />
  if (wss.data && wss.data.length > 0 && !wss.data.some((w) => w.id === workspaceId) && loc.pathname !== '/onboarding') return <FullPageSpinner />
  return <Outlet />
}

type NavItem = { to: string; label: string; icon: React.ComponentType<{ className?: string }>; end?: boolean }
const NAV: NavItem[][] = [
  [
    { to: '/', label: 'Overview', icon: House, end: true },
    { to: '/meetings', label: 'Meetings', icon: Mic },
    { to: '/tasks', label: 'Tasks', icon: CheckSquare },
  ],
  [
    { to: '/projects', label: 'Projects', icon: FolderKanban },
    { to: '/knowledge', label: 'Search meetings', icon: BookOpen },
  ],
  [
    { to: '/team', label: 'Team', icon: Users },
    { to: '/settings', label: 'Settings', icon: Settings },
  ],
]

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const me = useMe()
  const wss = useWorkspaces()
  const overview = useOverview()
  const { workspaceId, setWorkspace, theme, setTheme } = useApp()
  const current = wss.data?.find((w) => w.id === workspaceId)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const toReview = overview.data?.needs_review.reduce((n, r) => n + r.pending, 0) ?? 0

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined)
    qc.clear()
    navigate('/login')
  }

  return (
    <div className="flex h-full flex-col">
      <div className={cn('px-3 pt-3', onNavigate && 'pr-12')}>
        <DropdownMenu>
          <DropdownMenuTrigger className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <AudioLines className="size-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold leading-tight">{current?.name}</div>
              <div className="text-xs capitalize text-muted-foreground">{current?.role}</div>
            </div>
            <ChevronsUpDown className="size-4 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-60">
            <DropdownMenuLabel>Switch workspace</DropdownMenuLabel>
            {wss.data?.map((w) => (
              <DropdownMenuItem key={w.id} onSelect={() => { setWorkspace(w.id); navigate('/'); onNavigate?.() }}>
                <span className={cn('truncate', w.id === workspaceId && 'font-semibold')}>{w.name}</span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigate('/onboarding')}><Plus /> New workspace</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="grid grid-cols-[1fr_auto] gap-1.5 px-3 pb-2 pt-3">
        <Button asChild className="justify-start"><Link to="/meetings/new" onClick={onNavigate}><Plus /> New meeting</Link></Button>
        <Button asChild variant="outline" size="icon" aria-label="Send the notetaker to a call" title="Send the notetaker to a call">
          <Link to="/meetings?send=1" onClick={onNavigate}><Bot /></Link>
        </Button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-2 scrollbar-thin" aria-label="Main">
        {NAV.map((group, gi) => (
          <div key={gi} className={cn('space-y-px', gi > 0 && 'mt-4 border-t border-foreground/8 pt-4')}>
            {group.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to} to={to} end={end} onClick={onNavigate}
                className={({ isActive }) => cn(
                  'group relative flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isActive && 'bg-card text-foreground shadow-[0_1px_0_rgb(0_0_0/0.04)] before:absolute before:inset-y-1.5 before:-left-3 before:w-[3px] before:rounded-r-full before:bg-primary',
                )}
              >
                <Icon className="size-4" />
                <span className="flex-1">{label}</span>
                {to === '/' && toReview > 0 && (
                  <span className="rounded-[5px] bg-mark/70 px-1.5 text-xs font-semibold tabular-nums text-foreground dark:bg-mark/30" title={`${toReview} items to review`}>{toReview}</span>
                )}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      <div className="border-t border-foreground/8 p-3">
        <DropdownMenu>
          <DropdownMenuTrigger className="flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer">
            <Avatar name={me.data?.name ?? '?'} className="size-7" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold leading-tight">{me.data?.name}</div>
              <div className="truncate text-xs text-muted-foreground">{me.data?.email}</div>
            </div>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top" className="w-56">
            <DropdownMenuLabel>Theme</DropdownMenuLabel>
            {([['light', Sun, 'Light'], ['dark', Moon, 'Dark'], ['system', Monitor, 'Match system']] as const).map(([v, Icon, l]) => (
              <DropdownMenuItem key={v} onSelect={() => setTheme(v)}>
                <Icon /> <span className={cn(theme === v && 'font-semibold')}>{l}</span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={logout}><LogOut /> Sign out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}

export function AppLayout() {
  const [menu, setMenu] = useState(false)
  const loc = useLocation()
  useEffect(() => setMenu(false), [loc.pathname])

  return (
    <div className="flex h-dvh overflow-hidden bg-sidebar">
      <aside className="hidden w-64 shrink-0 bg-sidebar lg:block">
        <Sidebar />
      </aside>

      <DialogPrimitive.Root open={menu} onOpenChange={setMenu}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#0c1411]/45 lg:hidden" />
          <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 w-[min(18rem,85vw)] bg-sidebar shadow-xl focus:outline-none lg:hidden">
            <DialogPrimitive.Title className="sr-only">Navigation</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">Workspace navigation</DialogPrimitive.Description>
            <DialogPrimitive.Close className="absolute right-2.5 top-[18px] rounded-md p-1.5 text-muted-foreground hover:bg-accent" aria-label="Close menu"><X className="size-4" /></DialogPrimitive.Close>
            <Sidebar onNavigate={() => setMenu(false)} />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-sidebar px-3 lg:hidden">
          <Button variant="ghost" size="icon" onClick={() => setMenu(true)} aria-label="Open menu"><Menu /></Button>
          <Link to="/" className="flex items-center gap-2 font-semibold"><AudioLines className="size-4 text-primary" /> Meeting Copilot</Link>
          <Button asChild size="sm" className="ml-auto"><Link to="/meetings/new"><Plus /> New</Link></Button>
        </header>
        <main className="min-w-0 flex-1 overflow-y-auto bg-background scrollbar-thin lg:rounded-tl-2xl lg:border-l lg:border-t lg:mt-2">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

export function Page({ title, description, actions, children, wide }: {
  title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; wide?: boolean
}) {
  return (
    <div className={cn('mx-auto px-4 pb-16 pt-6 sm:px-8 sm:pt-9', wide ? 'max-w-[1600px]' : 'max-w-6xl')}>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 max-w-2xl">
          <h1 className="text-[26px] font-bold leading-tight tracking-[-0.02em] sm:text-[30px]">{title}</h1>
          {description && <div className="mt-1.5 text-[15px] text-muted-foreground">{description}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  )
}
