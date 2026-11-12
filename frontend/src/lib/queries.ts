import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from './api'
import { useApp } from './store'
import { BOT_ACTIVE } from './types'
import type {
  Activity, Comment, Meeting, MeetingItems, MeetingListItem, Member, Overview, Project, Report, SearchResult,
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

export function useReviewItem() {
  const ws = useWs()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ type, id, review_status, fields }: { type: string; id: string; review_status?: string; fields?: Record<string, unknown> }) =>
      api(`/workspaces/${ws}/items/${type}/${id}`, { method: 'PATCH', json: { review_status, fields: fields ?? {} } }),
    onSuccess: invalidate,
    onError,
  })
}

export function useBulkReview() {
  const ws = useWs()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (body: { items: { type: string; id: string }[]; review_status: 'approved' | 'rejected' | 'pending' }) =>
      api<{ updated: number }>(`/workspaces/${ws}/items/bulk-review`, { method: 'POST', json: body }),
    onSuccess: invalidate,
    onError,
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
