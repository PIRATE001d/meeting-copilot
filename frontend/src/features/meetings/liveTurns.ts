/** A finalized live segment as sent by the `/live` WebSocket. `speaker` is 0-based (Deepgram diarization). */
export interface LiveSegment {
  start_ms: number
  end_ms?: number
  text: string
  speaker?: number
  confidence?: number
  /** Set client-side: an `utterance_end` arrived before this segment, so it starts a new paragraph. */
  breakBefore?: boolean
}

export interface LiveParagraph { start_ms: number; text: string }

/** Consecutive segments from one speaker. `speaker` is undefined for the whisper fallback (no diarization). */
export interface LiveTurn { speaker?: number; start_ms: number; paragraphs: LiveParagraph[] }

export const speakerLabel = (speaker: number) => `Speaker ${speaker + 1}`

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
    if (s.speaker === undefined || !last || last.speaker !== s.speaker) {
      turns.push({ speaker: s.speaker, start_ms: s.start_ms, paragraphs: [{ start_ms: s.start_ms, text }] })
    } else if (s.breakBefore) {
      last.paragraphs.push({ start_ms: s.start_ms, text })
    } else {
      const p = last.paragraphs.at(-1)!
      p.text = `${p.text} ${text}`
    }
  }
  return turns
}
