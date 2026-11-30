import { Button } from './core'
import { Dialog, DialogContent } from './overlay'

/** Asks before something that can't be taken back: names the thing and what happens to it. Cancel is focused first. */
export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel, onConfirm, loading, tone = 'destructive' }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description: string; confirmLabel: string
  onConfirm: () => void; loading?: boolean; tone?: 'destructive' | 'default'
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title} description={description}>
        <div className="flex justify-end gap-2 px-5 py-4 sm:px-6">
          <Button variant="outline" autoFocus onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant={tone} loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
