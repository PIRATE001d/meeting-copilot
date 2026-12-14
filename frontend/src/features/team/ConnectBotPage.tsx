import type RFB from '@novnc/novnc'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CircleCheck } from 'lucide-react'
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
    <Page title="Connect the notetaker" description="Sign the bot into its own Google account so it can join meetings under that name.">
      <div className="grid max-w-6xl gap-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0 space-y-4">
          {startError != null && <ErrorBox error={startError} />}
          {status.error && <ErrorBox error={status.error} />}

          {(!s || s.state === 'starting') && !startError && (
            <p className="text-sm text-muted-foreground" aria-live="polite">Starting the bot's browser…</p>
          )}

          {s?.state === 'open' && (
            <>
              <p className="text-sm">
                {s.mode === 'screen'
                  ? 'This is the bot’s own browser. Sign in below, then save.'
                  : 'A Chrome window opened on the computer running the bot. Sign in there, then save.'}
              </p>
              {s.mode === 'screen' && s.password && <BotScreen ws={ws} password={s.password} />}
              <div className="flex flex-wrap items-center gap-3">
                <Button onClick={done} loading={finishing}>I’ve signed in, save it</Button>
                <Link to="/settings" className="text-sm font-medium text-muted-foreground hover:text-foreground">Leave without saving</Link>
              </div>
            </>
          )}

          {s?.state === 'saved' && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-4 text-sm" role="status">
              <CircleCheck className="size-4 text-success" aria-hidden />
              <span>Connected. The bot now joins meetings as this Google account.</span>
              <Link to="/settings" className="ml-auto inline-flex items-center gap-1 font-semibold text-primary hover:underline"><ArrowLeft className="size-4" />Back to Settings</Link>
            </div>
          )}

          {s?.state === 'failed' && (
            <div className="space-y-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm" role="alert">
              <p className="text-destructive">{s.error ?? 'The sign-in didn’t finish.'}</p>
              <Button variant="outline" onClick={start}>Try again</Button>
            </div>
          )}
        </div>

        <aside className="h-fit space-y-5 text-sm">
          <ol className="space-y-4">
            {[
              ['Use the notetaker’s account', 'Sign in with the Google account made for the bot, never your own. Meet shows its name to everyone in the call.'],
              ['Finish Google’s checks', 'Approve any 2-step prompt Google sends while you’re in the window.'],
              ['Save the sign-in', 'Only the browser’s signed-in session is kept, on the server running the bot. The password isn’t stored.'],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-3">
                <span className="timecode flex size-6 shrink-0 items-center justify-center rounded-full border border-primary/40 text-xs text-primary">{i + 1}</span>
                <span><span className="block font-semibold">{t}</span><span className="mt-0.5 block text-muted-foreground">{d}</span></span>
              </li>
            ))}
          </ol>
          <p className="border-t pt-4 text-muted-foreground">
            The window closes by itself after 15 minutes. If you can’t use the screen here, run <code className="rounded-[3px] bg-muted px-1 font-mono text-xs">make bot-login</code> (or <code className="rounded-[3px] bg-muted px-1 font-mono text-xs">make bot-signin</code> with Docker) on the machine running the bot.
          </p>
        </aside>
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
      <div ref={el} className="aspect-[16/10] w-full overflow-hidden rounded-lg border bg-black" role="application" aria-label="The bot’s browser. Click inside to type into it." />
      {lost && <p className="text-[13px] text-muted-foreground">The screen disconnected. If you closed the bot's browser, the sign-in is being saved.</p>}
    </div>
  )
}
