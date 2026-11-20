import type RFB from '@novnc/novnc'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleCheck } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Page } from '@/app/layout'
import { Button, ErrorBox } from '@/components/ui/core'
import { api } from '@/lib/api'
import { useWs } from '@/lib/queries'

type ConnectState = {
  state: 'idle' | 'starting' | 'open' | 'saved' | 'failed'
  error: string | null
  /** screen: the window is shown here; window: it opened on the bot worker's own screen (macOS dev). */
  mode: 'screen' | 'window' | null
  password: string | null
}

const isBusy = (s?: ConnectState) => s?.state === 'starting' || s?.state === 'open'

/** /connect-bot: sign the notetaker into its Google account on the bot's own screen, shown here
 * (backend app/bot/connect.py). Opened from Settings → System check. */
export function ConnectBotPage() {
  const ws = useWs()
  const qc = useQueryClient()
  const path = `/workspaces/${ws}/notetaker/connect`
  const key = ['notetaker-connect', ws]
  const status = useQuery({
    queryKey: key,
    queryFn: () => api<ConnectState>(path),
    refetchInterval: (q) => (isBusy(q.state.data) ? 2000 : false),
  })
  const [startError, setStartError] = useState<unknown>(null)
  const [finishing, setFinishing] = useState(false)
  const started = useRef(false)
  const s = status.data

  const start = useCallback(async () => {
    setStartError(null)
    setFinishing(false)
    try {
      qc.setQueryData(['notetaker-connect', ws], await api<ConnectState>(path, { method: 'POST' }))
    } catch (e) {
      setStartError(e)
    }
  }, [qc, ws, path])

  // Opening the page starts the sign-in window (or shows the one already open).
  useEffect(() => {
    if (started.current) return
    started.current = true
    void start()
  }, [start])

  useEffect(() => {
    if (s?.state === 'saved') qc.invalidateQueries({ queryKey: ['system-status', ws] })
  }, [s?.state, qc, ws])

  const done = async () => {
    setFinishing(true)
    try {
      await api(`${path}/done`, { method: 'POST' })
    } catch (e) {
      setStartError(e)
      setFinishing(false)
    }
  }

  return (
    <Page title="Connect the notetaker" description="Sign the bot into its own Google account so it can join meetings as that account.">
      <div className="max-w-5xl space-y-4">
        {startError != null && <ErrorBox error={startError} />}
        {status.error && <ErrorBox error={status.error} />}

        {(!s || s.state === 'starting') && !startError && (
          <p className="text-sm text-muted-foreground" aria-live="polite">Starting the bot's browser…</p>
        )}

        {s?.state === 'open' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm">
                {s.mode === 'screen'
                  ? "Sign in to the notetaker's Google account below, then click Done."
                  : "A Chrome window opened on the computer running the bot. Sign in to the notetaker's Google account there, then click Done."}
              </p>
              <Button onClick={done} loading={finishing}>Done</Button>
            </div>
            {s.mode === 'screen' && s.password && <BotScreen ws={ws} password={s.password} />}
          </>
        )}

        {s?.state === 'saved' && (
          <div className="flex items-center gap-2 rounded-lg border p-4 text-sm">
            <CircleCheck className="size-4 text-success" aria-hidden />
            <span>Connected. The bot now joins meetings as this Google account.</span>
            <Link to="/settings" className="ml-auto font-semibold underline">Back to Settings</Link>
          </div>
        )}

        {s?.state === 'failed' && (
          <div className="space-y-3 rounded-lg border p-4 text-sm">
            <p className="text-destructive">{s.error ?? 'The sign-in didn’t finish.'}</p>
            <Button variant="outline" onClick={start}>Try again</Button>
          </div>
        )}
      </div>
    </Page>
  )
}

/** The bot's screen over VNC, relayed by the API (only while the sign-in window is open). */
function BotScreen({ ws, password }: { ws: string; password: string }) {
  const el = useRef<HTMLDivElement>(null)
  const [lost, setLost] = useState(false)

  useEffect(() => {
    const target = el.current
    if (!target) return
    let rfb: RFB | null = null
    let cancelled = false
    const onDisconnect = () => setLost(true)
    // Loaded only here, so the VNC client isn't in the bundle every other page downloads.
    void import('@novnc/novnc').then(({ default: Client }) => {
      if (cancelled) return
      const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
      rfb = new Client(target, `${scheme}://${location.host}/api/v1/workspaces/${ws}/notetaker/connect/screen`,
        { credentials: { password } })
      rfb.scaleViewport = true
      rfb.focusOnClick = true
      rfb.addEventListener('disconnect', onDisconnect)
    })
    return () => {
      cancelled = true
      rfb?.removeEventListener('disconnect', onDisconnect)
      rfb?.disconnect()
    }
  }, [ws, password])

  return (
    <div className="space-y-2">
      <div ref={el} className="aspect-[16/10] w-full overflow-hidden rounded-lg border bg-black" aria-label="The bot's browser" />
      {lost && <p className="text-[13px] text-muted-foreground">The screen disconnected. If you closed the bot's browser, the sign-in is being saved.</p>}
    </div>
  )
}
