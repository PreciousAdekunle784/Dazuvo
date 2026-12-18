# DAZUVO AI workspace: design analysis and direction

## 1. Research, and its limits

On 18 December 2026 I loaded ChatGPT, Perplexity and Gemini as a signed-out
visitor, at 1440×900 and 390×844, and studied the screenshots.
- **Claude:** sends signed-out visitors to a bot check on its sign-in page, so I couldn't inspect its product.
- **No conversations:** I didn't send messages to any of these products.
- **What comes from memory:** everything about conversation views, documents and projects. It is approximate.

**Observed directly (signed out)**
- **Sidebar.** All three use a light grey sidebar, 260–290 px wide, with a collapse control at its top right.
  - "New chat" or "New session" comes first, followed by a short list of icon-and-label destinations.
  - Perplexity shows honest empty states ("No projects", "No recent sessions").
- **Welcome.** All three centre a one-line question as the headline: "Where should we begin?", "What do you want to know?", "Hi, I'm Gemini. Where should we start?"
- **Composer.** It sits directly under the headline: rounded, white, with "+" on the left for attachments, voice on the right, and a send or voice button.
  - **Perplexity:** adds Search/Computer mode pills and a model menu inside the composer.
  - **Gemini:** puts Chat/Task pills under the composer.
- **Phone.** Menu at top left, brand centred, account action at top right.
  - **Gemini:** docks the composer at the bottom, within thumb reach.
  - **ChatGPT and Perplexity:** keep the composer centred.
- **Atmosphere.** ChatGPT and Perplexity are near-white and neutral. Gemini adds a soft blue radial glow behind the composer.

**From memory (not inspected now)**

| Product | What works | What doesn't carry over |
| --- | --- | --- |
| ChatGPT | Replies are flat prose in a narrow column, with actions on hover. History is one click away. Tools sit behind "+". | History is an undifferentiated list. You can't see what the model knows about you. |
| Claude | Projects give conversations explicit context. Long outputs open beside the chat, so the thread stays navigable. | Split view crowds laptop screens. The context lives in settings, not where you write. |
| Perplexity | Answer first, with the question as the heading. Numbered sources and inline citations. | Source cards compete with the answer. |
| Gemini | Attachments are first-class, with previews and clear removal. | Generic suggestion chips that aren't about your work. |

**What this means for DAZUVO**
- **The centred greeting over a composer is the shared default of all three.** DAZUVO's welcome is left-aligned and asymmetric, so it doesn't read as a fourth copy.
- **What's worth keeping:** a quiet light sidebar with a collapse control, honest empty states, attachments behind one control, and a composer docked within thumb reach on phones.

**Principles taken forward**
1. One focal object per screen (the composer, then the answer).
2. Show the context where you write, not in settings.
3. Separate documents from conversation, so long work doesn't bury the thread.
4. Provenance is part of the answer, not an add-on.
5. Attachments are visible objects you can remove.
6. History is organised by workspace and searchable.

## 2. DAZUVO's direction: "the working brief"

Other AI products present a chat with a general assistant. DAZUVO is a working
session with a strategist who has already read your business. The interface
should feel like writing a brief on an annotated working document, not like
texting.

**Business Brain switch.** The composer carries one switch, "Business Brain";
hovering it says what DAZUVO will draw on ("Acme Coffee · 3 offerings ·
audience: café owners", or "Business Brain is empty"). The context panel,
opened from the conversation header, lists each section with a lime tick when
filled. (Until December 2026 a context line with ticks sat above the text in
conversations; it was removed with the chat layout below.)

**Conversation: a chat layout.** (Changed in December 2026 at the owner's
request, from an annotated-document layout with margin labels and the prompt
set as a heading.)
- **Your messages:** right-aligned bubbles on the sunken grey; the send time shows on hover. Attachments sit above the bubble.
- **DAZUVO's replies:** plain prose across the column, under a quiet line: the mark (which follows the reply's state), "DAZUVO", then the model and how it was chosen.
- **Actions:** icon buttons under each reply: copy, retry on the latest, and "Open as document" for long or structured replies.
- **One column:** the thread and the composer share a centred 760px column; the header has no rule beneath it.
- **Composer:** a rounded box docked at the bottom; the text above, then attach, the Business Brain switch, Research when available, the model menu, the microphone and send or voice.
- **Long or structured replies:** open in a document view beside the thread on wide screens, and full-screen on small ones.

**Welcome: one thing to do.** (Simplified in December 2026; it used to carry
a task list, recent work and setup progress.)
- **Only:** the mark, a greeting with the person's first name ("Good afternoon,
  Ada"), one question ("What would you like to work on today?") and the
  composer, centred in the sheet and sitting a little above the middle.
