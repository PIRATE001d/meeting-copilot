import { LogIn } from 'lucide-react'
import { Button } from '@/components/ui/core'

/** System check → Notetaker Google account: opens /connect-bot in a new tab to sign the bot in. */
export function ConnectNotetaker({ connected }: { connected: boolean }) {
  return (
    <Button asChild size="sm" variant={connected ? 'outline' : 'default'} className="mt-2">
      <a href="/connect-bot" target="_blank" rel="noopener"><LogIn /> {connected ? 'Reconnect' : 'Connect'}</a>
    </Button>
  )
}
