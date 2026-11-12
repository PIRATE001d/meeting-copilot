import { describe, expect, it } from 'vitest'
import { groupTurns, hasMultipleSpeakers, speakerLabel, turnLabel } from './liveTurns'

describe('groupTurns', () => {
  it('keeps one turn per segment when there is no speaker (whisper fallback)', () => {
    const turns = groupTurns([
      { start_ms: 0, end_ms: 1000, text: 'Hello' },
      { start_ms: 1000, end_ms: 2000, text: 'world' },
    ])
    expect(turns).toEqual([
      { speaker: undefined, start_ms: 0, paragraphs: [{ start_ms: 0, text: 'Hello' }] },
      { speaker: undefined, start_ms: 1000, paragraphs: [{ start_ms: 1000, text: 'world' }] },
    ])
  })

  it('merges consecutive segments from the same speaker', () => {
    const turns = groupTurns([
      { start_ms: 0, text: 'Hi', speaker: 0 },
      { start_ms: 500, text: 'there.', speaker: 0 },
      { start_ms: 1200, text: 'Hey!', speaker: 1 },
      { start_ms: 2000, text: 'Back to me.', speaker: 0 },
    ])
    expect(turns.map((t) => [t.speaker, t.start_ms, t.paragraphs.map((p) => p.text)])).toEqual([
      [0, 0, ['Hi there.']],
      [1, 1200, ['Hey!']],
      [0, 2000, ['Back to me.']],
    ])
  })

  it('starts a new paragraph after utterance_end within the same speaker turn', () => {
    const turns = groupTurns([
      { start_ms: 0, text: 'First thought.', speaker: 2 },
      { start_ms: 3000, text: 'Second thought.', speaker: 2, breakBefore: true },
      { start_ms: 3500, text: 'Continued.', speaker: 2 },
    ])
    expect(turns).toHaveLength(1)
    expect(turns[0].paragraphs).toEqual([
      { start_ms: 0, text: 'First thought.' },
      { start_ms: 3000, text: 'Second thought. Continued.' },
    ])
  })

  it('skips empty segments and trims whitespace', () => {
    const turns = groupTurns([
      { start_ms: 0, text: '  ', speaker: 0 },
      { start_ms: 100, text: ' ok ', speaker: 0 },
    ])
    expect(turns).toEqual([{ speaker: 0, start_ms: 100, paragraphs: [{ start_ms: 100, text: 'ok' }] }])
  })

  it('does not mutate its input', () => {
    const segs = [{ start_ms: 0, text: 'a', speaker: 0 }, { start_ms: 1, text: 'b', speaker: 0 }]
    groupTurns(segs)
    expect(segs.map((s) => s.text)).toEqual(['a', 'b'])
  })
})

describe('hasMultipleSpeakers', () => {
  it('is false for no speakers or a single one', () => {
    expect(hasMultipleSpeakers([])).toBe(false)
    expect(hasMultipleSpeakers([{ start_ms: 0, text: 'a' }])).toBe(false)
    expect(hasMultipleSpeakers([{ start_ms: 0, text: 'a', speaker: 0 }, { start_ms: 1, text: 'b', speaker: 0 }])).toBe(false)
  })

  it('is true once two speakers appear', () => {
    expect(hasMultipleSpeakers([{ start_ms: 0, text: 'a', speaker: 0 }, { start_ms: 1, text: 'b' }, { start_ms: 2, text: 'c', speaker: 1 }])).toBe(true)
  })
})

describe('speakerLabel', () => {
  it('displays 0-based speakers as 1-based', () => {
    expect(speakerLabel(0)).toBe('Speaker 1')
    expect(speakerLabel(3)).toBe('Speaker 4')
  })
})

describe('caption names (notetaker bot)', () => {
  it('groups by name, which wins over the diarization index', () => {
    const turns = groupTurns([
      { start_ms: 0, text: 'Hi', speaker: 0, speaker_name: 'Mohamed' },
      { start_ms: 500, text: 'all.', speaker: 1, speaker_name: 'Mohamed' }, // diarization split, same person
      { start_ms: 1200, text: 'Hey!', speaker: 0, speaker_name: 'Youssef' },
    ])
    expect(turns.map((t) => [turnLabel(t), t.paragraphs.map((p) => p.text)])).toEqual([
      ['Mohamed', ['Hi all.']],
      ['Youssef', ['Hey!']],
    ])
  })

  it('shows speaker headers as soon as a real name is known', () => {
    expect(hasMultipleSpeakers([{ start_ms: 0, text: 'a', speaker: 0, speaker_name: 'Mohamed' }])).toBe(true)
  })

  it('falls back to Speaker N without a name', () => {
    expect(turnLabel({ speaker: 1 })).toBe('Speaker 2')
    expect(turnLabel({})).toBeUndefined()
  })
})
