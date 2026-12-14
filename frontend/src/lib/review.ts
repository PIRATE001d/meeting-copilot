import type { AnyItem, MeetingItems, Task } from './types'

export type QueueEntry = { kind: 'item'; id: string; item: AnyItem } | { kind: 'task'; id: string; task: Task }

const firstMs = (e: { evidence: { start_ms: number }[] }) => e.evidence[0]?.start_ms ?? Number.MAX_SAFE_INTEGER

/**
 * Everything a reviewer still has to approve or reject, flagged items first, then in the order they were said.
 * This is the one pending count: the review tab, the report and the backend's `pending_review` all agree with it.
 */
export function reviewQueue(items: MeetingItems): QueueEntry[] {
  const list: AnyItem[] = [...items.key_points, ...items.decisions, ...items.ideas, ...items.features, ...items.issues, ...items.questions]
  const entries: QueueEntry[] = [
    ...list.filter((i) => i.review_status === 'pending').map((item) => ({ kind: 'item' as const, id: item.id, item })),
    ...items.tasks.filter((t) => t.review_status === 'pending').map((task) => ({ kind: 'task' as const, id: task.id, task })),
  ]
  const of = (e: QueueEntry) => (e.kind === 'item' ? e.item : e.task)
  return entries.sort((a, b) => Number(of(b).needs_review) - Number(of(a).needs_review) || firstMs(of(a)) - firstMs(of(b)))
}

const TYPE_LABEL: Record<string, string> = {
  key_point: 'Discussion point', decision: 'Decision', idea: 'Idea', feature: 'Feature', issue: 'Problem', question: 'Question', task: 'Task',
}
export const typeLabel = (t: string) => TYPE_LABEL[t] ?? t.replace('_', ' ')

/** Items a reviewer can act on at all (the summary has no review controls). */
export function reviewableCount(items: MeetingItems): number {
  return items.key_points.length + items.decisions.length + items.ideas.length + items.features.length
    + items.issues.length + items.questions.length + items.tasks.length
}
