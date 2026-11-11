import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function fmtTs(ms: number): string {
  const s = Math.floor(ms / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(sec).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

export function fmtDuration(s?: number | null): string {
  if (!s) return '—'
  const m = Math.round(s / 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`
}

export function fmtDate(iso?: string | null, withTime = false): string {
  if (!iso) return '—'
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso)
  return d.toLocaleDateString(undefined, {
    month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  })
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('')
}

const REASON_LABELS: Record<string, string> = {
  assignee_unverified: 'Assignee not supported by the transcript',
  assignee_ambiguous: 'Assignee name matches several people',
  assignee_not_in_workspace: 'Assignee is not a workspace member',
  deadline_unverified: 'Deadline not found in the cited text',
  deadline_needs_confirmation: 'Deadline needs confirmation',
  low_confidence: 'Low confidence',
  priority_downgraded_from_critical: 'AI suggested “critical” without evidence; set to high',
}

export function reasonLabel(r: string): string {
  if (r.startsWith('ai_flagged: ')) return `AI: ${r.slice(12)}`
  if (r.startsWith('deadline_needs_confirmation: ')) return `Deadline to confirm: ${r.split(': ')[1]}`
  if (r.startsWith('possible_duplicate_of_task:')) return 'Possible duplicate of an existing task'
  if (r.startsWith('assignee_changed_during_meeting') || r.startsWith('due_changed_during_meeting'))
    return r.replace(/_/g, ' ').replace(':', ' —')
  return REASON_LABELS[r] ?? r.replace(/_/g, ' ')
}
