# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Any team that meets often and needs what was decided and promised in a meeting captured and acted on: product and dev teams, agencies, ops, client services. The person who runs the meeting (a lead, PM or organizer) sends the notetaker, then reviews what the AI pulled out and approves it. Teammates follow the live transcript, read reports, search past meetings and work their tasks on the board.

Meetings are often multilingual: English, French, Arabic and Moroccan Darija, sometimes mixed within one sentence.

## Product Purpose

Saidso records or joins a meeting, transcribes it, and turns the conversation into decisions, requirements and tasks, each one linked to the moment it was said. People review and approve; only approved tasks reach the board. Success means nobody leaves a meeting wondering who owns what, and every item can be checked against the recording in one click.

## Positioning

Verified, not guessed. The LLM proposes; deterministic code verifies. Every item cites transcript lines, owners must be provable from what was said (otherwise the item stays unassigned and is flagged), dates are computed from the spoken phrase rather than generated, and urgency counts as stated only when someone stated it. A person has the last word: re-running the AI never overwrites anything a human approved or edited. Other notetakers summarize; Saidso shows its evidence.

## Operating Context

- **Capture:** a Playwright notetaker bot joins Google Meet as a visible participant (pasted link or calendar auto-join), or the browser records a call tab plus mic, an in-room laptop mic, an uploaded file, or a pasted transcript / VTT.
- **During the call:** a live transcript with speaker names streams to anyone who has the meeting open, a second or two behind. Bot status runs Starting → Joining → Waiting to be admitted → Taking notes → Done.
- **After the call:** a report (summary, decisions final vs provisional, requirements by module, problems, blockers, open questions, follow-ups) lands as *pending review*. The reviewer approves in bulk or edits item by item, playing back the quoted moment.
- **Afterwards:** a task workspace (kanban, list, calendar) with comments, history and AI-vs-manual badges; search across meetings; Markdown export.
- Workspaces with members and viewers; admins manage the bot account, calendar auto-join and a System check in Settings.

## Capabilities and Constraints

- Live STT: Deepgram Nova-3 streaming (local Whisper fallback; AssemblyAI optional). Batch STT: local Whisper by default. LLM extraction via OpenRouter.
- The bot needs its own Google account and only supports Google Meet today; Teams and Zoom web are recorded through tab capture.
- Terminology in use: *meeting*, *report*, *review*, *pending*, *approve*, *flagged*, *evidence*, *notetaker*, *workspace*, *task board*.
- Roadmap, not shipped: Teams/Zoom bot, in-call Chrome extension panel, memory across meetings and "ask your meetings" chat, Jira/Linear/Slack/GitHub integrations, desktop app.
- **Undecided:** distribution model (hosted SaaS, self-hosted or internal). Don't design pricing, plans or sign-up funnels as if it were settled.

## Brand Commitments

- Name: **Saidso**. Tagline in use: "Talk. We take the notes." (`docs/banner.svg`).
- The notetaker is visible, never hidden: it joins under its own name, announces itself in the chat, and anyone can remove it. Copy and UI never present it as covert.
- Voice: plain, direct, honest about uncertainty. Says "unassigned" or "flagged" rather than guessing.

## Evidence on Hand

- Screenshots of the current app in `docs/screenshots/` (report, review tasks, transcript, capture, search, overview, sign-in, board).
- A scripted 50-second sample meeting (`make sample` → `samples/sample_meeting.wav`) and a demo seed (`scripts/seed_demo.py`), with real model output shown in the README's accuracy table.
- **Absent:** customers, testimonials, usage metrics, benchmarks, pricing. Future work must not invent them.

## Product Principles

1. **Evidence before claims.** Anything the AI produced is shown with the words it came from and a way to hear them.
2. **Uncertainty is visible, not hidden.** Unassigned, flagged and AI-suggested states are first-class, never smoothed over.
3. **Humans approve; review comes first.** The fastest path through the product is checking and approving what's pending.
4. **Speech and interface stay distinct.** What someone said must never be confused with what the app says.
5. **Multilingual by default.** Arabic script, Darija and French sit alongside English without degrading.

## Accessibility & Inclusion

- Mixed scripts and directions: Arabic (RTL) quotes appear next to Latin-script Darija, French and English.
- Works at 375 px with no horizontal scroll; keyboard focus always visible; reduced motion respected.
