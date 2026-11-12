# Realtime transcript with Deepgram: implementation plan

## Where we are today

- `backend/app/api/live.py` already runs a live WebSocket (`/api/v1/workspaces/{ws}/meetings/{id}/live`).
  Clients send 16 kHz mono s16le PCM; the server buffers it and re-runs faster-whisper on a rolling
  6–20 s window, emitting `partial` / `segment` JSON messages.
- Two clients use it: the browser `LiveRecorder.tsx` (mic or tab audio via an AudioWorklet) and the
  Meet notetaker bot (`bot/meet_bot.py`, `?source=bot`).
- On stop, the full WAV is stored and the batch pipeline re-transcribes it (word timestamps,
  diarization, extraction). That batch result is the record of truth; live text is a preview.

The problems Deepgram solves: whisper-on-CPU partials lag 6+ s behind speech, cost a full model pass
per window, block other work on the worker, and have no live speaker labels.

## Goal

Swap the live engine to Deepgram streaming (`wss://api.deepgram.com/v1/listen`) behind the
**existing** WebSocket protocol, so the browser and bot need little or no change. Whisper stays as the
fallback (no key configured, or Deepgram unreachable) and as the batch engine for now.

## Design

```
browser / bot ──PCM──▶ FastAPI /live ──PCM──▶ Deepgram /v1/listen
               ◀─JSON─                ◀─Results─
                         │
                         └── keeps full PCM ──▶ storage ──▶ batch pipeline (unchanged)
```

Proxying through the backend (instead of the browser talking to Deepgram directly) keeps the API key
server-side, keeps the full recording for the batch pipeline, and serves the bot with the same code.

### 1. Config (`core/config.py`, `.env.example`)

```
LIVE_STT=deepgram            # deepgram | whisper
DEEPGRAM_API_KEY=
DEEPGRAM_MODEL=nova-3
DEEPGRAM_LANGUAGE=multi      # multi = code-switching; or a fixed code like en, fr, ar
DEEPGRAM_DIARIZE=true
```

`LIVE_STT=deepgram` with an empty key falls back to whisper and logs a warning.

### 2. Streaming provider (`providers/stt/deepgram_live.py`)

A small class wrapping one Deepgram socket, using the `websockets` package we already depend on (no
SDK needed):

- Connect with query params: `model`, `language`, `encoding=linear16`, `sample_rate=16000`,
  `channels=1`, `interim_results=true`, `smart_format=true`, `punctuate=true`, `diarize`,
  `endpointing=300`, `utterance_end_ms=1000`, `vad_events=true`, and `keyterm=` for each
  participant name (replaces the whisper `hotwords`). Header: `Authorization: Token <key>`.
- `send_audio(bytes)`: forward PCM frames as they arrive.
- `keepalive()`: send `{"type":"KeepAlive"}` every ~5 s while paused, so Deepgram's ~10 s idle
  timeout doesn't close the stream.
- `finish()`: send `{"type":"CloseStream"}` and drain the remaining results.
- `events()`: async iterator mapping Deepgram messages to our types:
  - `Results` with `is_final=false` → `partial`
  - `Results` with `is_final=true` → `segment` (append to the current utterance)
  - `speech_final=true` or `UtteranceEnd` → close the utterance, clear the partial
  - word-level `speaker` (when diarized) → `speaker: int` on the segment

Interface sketch:

```python
class LiveTranscriber(Protocol):
    async def start(self) -> None: ...
    async def send_audio(self, pcm: bytes) -> None: ...
    async def pause(self) -> None: ...        # stop forwarding, start keepalives
    async def resume(self) -> None: ...
    async def finish(self) -> None: ...       # flush and close
    def events(self) -> AsyncIterator[dict]: ...  # {"type": "partial"|"segment", ...}
```

Then move the current rolling-window whisper logic out of `LiveSession` into a
`WhisperLiveTranscriber` with the same interface. `live.py` becomes engine-agnostic.

### 3. `api/live.py` changes

- Pick the transcriber from `LIVE_STT` when the socket opens.
- Run two tasks: the existing receive loop (append to `self.pcm` and forward to the transcriber), and
  a pump that reads `transcriber.events()` and sends them to the client.
- Timestamps: Deepgram's are relative to the audio it received. Pause drops audio from both `pcm` and
  Deepgram, so the offsets stay aligned with the stored WAV. Keep that invariant.
- If Deepgram disconnects mid-meeting: reconnect once with backoff. Audio during the gap is still in
  `self.pcm`, so the batch pass covers it. If the reconnect fails, switch the session to whisper and
  send `{"type":"status","state":"listening","message":"Live preview degraded"}`.
- Finalize stays as it is: on stop, `finish()`, store the WAV, queue `process_recording`.

### 4. Protocol additions (backward compatible)

```
{"type": "segment", "start_ms", "end_ms", "text", "speaker"?: int, "confidence"?: float}
{"type": "partial", "start_ms", "text", "speaker"?: int}
{"type": "utterance_end"}                          # optional; lets the UI break paragraphs
```

Old clients ignore the new fields. Update the docstring at the top of `live.py`.

### 5. Frontend (`features/meetings/LiveRecorder.tsx`)

- Partials now arrive every ~200–500 ms. Keep one `partial` state and replace it on each message (the
  current code already does this).
- Group consecutive segments by `speaker` into turns and show "Speaker 1 / 2" labels. For bot
  sessions, the batch pass later maps these to Meet caption names.
- Send audio in ~100 ms chunks (1,600 samples). Check the AudioWorklet's current batching, since
  Deepgram's latency depends on frame size.

### 6. Bot (`bot/meet_bot.py`)

No change needed: it already streams PCM to `/live?source=bot`. Optional later: use Deepgram
diarization plus Meet captions to name speakers live.

### 7. Batch pipeline (later, optional)

Add `providers/stt/deepgram.py` implementing `SpeechToText.transcribe_file` with the pre-recorded API
(`POST /v1/listen`, `diarize=true`, `utterances=true`). Select it with `BATCH_STT=deepgram|whisper`. It
could replace pyannote for diarization. Keep it out of the first PR.

## Open questions to settle with the Deepgram docs MCP

1. **Darija / Arabic support in nova-3.** The sample meetings are Moroccan Darija mixed with French.
   Check which Arabic dialects nova-3 covers and whether `language=multi` code-switching includes
   Arabic. If it doesn't, the fallback is `language=ar` per meeting (from `meeting.language_hint`), or
   whisper for those meetings.
2. Whether `keyterm` prompting works with `language=multi`.
3. Diarization quality on streaming vs. pre-recorded, which decides whether pyannote stays.
4. Pricing per streaming minute with diarization, for the cost line in the README.

## Testing

- Unit: feed a recorded `Results` / `UtteranceEnd` message sequence into the event mapper and check
  that the `partial` / `segment` output is correct (no network).
- Integration: a test that runs only when `DEEPGRAM_API_KEY` is set. Stream
  `samples/*.wav` at real-time speed through `/live` and check that segments arrive within ~1 s of
  their `end_ms` and that the batch pipeline still runs after stop.
- Fallback: with no key, `/live` behaves exactly as it does today (existing tests pass).
- Manual: run a live mic session in the browser, then a bot session in a real Meet call.

## Rollout order (one PR each)

1. Extract `WhisperLiveTranscriber` behind the interface (pure refactor; existing behavior and tests).
2. Add `DeepgramLiveTranscriber`, config, fallback, and unit tests.
3. Add `speaker` and `utterance_end` to the protocol and the UI speaker turns.
4. (Optional) Deepgram batch provider.
