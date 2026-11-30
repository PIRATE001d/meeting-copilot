import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from './api'
import { useApp } from './store'
import { BOT_ACTIVE } from './types'
import type {
  Activity, Comment, Meeting, MeetingItems, MeetingListItem, Member, Overview, Project, Report, ReviewStatus, SearchResult,
  Task, Transcript, User, Workspace,
} from './types'

export const useWs = () => {
  const id = useApp((s) => s.workspaceId)
  return id!
}

const onError = (e: Error) => toast.error(e.message)

export function useMe() {
  return useQuery({ queryKey: ['me'], queryFn: () => api<User>('/auth/me'), retry: false, staleTime: 60_000 })
}

export function useWorkspaces(enabled = true) {
  return useQuery({ queryKey: ['workspaces'], queryFn: () => api<Workspace[]>('/workspaces'), enabled })
}

export function useMembers() {
  const ws = useWs()
  return useQuery({ queryKey: ['members', ws], queryFn: () => api<Member[]>(`/workspaces/${ws}/members`) })
}

export function useProjects() {
  const ws = useWs()
  return useQuery({ queryKey: ['projects', ws], queryFn: () => api<Project[]>(`/workspaces/${ws}/projects`) })
}

export function useOverview() {
  const ws = useWs()
  return useQuery({ queryKey: ['overview', ws], queryFn: () => api<Overview>(`/workspaces/${ws}/overview`) })
}

export function useMeetings() {
  const ws = useWs()
  return useQuery({
    queryKey: ['meetings', ws],
    queryFn: () => api<MeetingListItem[]>(`/workspaces/${ws}/meetings`),
    refetchInterval: (q) => (q.state.data?.some((m) => m.status === 'processing' || m.status === 'recording' || BOT_ACTIVE.includes(m.bot_status as never)) ? 3000 : false),
  })
}

export function useMeeting(id: string) {
  const ws = useWs()
  return useQuery({
    queryKey: ['meeting', ws, id],
    queryFn: () => api<Meeting>(`/workspaces/${ws}/meetings/${id}`),
    refetchInterval: (q) => (['processing', 'recording'].includes(q.state.data?.status ?? '') || BOT_ACTIVE.includes(q.state.data?.bot_status as never) ? 2000 : false),
  })
}

export function useTranscript(id: string, enabled = true) {
  const ws = useWs()
  return useQuery({ queryKey: ['transcript', ws, id], queryFn: () => api<Transcript>(`/workspaces/${ws}/meetings/${id}/transcript`), enabled })
}

export function useItems(id: string, enabled = true) {
  const ws = useWs()
  return useQuery({ queryKey: ['items', ws, id], queryFn: () => api<MeetingItems>(`/workspaces/${ws}/meetings/${id}/items`), enabled })
}

export function useReport(id: string, enabled = true) {
  const ws = useWs()
  return useQuery({ queryKey: ['report', ws, id], queryFn: () => api<Report>(`/workspaces/${ws}/meetings/${id}/report`), enabled })
}

export interface TaskFilters {
  publication?: 'draft' | 'published' | 'all'
  mine?: boolean
  assignee?: string
  project_id?: string
  source?: string
  priority?: string
  meeting_id?: string
  unassigned?: boolean
}

export function useTasks(filters: TaskFilters = {}) {
  const ws = useWs()
  const qs = new URLSearchParams()
  Object.entries(filters).forEach(([k, v]) => v !== undefined && v !== '' && v !== false && qs.set(k, String(v)))
  return useQuery({ queryKey: ['tasks', ws, filters], queryFn: () => api<Task[]>(`/workspaces/${ws}/tasks?${qs}`) })
}

export function useTaskComments(id: string | null) {
  const ws = useWs()
  return useQuery({ queryKey: ['comments', ws, id], queryFn: () => api<Comment[]>(`/workspaces/${ws}/tasks/${id}/comments`), enabled: !!id })
}

export function useTaskHistory(id: string | null) {
  const ws = useWs()
  return useQuery({ queryKey: ['history', ws, id], queryFn: () => api<Activity[]>(`/workspaces/${ws}/tasks/${id}/history`), enabled: !!id })
}

export function useSearch(q: string) {
  const ws = useWs()
  return useQuery({
    queryKey: ['search', ws, q], queryFn: () => api<SearchResult>(`/workspaces/${ws}/search?q=${encodeURIComponent(q)}`),
    enabled: q.trim().length >= 2,
  })
}

/** Invalidate everything that depends on meeting items/tasks. */
export function useInvalidate() {
  const qc = useQueryClient()
  return () => {
    for (const k of ['items', 'tasks', 'report', 'overview', 'meetings', 'history', 'comments']) qc.invalidateQueries({ queryKey: [k] })
  }
}

