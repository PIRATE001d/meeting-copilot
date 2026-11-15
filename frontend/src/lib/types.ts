export type Role = 'owner' | 'admin' | 'member' | 'viewer'
export type ReviewStatus = 'pending' | 'approved' | 'rejected' | 'edited'
export type TaskStatus = 'todo' | 'in_progress' | 'in_review' | 'blocked' | 'done'
export type Priority = 'critical' | 'high' | 'medium' | 'low'

export interface User { id: string; email: string; name: string }
export interface Workspace { id: string; name: string; timezone: string; bot_name: string | null; calendar_auto_join: boolean; role: Role; member_id: string }
export interface Member { id: string; user_id: string | null; display_name: string; email: string | null; role: Role; aliases: string[] }
export interface Project { id: string; name: string; description: string }

export interface Participant { id: string; display_name: string; member_id: string | null; aliases: string[] }
export interface Meeting {
  id: string; workspace_id: string; project_id: string | null; title: string
  scheduled_at: string | null; started_at: string | null; timezone: string; language_hint: string | null
  status: 'draft' | 'recording' | 'processing' | 'ready' | 'failed'
  processing_stage: string | null; processing_progress: number; error: string | null
  duration_s: number | null; created_at: string; participants: Participant[]
  meet_url: string | null; bot_name: string | null; bot_status: BotStatus | null; bot_error: string | null
}
export type BotStatus = 'queued' | 'launching' | 'joining' | 'waiting_admission' | 'in_call' | 'leaving' | 'done' | 'failed'
export const BOT_ACTIVE: BotStatus[] = ['queued', 'launching', 'joining', 'waiting_admission', 'in_call', 'leaving']
export interface MeetingListItem {
  id: string; title: string; project_id: string | null; scheduled_at: string | null; status: Meeting['status']
  processing_stage: string | null; duration_s: number | null; bot_status: BotStatus | null; created_at: string; task_count: number; pending_review: number
}

export interface Speaker {
  id: string; label: string; participant_id: string | null; suggested_participant_id: string | null
  suggestion_reason: string | null; confirmed: boolean
}
export interface Segment {
  id: string; idx: number; speaker_id: string | null; start_ms: number; end_ms: number
  text: string; language: string | null; confidence: number | null; edited: boolean
}
export interface Transcript { speakers: Speaker[]; segments: Segment[]; has_audio: boolean }

export interface EvidenceItem {
  segment_id: string; ref: string; quote: string; text: string; start_ms: number; end_ms: number
  speaker: string; meeting_id: string
}

interface ItemBase {
  id: string; meeting_id: string; review_status: ReviewStatus; confidence: number | null
  needs_review: boolean; review_reasons: string[]; ai_generated: boolean; evidence: EvidenceItem[]; created_at: string
}
export interface Decision extends ItemBase { type: 'decision'; title: string; detail: string; reasoning: string; finality: 'final' | 'provisional'; people: string[] }
export interface Idea extends ItemBase { type: 'idea'; title: string; description: string; suggested_by: string | null; rationale: string; status: string }
export interface Feature extends ItemBase {
  type: 'feature'; title: string; description: string; purpose: string; problem: string; expected_behavior: string
  functional_reqs: string[]; nonfunctional_reqs: string[]; technical_notes: string; dependencies: string[]
  module: string | null; kind: string; status: string; people: string[]
}
export interface Issue extends ItemBase { type: 'issue'; title: string; description: string; kind: string; severity: string | null; owner: string | null; suggested_solution: string; status: string }
export interface Question extends ItemBase { type: 'question'; text: string; asked_by: string | null; answer: string | null; answered_by: string | null; answered: boolean; follow_up: boolean }
export interface KeyPoint extends ItemBase { type: 'key_point'; topic: string; summary: string; category: string }
export interface Summary extends ItemBase { type: 'summary'; executive_summary: string; objectives: string[]; main_topics: string[]; outcomes: string[]; overall_status: string }

export interface Task {
  id: string; workspace_id: string; project_id: string | null; meeting_id: string | null; title: string; description: string
  assignee_member_id: string | null; assignee_raw_name: string | null; assignment_type: string | null
  due_date: string | null; due_raw_text: string | null; due_needs_confirmation: boolean
  priority: Priority | null; priority_source: string | null; status: TaskStatus; publication: 'draft' | 'published'
  source: 'ai' | 'manual'; related_feature: string | null; dependencies: string[]; blockers: string; position: number
  review_status: ReviewStatus; confidence: number | null; needs_review: boolean; review_reasons: string[]
  evidence: EvidenceItem[]; meeting_title?: string | null; comment_count?: number; created_at: string; type?: 'task'
}

export type AnyItem = Decision | Idea | Feature | Issue | Question | KeyPoint
export interface MeetingItems {
  summary: Summary | null; key_points: KeyPoint[]; decisions: Decision[]; ideas: Idea[]; features: Feature[]
  issues: Issue[]; questions: Question[]; tasks: Task[]
}

export interface Report {
  overview: { title: string; date: string; timezone: string; duration_s: number | null; project: string | null; participants: string[]; status: string }
  executive_summary: Summary | null
  discussion_points: KeyPoint[]; decisions: Decision[]; ideas: Idea[]; features: Record<string, Feature[]>
  problems: Issue[]; tasks: (Task & { assignee_display: string | null })[]
  assignments: Record<string, Task[]>; deadlines: Task[]; questions_answered: Question[]
  pending_decisions: (Decision | Feature)[]; follow_ups: (Question | Issue)[]
  references: { type: string; title: string; ref: string; start_ms: number; speaker: string; quote: string }[]
  needs_review_count: number
}

export interface Comment { id: string; body: string; author_name: string | null; created_at: string }
export interface Activity { id: string; entity_type: string; entity_id: string; action: string; diff: Record<string, { from: unknown; to: unknown }>; actor_name: string | null; created_at: string }

export interface Overview {
  recent_meetings: Meeting[]; my_tasks: Task[]; upcoming_deadlines: Task[]
  needs_review: { meeting_id: string; pending: number; title: string | null }[]
  recent_decisions: (Decision & { meeting_title: string })[]; activity: Activity[]
}

export interface SearchResult {
  segments: { meeting_id: string; meeting_title: string; meeting_date: string; segment_id: string; ref: string; start_ms: number; text: string; speaker: string }[]
  items: { type: string; id: string; meeting_id: string; meeting_title: string; title: string; status: string | null; review_status: string; created_at: string }[]
}
