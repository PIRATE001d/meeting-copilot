import * as DialogPrimitive from '@radix-ui/react-dialog'
import * as DropdownPrimitive from '@radix-ui/react-dropdown-menu'
import * as TabsPrimitive from '@radix-ui/react-tabs'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import { X } from 'lucide-react'
import * as React from 'react'
import { cn } from '@/lib/utils'

export const Dialog = DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogClose = DialogPrimitive.Close

export function DialogContent({ className, children, title, description, side, ...props }:
  React.ComponentProps<typeof DialogPrimitive.Content> & { title: string; description?: string; side?: 'right' }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="motion-overlay fixed inset-0 z-50 bg-[#0c1411]/45 backdrop-blur-[2px]" />
      <DialogPrimitive.Content
        className={cn(
          'fixed z-50 flex flex-col border bg-popover shadow-[0_24px_60px_-20px_rgb(8_20_16/0.45)] focus:outline-none',
          side === 'right'
            ? 'motion-sheet-right inset-y-0 right-0 h-full w-full max-w-xl border-y-0 border-r-0'
            : 'motion-pop left-1/2 top-1/2 max-h-[90vh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl',
          className,
        )}
        {...props}
      >
        <div className="flex items-start justify-between gap-4 border-b px-5 py-4 sm:px-6">
          <div>
            <DialogPrimitive.Title className="text-lg font-semibold leading-snug tracking-[-0.01em]">{title}</DialogPrimitive.Title>
            {description ? (
              <DialogPrimitive.Description className="mt-0.5 text-sm text-muted-foreground">{description}</DialogPrimitive.Description>
            ) : <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>}
          </div>
          <DialogPrimitive.Close className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Close">
            <X className="size-4" />
          </DialogPrimitive.Close>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">{children}</div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

export const DropdownMenu = DropdownPrimitive.Root
export const DropdownMenuTrigger = DropdownPrimitive.Trigger

export function DropdownMenuContent({ className, align = 'end', ...props }: React.ComponentProps<typeof DropdownPrimitive.Content>) {
  return (
    <DropdownPrimitive.Portal>
      <DropdownPrimitive.Content
        align={align}
        sideOffset={4}
        className={cn('motion-pop origin-(--radix-dropdown-menu-content-transform-origin) z-50 min-w-44 rounded-lg border bg-popover p-1 shadow-[0_12px_32px_-12px_rgb(8_20_16/0.35)]', className)}
        {...props}
      />
    </DropdownPrimitive.Portal>
  )
}

export function DropdownMenuItem({ className, ...props }: React.ComponentProps<typeof DropdownPrimitive.Item>) {
  return (
    <DropdownPrimitive.Item
      className={cn('flex cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-muted-foreground', className)}
      {...props}
    />
  )
}

export const DropdownMenuSeparator = () => <DropdownPrimitive.Separator className="-mx-1 my-1 h-px bg-border" />
export const DropdownMenuLabel = ({ children }: { children: React.ReactNode }) => (
  <DropdownPrimitive.Label className="px-2 py-1.5 text-xs font-medium text-muted-foreground">{children}</DropdownPrimitive.Label>
)

export const Tabs = TabsPrimitive.Root
/** Tab row with an underline that slides to the active tab. Pass `indicator={false}` for segmented styles. */
export function TabsList({ className, indicator = true, children, ...props }: React.ComponentProps<typeof TabsPrimitive.List> & { indicator?: boolean }) {
  const listRef = React.useRef<HTMLDivElement>(null)
  const barRef = React.useRef<HTMLSpanElement>(null)
  React.useLayoutEffect(() => {
    const list = listRef.current
    const bar = barRef.current
    if (!indicator || !list || !bar) return
    const place = () => {
      const active = list.querySelector<HTMLElement>('[role="tab"][data-state="active"]')
      bar.style.opacity = active ? '1' : '0'
      if (!active) return
      bar.style.width = `${active.offsetWidth}px`
      bar.style.transform = `translateX(${active.offsetLeft}px)`
    }
    place()
    // Only animate moves after the first placement, so the bar doesn't slide in on mount.
    const frame = requestAnimationFrame(() => { bar.dataset.ready = '' })
    const mutations = new MutationObserver(place)
    mutations.observe(list, { subtree: true, attributes: true, attributeFilter: ['data-state'] })
    // Watch the tabs too: a label or a late web font can change a tab's width without resizing the row.
    const resizes = new ResizeObserver(place)
    resizes.observe(list)
    list.querySelectorAll('[role="tab"]').forEach((t) => resizes.observe(t))
    return () => { cancelAnimationFrame(frame); mutations.disconnect(); resizes.disconnect() }
  }, [indicator])
  return (
    <TabsPrimitive.List ref={listRef} className={cn('relative flex max-w-full items-center gap-0.5 overflow-x-auto border-b scrollbar-thin', className)} {...props}>
      {children}
      {indicator && (
        <span ref={barRef} aria-hidden
          className="pointer-events-none absolute bottom-0 left-0 h-0.5 w-0 rounded-full bg-primary data-ready:transition-[transform,width] data-ready:duration-(--dur-slow) data-ready:ease-(--ease-out)" />
      )}
    </TabsPrimitive.List>
  )
}
export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 py-2.5 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-t-md data-[state=active]:text-foreground cursor-pointer',
        className,
      )}
      {...props}
    />
  )
}
export function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn('motion-tabpanel', className)} {...props} />
}

export const TooltipProvider = TooltipPrimitive.Provider
export function Tooltip({ content, children }: { content: React.ReactNode; children: React.ReactNode }) {
  return (
    <TooltipPrimitive.Root delayDuration={200}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content sideOffset={4} className="motion-pop origin-(--radix-tooltip-content-transform-origin) z-50 max-w-xs rounded-md bg-foreground px-2.5 py-1.5 text-xs font-medium text-background">
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}
