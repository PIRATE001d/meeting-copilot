/** A finalized live segment as sent by the `/live` WebSocket. `speaker` is 0-based (Deepgram diarization). */
export interface LiveSegment {
  start_ms: number
  end_ms?: number
  text: string
  speaker?: number
  /** Meet caption name of whoever said it (notetaker bot only). Wins over `speaker`. */
  speaker_name?: string
  confidence?: number
  /** Set client-side: an `utterance_end` arrived before this segment, so it starts a new paragraph. */
  breakBefore?: boolean
}

export interface LiveParagraph { start_ms: number; text: string }

/** Consecutive segments from one speaker. `speaker` is undefined for the whisper fallback (no diarization). */
export interface LiveTurn { speaker?: number; name?: string; start_ms: number; paragraphs: LiveParagraph[] }

export const speakerLabel = (speaker: number) => `Speaker ${speaker + 1}`

/** Header shown above a turn: the caption name when the bot saw one, else "Speaker N". */
export const turnLabel = (t: { speaker?: number; name?: string }) =>
  t.name ?? (t.speaker !== undefined ? speakerLabel(t.speaker) : undefined)

const who = (s: { speaker?: number; speaker_name?: string }) => s.speaker_name ?? s.speaker

/**
 * Show speaker labels only once diarization has told two voices apart. Deepgram's streaming
 * diarization often labels a whole meeting "Speaker 0"; a lone "Speaker 1" on every line is noise.
 */
export function hasMultipleSpeakers(segments: readonly LiveSegment[]): boolean {
  const seen = new Set<number | string>()
  for (const s of segments) {
    if (s.speaker_name) return true // a real name is always worth showing
    if (s.speaker !== undefined) seen.add(s.speaker)
    if (seen.size > 1) return true
  }
  return false
}

/**
 * Group segments into speaker turns. Segments without a speaker each become their own
 * single-paragraph turn, so the whisper fallback renders one line per segment as before.
 * Within a turn, segments are joined into one paragraph until an utterance_end breaks it.
 */
export function groupTurns(segments: readonly LiveSegment[]): LiveTurn[] {
  const turns: LiveTurn[] = []
  for (const s of segments) {
    const text = s.text.trim()
    if (!text) continue
    const last = turns.at(-1)
    const key = who(s)
    if (key === undefined || !last || (last.name ?? last.speaker) !== key) {
      turns.push({ speaker: s.speaker, name: s.speaker_name, start_ms: s.start_ms, paragraphs: [{ start_ms: s.start_ms, text }] })
    } else if (s.breakBefore) {
      last.paragraphs.push({ start_ms: s.start_ms, text })
    } else {
      const p = last.paragraphs.at(-1)!
      p.text = `${p.text} ${text}`
    }
  }
  return turns
}
