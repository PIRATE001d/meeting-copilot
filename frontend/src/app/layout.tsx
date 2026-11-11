import { useQueryClient } from '@tanstack/react-query'
import {
  BookOpen, CheckSquare, ChevronsUpDown, FolderKanban, LayoutDashboard, LogOut, Mic, Moon, Plus, Settings, Sun, Users,
} from 'lucide-react'
import { useEffect } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Avatar, Button, Spinner } from '@/components/ui/core'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/overlay'
import { api, ApiError } from '@/lib/api'
import { useMe, useWorkspaces } from '@/lib/queries'
import { useApp } from '@/lib/store'
import { cn } from '@/lib/utils'

function FullPageSpinner() {
  return <div className="flex h-screen items-center justify-center"><Spinner className="size-6" /></div>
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

const NAV = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/meetings', label: 'Meetings', icon: Mic },
  { to: '/tasks', label: 'Tasks', icon: CheckSquare },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/knowledge', label: 'Knowledge Base', icon: BookOpen },
  { to: '/team', label: 'Team', icon: Users },
  { to: '/settings', label: 'Settings', icon: Settings },
]

export function AppLayout() {
  const me = useMe()
  const wss = useWorkspaces()
  const { workspaceId, setWorkspace, theme, setTheme } = useApp()
  const current = wss.data?.find((w) => w.id === workspaceId)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const isDark = document.documentElement.classList.contains('dark')

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined)
    qc.clear()
    navigate('/login')
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <aside className="flex w-60 shrink-0 flex-col border-r bg-card">
        <div className="p-3">
          <DropdownMenu>
            <DropdownMenuTrigger className="flex w-full items-center gap-2.5 rounded-md p-2 text-left hover:bg-accent cursor-pointer">
              <div className="flex size-8 items-center justify-center rounded-md bg-primary text-sm font-bold text-primary-foreground">
                {current?.name[0]?.toUpperCase() ?? 'M'}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{current?.name}</div>
                <div className="text-xs capitalize text-muted-foreground">{current?.role}</div>
              </div>
              <ChevronsUpDown className="size-4 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
              {wss.data?.map((w) => (
                <DropdownMenuItem key={w.id} onSelect={() => { setWorkspace(w.id); navigate('/') }}>
                  <span className={cn('truncate', w.id === workspaceId && 'font-semibold')}>{w.name}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => navigate('/onboarding')}><Plus /> New workspace</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="px-3 pb-2">
          <Button asChild className="w-full justify-start"><Link to="/meetings/new"><Plus /> New meeting</Link></Button>
        </div>
        <nav className="flex-1 space-y-0.5 px-3 py-2">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to} to={to} end={end}
              className={({ isActive }) => cn(
                'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
                isActive && 'bg-accent font-medium text-foreground',
              )}
            >
              <Icon className="size-4" /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t p-3">
          <DropdownMenu>
            <DropdownMenuTrigger className="flex w-full items-center gap-2.5 rounded-md p-1.5 text-left hover:bg-accent cursor-pointer">
              <Avatar name={me.data?.name ?? '?'} className="size-7" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{me.data?.name}</div>
                <div className="truncate text-xs text-muted-foreground">{me.data?.email}</div>
              </div>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52">
              <DropdownMenuItem onSelect={() => setTheme(isDark ? 'light' : 'dark')}>
                {isDark ? <Sun /> : <Moon />} {isDark ? 'Light' : 'Dark'} theme
              </DropdownMenuItem>
              {theme !== 'system' && <DropdownMenuItem onSelect={() => setTheme('system')}>Use system theme</DropdownMenuItem>}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={logout}><LogOut /> Sign out</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto scrollbar-thin">
        <Outlet />
      </main>
    </div>
  )
}

export function Page({ title, description, actions, children, wide }: {
  title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; wide?: boolean
}) {
  return (
    <div className={cn('mx-auto px-8 py-7', wide ? 'max-w-[1600px]' : 'max-w-6xl')}>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {description && <div className="mt-1 text-sm text-muted-foreground">{description}</div>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  )
}
