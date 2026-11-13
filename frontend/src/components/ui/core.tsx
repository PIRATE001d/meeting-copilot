import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { Loader2 } from 'lucide-react'
import * as React from 'react'
import { useDrawOnView } from '@/lib/motion'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-semibold transition-[background-color,color,box-shadow,transform] active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-[color-mix(in_oklch,var(--primary)_82%,black)] shadow-sm',
        destructive: 'bg-destructive text-white hover:bg-destructive/90',
        outline: 'border border-border bg-card shadow-sm hover:border-outline/60 hover:bg-secondary',
        secondary: 'border border-border bg-secondary hover:bg-accent',
        ghost: 'text-foreground/80 hover:bg-accent hover:text-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
        success: 'bg-success text-white hover:bg-success/90',
      },
      size: { default: 'h-9 px-3.5', sm: 'h-8 px-2.5 text-[13px]', lg: 'h-11 px-5 text-[15px]', icon: 'size-9', 'icon-sm': 'size-7' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
  loading?: boolean
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild, loading, children, disabled, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button'
    return (
      <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} {...props}>
        {asChild ? children : <>{loading && <Loader2 className="animate-spin" />}{children}</>}
      </Comp>
    )
  },
)
Button.displayName = 'Button'

const field = 'flex w-full rounded-md border border-border bg-card px-3 py-1.5 text-sm transition-[border-color,box-shadow] placeholder:text-muted-foreground/80 hover:border-outline/60 focus-visible:outline-none focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-primary/20 disabled:opacity-50'

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <input ref={ref} className={cn(field, 'h-9', className)} {...props} />,
)
Input.displayName = 'Input'

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => <textarea ref={ref} className={cn(field, 'min-h-20 py-2', className)} {...props} />,
)
Textarea.displayName = 'Textarea'

export const NativeSelect = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, ...props }, ref) => (
    <select ref={ref} className={cn(field, 'h-9 pr-8 appearance-none bg-[url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2216%22%20height%3D%2216%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23888%22%20stroke-width%3D%222%22%3E%3Cpath%20d%3D%22m6%209%206%206%206-6%22%2F%3E%3C%2Fsvg%3E")] bg-[length:16px] bg-[right_0.5rem_center] bg-no-repeat', className)} {...props}>
      {children}
    </select>
  ),
)
NativeSelect.displayName = 'NativeSelect'

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('text-[13px] font-semibold leading-none', className)} {...props} />
}

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-xl border bg-card', className)} {...props} />
}
export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex items-center justify-between gap-2 px-5 pt-4 pb-2', className)} {...props} />
}
export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn('text-[15px] font-semibold', className)} {...props} />
}
export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('px-5 pb-4', className)} {...props} />
}

const badgeVariants = cva('inline-flex items-center gap-1 rounded-md border px-1.5 py-px text-xs font-semibold whitespace-nowrap [&_svg]:size-3', {
  variants: {
    variant: {
      default: 'border-transparent bg-primary/12 text-primary',
      secondary: 'border-border bg-muted text-muted-foreground',
      outline: 'border-border bg-card text-muted-foreground',
      success: 'border-transparent bg-success/14 text-success',
      warning: 'border-transparent bg-mark/55 text-mark-foreground dark:bg-mark/20',
      destructive: 'border-transparent bg-destructive/12 text-destructive',
    },
  },
  defaultVariants: { variant: 'default' },
})

export function Badge({ className, variant, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}

/** Stitch-style state pill: uppercase label with a leading dot (READY, REVIEW, DRAFT). */
export function StatusPill({ tone = 'neutral', children, className, pulse }: {
  tone?: 'neutral' | 'success' | 'review' | 'primary' | 'danger' | 'live'; children: React.ReactNode; className?: string; pulse?: boolean
}) {
  const tones = {
    neutral: 'border-border bg-muted text-muted-foreground [--dot:var(--outline)]',
    success: 'border-transparent bg-success/14 text-success [--dot:var(--success)]',
    review: 'border-transparent bg-mark/60 text-mark-foreground dark:bg-mark/20 [--dot:var(--mark-foreground)]',
    primary: 'border-transparent bg-primary/12 text-primary [--dot:var(--primary)]',
    danger: 'border-transparent bg-destructive/12 text-destructive [--dot:var(--destructive)]',
    live: 'border-transparent bg-live/12 text-live [--dot:var(--live)]',
  }
  return (
    <span className={cn('eyebrow inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-1.5 py-[3px] [&_svg]:size-3', tones[tone], className)}>
      <span className={cn('size-1.5 rounded-full bg-[var(--dot)]', pulse && 'live-dot')} />
      {children}
    </span>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('motion-shimmer rounded-xl bg-muted', className)} />
}

/** Highlighter stroke over quoted speech. It draws in when it scrolls into view; `delay` (ms) staggers a list. */
export function Mark({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
  const draw = useDrawOnView()
  return <span ref={draw} className={cn('mark', className)} style={delay ? { '--mark-delay': `${delay}ms` } as React.CSSProperties : undefined}>{children}</span>
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('size-4 animate-spin text-muted-foreground', className)} />
}

export function EmptyState({ icon: Icon, title, description, action, className }: {
  icon?: React.ComponentType<{ className?: string }>; title: string; description?: string; action?: React.ReactNode; className?: string
}) {
  return (
    <div className={cn('flex flex-col items-start rounded-xl border border-dashed border-outline/40 bg-card/60 px-6 py-8 sm:px-8', className)}>
      {Icon && <span className="mb-3 flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="size-[18px]" /></span>}
      <p className="text-[15px] font-semibold">{title}</p>
      {description && <p className="mt-1 max-w-md text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

/** Muted, desaturated tones so avatars sit beside the spruce/marker palette without competing. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360
  return (
    <span
      className={cn('inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white', className)}
      style={{ background: `oklch(0.52 0.07 ${hue})` }}
      title={name}
    >
      {name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('')}
    </span>
  )
}

export function ErrorBox({ error }: { error: unknown }) {
  return (
    <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
      {error instanceof Error ? error.message : 'Something went wrong'}
    </div>
  )
}

/** A section title inside a page: plain, with an optional count and trailing actions. */
export function SectionTitle({ children, count, action, icon: Icon, className }: {
  children: React.ReactNode; count?: number; action?: React.ReactNode; icon?: React.ComponentType<{ className?: string }>; className?: string
}) {
  return (
    <div className={cn('mb-3 flex items-center justify-between gap-3', className)}>
      <h2 className="flex items-center gap-2 text-[18px] font-semibold leading-tight tracking-[-0.015em]">
        {Icon && <Icon className="size-[18px] text-muted-foreground" />}
        {children}
        {count !== undefined && <span className="rounded-md border border-border bg-muted px-1.5 py-px text-xs font-semibold tabular-nums text-muted-foreground">{count}</span>}
      </h2>
      {action}
    </div>
  )
}
