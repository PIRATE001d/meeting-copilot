# Deepgram open questions: answers

Researched 2026-11-12 from Deepgram's public docs and pricing page. The `deepgram-docs` MCP needed OAuth and was not authorized in this session, so every fact below comes from the web pages cited. Doc pages can change; items marked **UNCONFIRMED** were not stated in the docs.

## Recommendation

- **Default for Darija/French meetings:** `model=nova-3&language=multi`, with `language_hint=ar` and `language_hint=fr` (repeatable). The docs list both `ar` and `fr` in the Nova-3 multilingual set (55 languages), and multi is the only mode built for mid-sentence code-switching. Use `endpointing=100`, which the code-switching page recommends.
- **Fallback:** `language=ar-MA` (Moroccan Arabic is a documented Nova-3 monolingual code). It will likely handle French words and sentences poorly.
- **Keep whisper** as a per-meeting fallback until you have compared WER on `samples/` across `multi`, `ar-MA` and whisper.
- **UNCONFIRMED:** the docs never say that `multi`'s `ar` covers Moroccan Darija. Multi uses base `ar` only, and the page never uses the word "Darija". No quality claim is documented, so do not make Deepgram the default for these meetings before that A/B test.
- **Diarization:** streaming uses diarize v1, which is the weaker model, so keep pyannote for the batch pass. Details in Q3.
- **Cost:** about $0.0092 + $0.0020 diarization = **~$0.0112/min** streaming multilingual with diarization, plus $0.0013/min if keyterms are used.

## 1. Arabic and language coverage