- **Beneath the composer:** the Business Brain switch on the left and the model
  menu on the right.
- **Elsewhere:** recent conversations are in the sidebar; setup progress is on
  the Business Brain page and in the account menu; projects and files have their
  own pages.
- **Without AI:** the composer is flat, dashed and disabled, with one line in its
  control row ("AI isn't connected yet") and a disabled send button. No
  explanations below it.

## 3. Tokens

The existing brand tokens (`src/ui/styles/tokens.css`) are kept and extended.

| Role | Value | Use |
| --- | --- | --- |
| Canvas | `#f5f5f3` | Sidebar and the frame around the sheet |
| Sheet | `#ffffff` | The working area: one inset white sheet |
| Ink | `#14161a` | Headlines, prompts, primary buttons |
| Graphite | `#2b2f36` | Body text in replies |
| Lime | `#82ea0e` | Signal only: context ticks, active-nav marker, generating indicator |
| Lime ink | `#3a6f00` | Lime-family text on light surfaces |
| Line | `#e6e6e2` | Hairlines. Used sparingly, with spacing doing most of the work |

**Type**
- **Funnel Display (500):** welcome headline and prompt headings.
- **Instrument Sans:** UI and reply prose (16px / 1.65).
- **Geist Mono:** margin labels, metadata, source numbers, keyboard hints.

**Motion**
- **Timing:** one easing curve (`--e-out`) and two durations (140 ms, 260 ms).
- **Signature movement:** while generating, a lime hairline travels along the top edge of the composer.
- **Elsewhere:** the sidebar width animates, the panel slides, and messages fade up 6 px.
- **Reduced motion:** everything becomes instant, and the generating indicator is a static lime bar beside "Thinking…" (or "Researching…").

## 4. Layout

```
≥1280   ┌ sidebar 264 ┬──────── sheet ─────────────────┬ panel 340 (optional, pushes) ┐
        │ New · Search│  margin 112 │ thread (68ch)    │ Business Brain / project /   │
        │ Intelligence│             │                  │ files / sources              │
        │ Research…   │  [composer · context line]     │                              │
        A document view, when open, takes ~48% of the sheet beside the thread.
1100+   sidebar 264 (collapsible to a 60px rail, remembered); panel and document overlay
768+    sidebar is a 60px rail with the DAZUVO mark; panel overlays
<768    top bar (menu · logo · new); drawer for navigation; composer docked at the
        bottom (safe-area aware); panel and document view are full-screen sheets
```

**Sidebar**
- **Primary:** New conversation, Search (⌘K), Intelligence (home).
- **Workspace:** Research, Projects, Library, Business Brain.
- **Recent:** the latest conversations, plus a Saved filter.
- **Account:** workspace switcher, profile menu (settings, team, admin, sign out).
- **Planned modules** (Strategy, Creative Studio and so on) leave the sidebar. Their pages remain, reachable from search.

## 5. Being honest about what works

DAZUVO's own model server isn't running yet, so production has no available model. The platform is built to connect to it (see ARCHITECTURE.md §8) and, until then:
- **The composer** shows a clear "AI isn't connected yet" state: the text box is disabled and there is no send button. The note links to the Business Brain, which is useful work today.
- **Composer controls:** Attach and Research mode appear only when an available model supports them. The model menu, microphone and voice mode appear only when models and speech services are configured. Controls for missing capabilities are never shown.
- **Suggestions** go to things that work today, such as filling in a Business Brain section or planning work as a project. Once a provider is connected, they become prompt starters grounded in the Brain.
- **Conversations, history, search, rename, saving, archive, delete, streaming, stop and retry** are fully built and saved to the database. They are tested end to end with a development-only test provider. That provider is refused in production and is never presented as AI.

## 6. What was built

