# Meeting Copilot — full design brief for Google Stitch

Paste section 1 (product + design system) first, then one screen prompt at a time from section 3.
Upload the matching screenshot from `docs/screenshots/` with each screen prompt so Stitch keeps the content and layout.

---

## 1. Product context (paste this first)

**Meeting Copilot** is a web app (desktop-first, responsive down to mobile) that turns meetings into checked decisions and tasks.
A notetaker bot joins a Google Meet call (or you record a browser tab, record the room, upload audio, or paste a transcript).
The AI transcribes it, then writes a structured **report**: summary, discussion, decisions, ideas, features, problems, tasks, assignments, deadlines, Q&A, pending items, follow-ups.
**Every extracted item links back to the exact quote and timestamp in the transcript**, and a human must approve, edit or reject each item before tasks are published to a Kanban board.

Users: small product/engineering teams. Roles: Owner, Admin, Member, Viewer. Multi-workspace.
Languages: English, French, Moroccan Darija (Arabic script and Latin), so layouts must handle RTL quotes and mixed scripts.

Core promise: "Every decision and task links back to the moment it was said, so you can check it before it reaches the board."

## 2. Current design system ("marked-up minutes")

The concept: the app looks like printed meeting minutes that someone marked up with a highlighter.

**Typography**
- UI text: *Schibsted Grotesk* (variable, sans). Page titles 30px bold, tight tracking (-0.02em). Body 14–15px.
- Anything a person actually said (transcript lines, evidence quotes): *Newsreader* (serif, optical sizing, italic for quotes). Speech must never look like UI.
- Timecodes (00:23): tabular numerals, semibold, in the primary green.

**Colours — light**
| Token | Hex | Use |
|---|---|---|
| background | #f3f5f1 | main content area (warm grey-green paper) |
| sidebar | #e9ede6 | left nav and app frame |
| card | #ffffff | cards, panels |
| foreground | #17201d | text |
| muted-foreground | #5b6762 | secondary text |
| border | #d8ded5 | hairlines |
| primary | #1f5d50 | spruce green: buttons, active state, focus, timecodes |
| mark | #f6d55c | highlighter yellow: evidence, search hits, review counts — the one loud element |
| success | #2c7a4b | "Ready" status |
| warning | #a86d12 | AI warnings, priority, flagged items |
| live / destructive | #d4402f / #c2412f | only for live recording and delete |

**Colours — dark**: background #111614, sidebar #0c110f, card #171e1b, foreground #e5ebe7, muted #95a39c, border #2a3530, primary #6cc2a8, mark #d9b23c (at 30% strength), live #f0634f.

**Shape and motion**: radii 6/8/10/14px. Very flat: hairline borders, almost no shadows. Highlighter mark is a yellow band behind text (14%–90% of line height). One signature animation: the highlight "draws in" left-to-right. Red pulsing dot for live recording. Icons: Lucide, 16px.

**App frame**: 256px left sidebar on the sidebar colour; content area is a lighter rounded panel (top-left radius 16px, hairline border) inset 8px from the top. On mobile the sidebar becomes a slide-in drawer with a 56px top bar.

**Sidebar contents (top to bottom)**: workspace switcher (green square logo with audio-wave icon, workspace name, role, chevron) · "+ New meeting" primary button with a square bot-icon button beside it ("Send notetaker") · nav group 1: Overview (with yellow review-count badge), Meetings, Tasks · divider · Projects, Search meetings · divider · Team, Settings · bottom: user avatar, name, email (menu: theme Light/Dark/System, Sign out). Active item = white pill with a 3px green bar on the left edge.

**Shared components**: primary/outline/ghost buttons, status badges (Draft grey, Processing, Ready green, Failed red), priority badges (Low/Medium/High/Urgent), confidence chips ("90%"), avatars with initials on muted colours, stacked avatar groups, underline tabs with icons, selects, date inputs, dialogs, right-side drawer, dropdown menus, skeleton loaders, empty states with icon + title + one line + action.

## 3. Screens (one Stitch prompt each)