Source: [models-languages-overview](https://developers.deepgram.com/docs/models-languages-overview), [multilingual-code-switching](https://developers.deepgram.com/docs/multilingual-code-switching), [changelog 2026-10-23](https://developers.deepgram.com/changelog/2026/10/23).

| Model | Arabic | French |
|---|---|---|
| Nova-3 monolingual (`nova-3`) | `ar` plus 16 variants: `ar-AE ar-SA ar-QA ar-KW ar-SY ar-LB ar-PS ar-JO ar-EG ar-SD ar-TD ar-MA ar-DZ ar-TN ar-IQ ar-IR` | yes |
| Nova-3 multilingual (`language=multi`) | base `ar` only, no regional codes | `fr` |
| `nova-3-medical` | no (multi covers 10 languages, none Arabic) | yes |
| Flux (`flux-general-multi`) | no (en es fr de hi ru pt ja it nl) | yes |
| Nova-2 | no (its `multi` is Spanish + English only) | `fr`, `fr-CA` |
| Nova-1, Enhanced, Base | no | n/a |

- **Moroccan:** `ar-MA` is the only Moroccan entry. It exists in monolingual Nova-3 only.
- **Streaming vs pre-recorded:** the overview page does not mark support per mode; it says Nova-3 works "in batch or streaming".
  - The code-switching page shows `language=multi` for both a streaming and a pre-recorded example.
  - The monolingual `ar-MA` code is likely the same in both modes, but this is **UNCONFIRMED**.
- **Code-switching:**
  - It works on Nova-2, Nova-3, `nova-3-medical` and `flux-general-multi`.
  - Per-word language tags are returned.
  - `language_hint` biases detection but does not restrict it. It is Nova-3 only and requires `language=multi`. An unsupported hint returns HTTP 400.
  - The October 2026 changelog says `nova-3` with `language=multi` now serves a new 55-language multilingual model.
  - The docs give no quality figures for Arabic+French specifically.

## 2. Keyterm prompting

Source: [keyterm](https://developers.deepgram.com/docs/keyterm).

- **Models:** Nova-3 (monolingual and multilingual) and Flux. Not Nova-2; use Keywords there.
- **Modes:** pre-recorded and streaming.
- **`language=multi`:** works.
- **Non-English:** the page does not state it explicitly. It is implied by Nova-3 monolingual support, so treat it as **UNCONFIRMED** for Arabic specifically.
- **Limits:**
  - 500 tokens in total per request. The error text is "Keyterm limit exceeded. The maximum number of tokens across all keyterms is 500."
  - The intro says "up to 100" terms. Best practice is 20-50 terms, well under 500 tokens.
  - No per-term length limit was found.
- **Syntax:** repeat the parameter: `?keyterm=a&keyterm=b`. Spaces go as `%20` or `+`. Commas, semicolons and weights (`term:0.15`) are not supported and fail silently.
- **Mid-stream update:** a Configure message with a `keyterms` array (Nova-3 streaming and Flux). Each update replaces the full list. Over the limit returns `CONFIGURE_KEYTERM_LIMIT_EXCEEDED`.
- **Privacy:** use `redact_usage=true` if the keyterms are sensitive.

## 3. Diarization: streaming vs pre-recorded

Source: [diarization](https://developers.deepgram.com/docs/diarization).

- **Availability:** "all available languages". Works on all Nova batch models (Nova-1/2/3, Enhanced, Base). Whisper is not supported. Badges also show streaming for Nova and Flux.
- **Model choice (`diarize_model`):**
  - Batch: `latest` resolves to v2. `v1` and `v2` are both accepted.
  - Streaming: `latest` resolves to v1. `v2` returns a validation error.
  - `diarize=true` is deprecated and routes to v1. Setting both `diarize` and `diarize_model` is rejected.
- **Output:** batch returns `speaker` and `speaker_confidence`. Streaming returns `speaker` only.
- **Caveats:** the page documents no accuracy or latency numbers. It does show that streaming is limited to v1, with no confidence score. Whether v1 is worse than v2 on Darija meetings is **UNCONFIRMED**; test it.
- **Implication:** streaming speaker labels are usable for live turn display, but keep the batch diarization (pyannote, or Deepgram v2 if you add the batch provider) for the final report.

## 4. Pricing

Source: [deepgram.com/pricing](https://deepgram.com/pricing), "Pay as you go" column, per minute (the page quotes `$` with no currency label and shows no date):

| | Streaming | Pre-recorded |
|---|---|---|
| Nova-3 monolingual | $0.0077 | $0.0043 |
| Nova-3 multilingual | $0.0092 | $0.0052 |
| Diarization add-on | $0.0020 | Included |
| Keyterm add-on | $0.0013 | $0.0013 |

- **Growth plan** (cheaper): streaming mono/multi $0.0065 / $0.0078, pre-recorded $0.0036 / $0.0043, diarization streaming $0.0017, keyterm $0.0012.
- **Billing:** per second, no rounding.
- **Free credit:** $200, no card required, does not expire. The FAQ says roughly 43,000 minutes of Nova-3.
- **Flux, for comparison:** English $0.0077, multilingual $0.0078 per minute (streaming).

## Streaming message shapes

Sources: [live-streaming-audio](https://developers.deepgram.com/docs/live-streaming-audio), [understand-endpointing-interim-results](https://developers.deepgram.com/docs/understand-endpointing-interim-results), [utterance-end](https://developers.deepgram.com/docs/utterance-end), [speech-started](https://developers.deepgram.com/docs/speech-started), [audio-keep-alive](https://developers.deepgram.com/docs/audio-keep-alive), [close-stream](https://developers.deepgram.com/docs/close-stream). Shapes are summarized from the docs, not copied verbatim; verify against the [API reference](https://developers.deepgram.com/reference/speech-to-text/listen-streaming) before coding.

```jsonc
// Results
{"type":"Results","channel_index":[0,1],"duration":1.98,"start":5.99,
 "is_final":true,"speech_final":true,"from_finalize":false,
 "channel":{"alternatives":[{"transcript":"...","confidence":0.99,
   "words":[{"word":"tell","start":6.07,"end":6.35,"confidence":0.99,"punctuated_word":"Tell"}]}]},
 "metadata":{"request_id":"...","model_info":{"name":"...","version":"...","arch":"..."},"model_uuid":"..."}}

// UtteranceEnd (needs interim_results=true; enable with utterance_end_ms)
{"type":"UtteranceEnd","channel":[0,1],"last_word_end":2.395}

// SpeechStarted (needs vad_events=true)
{"type":"SpeechStarted","channel":[0,1],"timestamp":9.54}

// Client -> server (send as TEXT frames)
{"type":"KeepAlive"}
{"type":"CloseStream"}
```

- **Times** are seconds from the start of the audio stream, not wall-clock.
- **`is_final` / `speech_final`:**
  - `is_final=false` is an interim result that may be revised.
  - `is_final=true` is a finalized chunk.
  - `speech_final=true` means endpointing detected a pause.
  - Do not capture transcripts from `speech_final` alone. Concatenate `is_final` results until `speech_final` arrives.
- **`channel`** in `UtteranceEnd` and `SpeechStarted` is `[channel_index, channel_count]`.
- **`UtteranceEnd` with `last_word_end: -1`:** ignore it (already finalized).
- **`utterance_end_ms`:** min 1000, max 5000. It requires `interim_results=true`. The docs say UtteranceEnd can fire even if the speaker resumes after a gap.
- **`endpointing`:** milliseconds, default 10. The page recommends 300-500 for people who pause mid-thought, and 100 for code-switching. `false` disables it.
- **Speaker label:** the streaming `Results` example in the docs shows no `speaker` field. The diarization page says streaming returns `speaker` (on words, presumably); confirm the exact placement with a live test (**UNCONFIRMED**).
- **Idle timeout:** the server closes with error `NET-0001` if it receives neither audio nor KeepAlive for 10 seconds. Send KeepAlive every 3-5 seconds. The server sends no reply to KeepAlive.
- **`CloseStream`:** the server processes the remaining audio, sends the final results and then a `Metadata` object, and closes the socket. The `Metadata` example shows `type`, `transaction_key` (deprecated), `request_id`, `sha256`, `created`, `duration`, `channels`.
- **`Finalize` message:** not on the pages read. **UNCONFIRMED** (though `from_finalize` appears in `Results`).