| Area | Where | Notes |
| --- | --- | --- |
| Shell | `src/features/workspace/Shell.tsx`, `src/ui/styles/workspace.css` | Sidebar: one quiet list (new conversation, search, Intelligence, Research, Projects, Library, Business Brain), recent conversations when there are any, then workspace and account; rail, mobile drawer, inset sheet. The rail choice is a cookie, so the first render is right. |
| Welcome | `src/features/intelligence/Welcome.tsx` | Centred: mark, greeting, one question, composer. Nothing below. |
| Composer | `Composer.tsx` | In conversations: one rounded box, with the Business Brain switch in its bottom bar. On the welcome screen: the switch and the model menu sit beneath the box. Attachments (drop, paste, pick; private uploads), Chat/Research only when the provider can search, dictation and voice mode when configured, send/stop, Enter to send on desktop. |
| Conversation | `ConversationView.tsx`, `ConversationHeader.tsx` | Chat layout (your bubbles right, replies as prose), streaming over NDJSON, stop keeps partial text, retry of the latest reply, copy, inline rename, save, archive, delete (also from the sidebar's Recent list). An empty provider reply is shown as an error, never a blank answer. |
| Document view | `DocumentView.tsx` | Long or structured replies open beside the thread (full screen on smaller screens) with an outline, copy and Markdown export. |
| Context panel | `ContextPanel.tsx` | Brain completeness and key facts, project link, files and sources used in the conversation. |
| History | `/app/intelligence`, `/app/research`, `/app/library` | Recent / Saved / Archived, search over titles and message text, research list, saved conversations in the Library. |
| Data | `supabase/migrations/20261219000100_conversations.sql` | Conversations private to their creator; users can only write their own turns; replies are written by the server; one streaming reply per conversation. |

Tested by `tests/e2e/intelligence.spec.ts` (with the labelled test provider) and
`tests/e2e/ai-off.spec.ts` (the state production is in today), plus 17 database tests
in `supabase/tests/database/04_conversations.test.sql`.


## 7. Signature mark, model choice and voice

**The mark as the AI's presence.** The official DAZUVO mark is split, pixel for
pixel, into its two parts (the lime arrow and the dark D) by
`scripts/split-mark.py`, which checks that the two layers recombine into the
original exactly. Nothing is redrawn or recoloured. `src/ui/DazuvoMark.tsx`
animates the layers with the Web Animations API, always continuing from where
the motion currently is, so state changes never jump or restart:

| State | Motion |
| --- | --- |
| idle | at rest |
| welcome | the D settles in; the arrow travels in from the left and lands |
| thinking | the arrow draws back and returns on a slow sway; the D dims slightly |
| generating | the arrow pushes forward and the D nudges with it, a quicker pulse |
| complete | settles to rest from wherever it was |
| error | the arrow stops short and the mark dims, once (no loop) |

The mark labels each DAZUVO reply. It follows the reply's real lifecycle
(waiting → thinking, text arriving → generating, finished / stopped → rest,
failed → error), not individual tokens. In voice mode it is the large centre
element. With reduced motion (the device setting or the person's own setting)
it stays still, and the state is given in words.

**Arrival.** The first time someone reaches the welcome screen in a browser
session: the mark arrives, then the greeting for their local time of day and
first name, then "What would you like to work on today?", then the composer
(focused), under a second in all. Later visits in the
session, and returning to the screen, get a 240 ms fade. Nothing is held behind a
loader.

**Model menu.** "Auto" by default, in the composer's bottom bar (beneath the composer on the welcome screen). It lists
DAZUVO Auto and the enabled models in Fast / Reasoning / Creative groups, each
with what it's for, what it can do (reads files, web research, context size) and
"Unavailable right now" where an enabled model can't be reached. Keyboard:
arrows, Home/End, Enter, Escape. If the conversation's model becomes
unavailable, the composer says so and offers DAZUVO Auto; it never switches by
itself. Each reply's label names the model that wrote it and, for Auto, which
route it took.

**Dictation.** The microphone in the composer records with a live waveform and
duration, Cancel and Done. "Transcribing…" shows the mark thinking. The words
land in the composer to edit. Errors say what to do: blocked permission, no
microphone, unsupported browser, failed transcription.

**Voice mode.** A dark full-screen space (the reversed mark on ink) with one
phase label (Listening, Transcribing, Thinking, Speaking, Microphone off), a
lime waveform following your voice or DAZUVO's, and three controls: microphone
on/off, the main action (Send / Interrupt / Try again) and End. The transcript
can be shown at any time. Ending returns to the same conversation, where the
spoken turns are ordinary messages.

| Area | Where |
| --- | --- |
| Mark | `public/brand/mark-*.png`, `src/ui/DazuvoMark.tsx` |
| Arrival | `Welcome.tsx`, `src/lib/greeting.ts`, `.dz-intro*` in `workspace.css` |
| Model menu | `src/features/intelligence/ModelPicker.tsx` |
| Dictation | `src/features/voice/recorder.tsx`, `Composer.tsx` |
| Voice mode | `src/features/voice/VoiceMode.tsx` |
| Preferences | Settings → AI & voice |
| Governance | `/admin/ai` |

Tested by `tests/e2e/models.spec.ts`, `voice.spec.ts` and `ai-admin.spec.ts`
against `tests/mock-model-server.mjs` (a stand-in with the model server's API that
is not AI and echoes the model it was asked for), and by 24 database tests in
`supabase/tests/database/05_ai_models.test.sql`.
