import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Page } from '@/app/layout'
import { Button, Field, Input, NativeSelect } from '@/components/ui/core'
import { TIMEZONES } from '@/features/auth/pages'
import { DEFAULT_BOT_NAME } from '@/features/meetings/NotetakerBot'
import { api } from '@/lib/api'
import { onError, useWorkspaces, useWs } from '@/lib/queries'
import { CalendarAutoJoin } from './CalendarAutoJoin'
import { SystemCheck } from './SystemCheck'
import { useApp } from '@/lib/store'
import { toast } from 'sonner'

export function SettingsPage() {
  const ws = useWs()
  const current = useWorkspaces().data?.find((w) => w.id === ws)
  const { theme, setTheme } = useApp()
  const qc = useQueryClient()
  const [name, setName] = useState(current?.name ?? '')
  const [tz, setTz] = useState(current?.timezone ?? 'UTC')
  const [botName, setBotName] = useState(current?.bot_name ?? '')
  const isAdmin = current?.role === 'owner' || current?.role === 'admin'
  const save = useMutation({
    mutationFn: () => api(`/workspaces/${ws}`, { method: 'PATCH', json: { name, timezone: tz, bot_name: botName.trim() || null } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['workspaces'] }); toast.success('Workspace saved') },
    onError,
  })
  return (
    <Page title="Settings" description="Workspace details, appearance, and how your data is handled.">
      <div className="max-w-2xl divide-y rounded-xl border bg-card">
        <section className="grid gap-4 p-5 sm:grid-cols-[180px_1fr] sm:p-6">
          <div><h2 className="font-semibold">Workspace</h2><p className="mt-1 text-sm text-muted-foreground">{isAdmin ? 'Shown to everyone in it.' : 'Only admins can change these.'}</p></div>
          <div className="space-y-4">
          <Field label="Name"><Input value={name} disabled={!isAdmin} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Default timezone" hint="New meetings use this timezone to resolve spoken deadlines.">
            <NativeSelect value={tz} disabled={!isAdmin} onChange={(e) => setTz(e.target.value)}>{TIMEZONES.map((t) => <option key={t}>{t}</option>)}</NativeSelect>
          </Field>
          <Field label="Notetaker name" hint="Shown in the call when the bot joins as a guest. When it joins as the notetaker Google account, Meet shows that account's name instead.">
            <Input value={botName} disabled={!isAdmin} maxLength={60} placeholder={DEFAULT_BOT_NAME} onChange={(e) => setBotName(e.target.value)} />
          </Field>
          {isAdmin && <Button onClick={() => save.mutate()} loading={save.isPending}>Save workspace</Button>}
          </div>
        </section>
        <section className="grid gap-4 p-5 sm:grid-cols-[180px_1fr] sm:p-6">
          <div><h2 className="font-semibold">Calendar auto-join</h2><p className="mt-1 text-sm text-muted-foreground">Let the notetaker join Meet events on its own.</p></div>
          <CalendarAutoJoin />
        </section>
        {isAdmin && (
          <section className="grid gap-4 p-5 sm:grid-cols-[180px_1fr] sm:p-6">
            <div><h2 className="font-semibold">System check</h2><p className="mt-1 text-sm text-muted-foreground">Everything the notetaker needs, before a meeting needs it. Admins only.</p></div>
            <SystemCheck />
          </section>
        )}
        <section className="grid gap-4 p-5 sm:grid-cols-[180px_1fr] sm:p-6">
          <div><h2 className="font-semibold">Appearance</h2><p className="mt-1 text-sm text-muted-foreground">Only on this device.</p></div>
          <div>
          <Field label="Theme">
            <NativeSelect value={theme} onChange={(e) => setTheme(e.target.value as typeof theme)}>
              <option value="system">Match system</option><option value="light">Light</option><option value="dark">Dark</option>
            </NativeSelect>
          </Field>
          </div>
        </section>
        <section className="grid gap-4 p-5 text-sm sm:grid-cols-[180px_1fr] sm:p-6">
          <h2 className="text-base font-semibold">AI and privacy</h2>
          <p className="max-w-prose leading-relaxed text-muted-foreground">
            Audio is transcribed by the configured speech-to-text service: AssemblyAI or Deepgram, or Whisper running on
            your own server. Only transcript text is sent to the configured OpenRouter model for analysis. Recording is always started and stopped by you, never silently.
            AI-extracted items stay drafts until someone approves them.
          </p>
        </section>
      </div>
    </Page>
  )
}