### 3.1 Sign in / Create account (screenshot: signin.png)
Split screen. Left half: deep spruce (#163330-ish) panel with the logo and "Meeting Copilot" top-left; centred, a large serif quote — timecode "00:23 · Ahmed" above "“Mohamed, can you handle the **authentication API** by Friday?”" with "authentication API" highlighted in yellow; below it a translucent card showing the resulting task ("Handle the authentication API — Mohamed, due Friday, from the 00:23 mark") with a yellow check icon; bottom-left a line of muted copy with the core promise. Right half: paper background, form centred: "Sign in", subtitle "Pick up where your last meeting left off.", Email, Password, full-width green "Sign in" button, "New here? Create an account". Register adds Name and Timezone. Onboarding "Create a workspace": Workspace name + Timezone.

### 3.2 Overview / home (screenshot: overview.png)
Title "Good morning, Ahmed", subtitle "19 extracted items are waiting for you to check against the transcript." Actions top-right: outline "Send notetaker", primary "New meeting". Two columns (main + 340px right rail).
- Main: **Reports to review** — card list, each row has a big yellow-highlighted count (18), meeting title, "items to approve, edit or reject", arrow icon. **Recent meetings** — rows with date + time stacked on the left, title + duration ("4 min" / "No recording yet"), status badge on the right; "All meetings" link. **Latest decisions** — decision text with a left rule, meeting name and review state beneath.
- Right rail: card **Your tasks** ("Open board" link, empty "Nothing is assigned to you."), **Next two weeks** (amber date + task title). **Activity** feed: timestamp column + "**Ahmed** sent the notetaker to a meeting".

### 3.3 Meetings list
Title "Meetings", subtitle "Each meeting becomes a report you can check line by line against the transcript." Search field "Find a meeting", project filter, "Clear filters". Table/list of meetings: title, date, duration, participants avatars, project, status badge. Empty state "Record your first meeting". "Send the notetaker to a call" dialog: Title ("Weekly product sync") + Google Meet link field, hint "Paste a link like meet.google.com/abc-defg-hij", Cancel / Send.

### 3.4 New meeting
Title "New meeting", subtitle "Say who is coming so speakers and task owners are matched to real people." Form: Title (placeholder "Sprint planning: authentication"), Date and time, Meeting timezone, Language (English / French / Darija), Project. Section **Who is attending**: toggle chips for team members plus "Add a guest by name" input; note "Team members can be given tasks. Guests are recognised as speakers only." Buttons: Cancel, "Create and choose capture".

### 3.5 Meeting — capture (screenshot: capture.png)
Back link "← Meetings", title "Weekly product sync" + Draft badge, meta row (date, "Not recorded yet", "No participants yet"), ··· menu. One large card: "How do you want to capture this meeting?" with 5 icon tabs: **Send notetaker** · Record a call tab · In the room · Upload a recording · Paste a transcript.
- Send notetaker: Google Meet link input + "Bot name in the call" input, "Send notetaker" button, then three icon bullets explaining the bot (joins with camera/mic off, someone may need to click Admit, leaves when everyone leaves).
- Record a call tab / In the room: live recorder — big record button, red pulsing LIVE dot, elapsed timer, level meter, Stop; Chrome-only note.
- Bot in progress state: status steps (joining → waiting to be admitted → in call → leaving → processing).
- Processing state: progress through transcribe → diarize → analyse.

### 3.6 Meeting — Report tab (screenshots: report.png, review-tasks.png) — the most important screen
Header: back link, title "Auth planning (sample audio)" + Ready badge, meta (date, duration, stacked avatars + names), "Export Markdown" button, ··· menu. Tabs: **Report** | Transcript.
- Sticky review bar (card): "**15 items to review**" in yellow highlight, "1 flagged for a closer look", primary "✓✓ Approve 14 unflagged".
- Body = numbered sections with large section numbers in the left margin and a hairline under each heading: 1 Meeting overview (Date, Length, Timezone, Participants with avatars) · 2 Executive summary (serif-free paragraph, then two columns Objectives / Outcomes bullets) · 3 Discussion · 4 Decisions · 5 Ideas · 6 Features · 7 Problems · 8 Tasks & action items · 9 Assignments · 10 Deadlines · 11 Q&A · 12 Pending · 13 Follow-ups · 14 References.
- **Item card**: title, detail, fields, AI warning chip in amber ("⚠ AI: No specific owner assigned; described as 'someone'."), evidence line = green timecode "00:28" + speaker name + italic serif quote in yellow highlight (click jumps to the transcript). Actions: Edit, Reject, Approve. Flagged items have an amber left border. Confidence chip ("90%").
- Tasks section: "2 draft tasks: check the owner and date, then publish" with select-all checkbox and "Publish to board" button. Draft task cards have editable title, Assignee select, due date (with "Said “tomorrow”" hint under it), Priority select, approve/discard icons. Below: "Already on the board" list (title, owner, status chip).
- Right rail: sticky "In this report" table of contents — numbered section names with item counts (greyed "none" when empty), "Show rejected items" checkbox.

### 3.7 Meeting — Transcript tab (screenshot: transcript.png)
Card with "Search what was said" input, audio player bar (play, time, scrubber, volume). Transcript: speaker name in green semibold above a group of lines; each line = timecode column + serif text. Currently playing line highlighted; clicking a line seeks audio. Right panel card **Who is speaking**: "Match each voice to a participant. Re-run the AI analysis afterwards so the report uses the right names." For each detected speaker: label, "Not confirmed" chip, select to map to a person.

### 3.8 Tasks (screenshot: board.png)
Title "Tasks", subtitle "Tasks approved from meetings, plus the ones you add yourself.", primary "New task". Toolbar: segmented view switch **Board / List / Calendar**, "Assigned to me" toggle, filters (All assignees, All projects, Any priority, From anywhere = meetings/by hand).
- Board: columns To Do (grey dot), In Progress (green), In Review (purple), Blocked (red), Done — each a tinted rounded column with count; cards show title, priority badge, due date, sparkle icon if AI-extracted, assignee avatar. Drag and drop.
- List: grouped table. Calendar: month grid with tasks on due dates, prev/next month.
- **Task drawer** (right side sheet): title, "Picked up from a meeting" / "Added by hand", fields Status, Assignee, Priority, Due date, Project, Description; **What was said** (evidence quote with timecode, link to meeting); dependencies/blockers; Comments with "Write a comment or progress update" + "Post comment"; History log.

### 3.9 Search meetings (screenshot: search.png)
Title "Search meetings", subtitle "Find what was said, decided or promised in any meeting, and jump to the moment it happened." Large search input. Two columns: **Said in meetings** (cards: meeting title, date, timecode on the right, speaker + serif quote with yellow-highlighted matches) and **Decisions, features and tasks** (cards: type chip like "Key Point" / "Decision", title with highlighted match, meeting + date).

### 3.10 Projects
Title "Projects", subtitle "Keep related meetings and tasks together. A project description is given to the AI as background." Grid of project cards: name, description, meetings count, "Tasks done" progress bar. "New project" dialog (Name, Description). Empty state "Create your first project".

### 3.11 Team
Title "Team", subtitle "The people in your meetings. Tasks can only go to someone listed here, and nicknames help the AI recognise them." Member list: avatar, name, email or "No account", nicknames/spellings chips, role badge (Owner/Admin/Member/Viewer), edit/remove. Add/Edit dialog: Name, Email (optional), Nicknames and spellings, Role with descriptions (Admin: also manages the team and projects · Member: records meetings, reviews, manages tasks · Viewer: can read everything). Empty "Start by adding your teammates".

### 3.12 Settings
Title "Settings", subtitle "Workspace details, appearance, and how your data is handled." Sections: **Workspace** (Name, Default timezone, "Save workspace"), **Appearance** (Theme: Light / Dark / Match system, "Only on this device."), **AI and privacy** (which models run, where audio is stored, retention).

## 4. What to ask Stitch for

> Redesign this app keeping the information architecture and content above. Keep the core idea that evidence (quotes + timecodes) is visually distinct from UI and that the review flow (approve / edit / reject, then publish tasks) is the hero. Make it feel more premium and modern, improve hierarchy and density on the Report screen, and make the Overview more glanceable. Provide light and dark versions, desktop 1440px and mobile 390px.
