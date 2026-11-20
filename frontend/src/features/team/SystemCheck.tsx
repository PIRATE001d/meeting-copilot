import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, CircleX, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Button, ErrorBox, Skeleton } from '@/components/ui/core'
import { api } from '@/lib/api'
import { useWs } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { ConnectNotetaker } from './ConnectNotetaker'

type Check = { key: string; label: string; status: 'ok' | 'warning' | 'error'; detail: string; fix: string | null }
type SystemStatus = { checked_at: number; checks: Check[] }

const ICON = { ok: CircleCheck, warning: CircleAlert, error: CircleX }
const TONE = { ok: 'text-success', warning: 'text-mark-foreground', error: 'text-destructive' }

/** Settings → System check: every service and key the notetaker depends on, checked on demand. */
export function SystemCheck() {
  const ws = useWs()
  const qc = useQueryClient()
  const [refreshing, setRefreshing] = useState(false)
  const status = useQuery({
    queryKey: ['system-status', ws],
    queryFn: () => api<SystemStatus>(`/workspaces/${ws}/system-status`),
    staleTime: 60_000,
  })
  const recheck = async () => {
    setRefreshing(true)
    try {
      qc.setQueryData(['system-status', ws], await api<SystemStatus>(`/workspaces/${ws}/system-status?refresh=true`))
    } finally {
      setRefreshing(false)
    }
  }

  const checks = status.data?.checks ?? []
  const problems = checks.filter((c) => c.status === 'error').length
  const warnings = checks.filter((c) => c.status === 'warning').length

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm" aria-live="polite">
          {status.isLoading ? 'Checking…'
            : problems ? <span className="font-semibold text-destructive">{problems} {problems === 1 ? 'problem' : 'problems'} to fix</span>
              : warnings ? <span className="font-semibold text-mark-foreground">Working, with {warnings} {warnings === 1 ? 'warning' : 'warnings'}</span>
                : status.data ? <span className="font-semibold text-success">Everything is working</span> : null}
          {status.data && (
            <span className="ml-2 text-muted-foreground">Checked {new Date(status.data.checked_at * 1000).toLocaleTimeString()}</span>
          )}
        </p>
        <Button size="sm" variant="outline" onClick={recheck} loading={refreshing}><RefreshCw /> Check again</Button>
      </div>
      {status.error && <ErrorBox error={status.error} />}
      {status.isLoading && <Skeleton className="h-48" />}
      {checks.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {checks.map((c) => {
            const Icon = ICON[c.status]
            return (
              <li key={c.key} className="flex gap-3 px-3.5 py-2.5">
                <Icon className={cn('mt-0.5 size-4 shrink-0', TONE[c.status])} aria-hidden />
                <div className="min-w-0 text-sm">
                  <p><span className="font-semibold">{c.label}</span>
                    <span className="sr-only"> ({c.status === 'ok' ? 'working' : c.status})</span></p>
                  <p className="text-muted-foreground">{c.detail}</p>
                  {c.fix && <p className="mt-1 text-[13px]"><span className="font-semibold">Fix:</span> <span className="break-words">{c.fix}</span></p>}
                  {c.key === 'notetaker_account' && <ConnectNotetaker connected={c.status === 'ok'} />}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