export function useUpdateTask() {
  const ws = useWs()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ id, ...patch }: Partial<Task> & { id: string }) =>
      api<Task>(`/workspaces/${ws}/tasks/${id}`, { method: 'PATCH', json: patch }),
    onSuccess: invalidate,
    onError,
  })
}

type ItemsSnapshot = [readonly unknown[], MeetingItems | undefined][]

/** Mirrors the API: approving clears the AI flag, undoing a review brings it back. */
function reviewFlag(i: { needs_review: boolean; review_reasons: string[] }, status: ReviewStatus) {
  if (status === 'approved' || status === 'edited') return false
  if (status === 'pending') return i.needs_review || i.review_reasons.length > 0
  return i.needs_review
}

/** Shows a review decision on every cached meeting report at once; returns what to restore if the server refuses. */
async function showReviewStatus(qc: QueryClient, ids: Set<string>, status: ReviewStatus): Promise<ItemsSnapshot> {
  await qc.cancelQueries({ queryKey: ['items'] })
  const snapshot = qc.getQueriesData<MeetingItems>({ queryKey: ['items'] })
  const patch = <T extends { id: string; review_status: ReviewStatus; needs_review: boolean; review_reasons: string[] }>(list: T[]) =>
    list.map((i) => (ids.has(i.id) ? { ...i, review_status: status, needs_review: reviewFlag(i, status) } : i))
  qc.setQueriesData<MeetingItems>({ queryKey: ['items'] }, (old) => old && {
    ...old,
    key_points: patch(old.key_points), decisions: patch(old.decisions), ideas: patch(old.ideas),
    features: patch(old.features), issues: patch(old.issues), questions: patch(old.questions), tasks: patch(old.tasks),
  })
  return snapshot
}

function restore(qc: QueryClient, snapshot: ItemsSnapshot | undefined) {
  snapshot?.forEach(([key, data]) => qc.setQueryData(key, data))
}

const REVIEW_KEY = ['review']

type ReviewVars = {
  type: string; id: string; review_status?: ReviewStatus; fields?: Record<string, unknown>
  /** Offer Undo in a toast: the item's title and the status to go back to. */
  undo?: { title: string; before: ReviewStatus }
}

/**
 * While several review decisions are in flight, only the last one to settle refetches or rolls back,
 * so an early answer can't overwrite a later click.
 */
function lastReviewInFlight(qc: QueryClient) {
  return qc.isMutating({ mutationKey: REVIEW_KEY }) <= 1
}

export function useReviewItem() {
  const ws = useWs()
  const qc = useQueryClient()
  const invalidate = useInvalidate()
  const mutation = useMutation({
    mutationKey: REVIEW_KEY,
    mutationFn: ({ type, id, review_status, fields }: ReviewVars) =>
      api(`/workspaces/${ws}/items/${type}/${id}`, { method: 'PATCH', json: { review_status, fields: fields ?? {} } }),
    onMutate: ({ id, review_status }) => (review_status ? showReviewStatus(qc, new Set([id]), review_status) : undefined),
    // Shown from the hook, not the card: a rejected card can unmount before the request finishes.
    onSuccess: (_data, { type, id, review_status, undo }) => {
      if (!undo || !review_status || review_status === 'pending') return
      toast(review_status === 'approved' ? 'Approved' : 'Rejected', {
        description: undo.title,
        action: { label: 'Undo', onClick: () => mutation.mutate({ type, id, review_status: undo.before }) },
      })
    },
    onError: (e, _vars, snapshot) => { if (lastReviewInFlight(qc)) restore(qc, snapshot); onError(e) },
    onSettled: () => { if (lastReviewInFlight(qc)) invalidate() },
  })
  return mutation
}

export function useBulkReview() {
  const ws = useWs()
  const qc = useQueryClient()
  const invalidate = useInvalidate()
  return useMutation({
    mutationKey: REVIEW_KEY,
    mutationFn: (body: { items: { type: string; id: string }[]; review_status: 'approved' | 'rejected' | 'pending' }) =>
      api<{ updated: number }>(`/workspaces/${ws}/items/bulk-review`, { method: 'POST', json: body }),
    onMutate: (body) => showReviewStatus(qc, new Set(body.items.map((i) => i.id)), body.review_status),
    onError: (e, _vars, snapshot) => { if (lastReviewInFlight(qc)) restore(qc, snapshot); onError(e) },
    onSettled: () => { if (lastReviewInFlight(qc)) invalidate() },
  })
}

export function usePublishTasks() {
  const ws = useWs()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (ids: string[]) => api<{ published: number }>(`/workspaces/${ws}/tasks/publish`, { method: 'POST', json: { ids } }),
    onSuccess: (r) => { invalidate(); toast.success(`${r.published} task${r.published === 1 ? '' : 's'} published to the board`) },
    onError,
  })
}

export { onError }
