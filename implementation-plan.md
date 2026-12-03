# Codie (formerly WalkieCodie) — Personal AI Assistant & Agent Control Plane Implementation Plan (v3)

## 1. What we're building

A mobile-first personal AI assistant (**Codie**, inspired by Tony Stark's Friday) built with **Flutter (iOS & Android)** and an always-on **Node.js / Fastify** backend, expanding WalkieCodie's remote coding-agent control plane into an all-around personal chief of staff.

### Core Capabilities
1. **Software Development (Built — Phases 0–9)**: Orchestrate **GitHub Copilot**, **Claude** (Managed Agents API Key, Claude Code Routines, & local Pro/Max CLI), and **Gemini** (Google AI Pro via Antigravity CLI) — submit prompts, stream live logs, review PR diffs, send follow-ups, retry failed runs, and approve/merge PRs.
2. **Proactive Plans & Reminders**: Track upcoming plans, deadlines, and calendar events; send proactive morning briefings and timely **FCM push reminders** when away from the desk.
3. **Inbox Triage When Busy (Email & WhatsApp)**: Read, prioritize, and summarize incoming emails and WhatsApp messages during focus/busy windows, highlight urgent action items, and prepare draft replies (**human tap confirmation always required before sending**).
4. **Documentation & Architecture Diagrams**: Draft technical/personal docs (Markdown) and generate system architecture/flow diagrams (**Mermaid / SVG**) viewable and shareable directly in the mobile app — or commit them directly into connected GitHub repositories.
5. **Conversational & Optional Voice UX**: Unified **Codie** home chat/intent router alongside the task dashboard so natural requests (`"What urgent messages arrived?"`, `"Remind me Friday 9am..."`, `"Draw auth flow diagram"`, `"Fix bug in repo X"`) dispatch cleanly.

> Note: Keep Phases 0–9 (`WalkieCodie` coding workflows) intact and additive; execute Phases 10–15 incrementally one phase at a time (developing locally first before TierHive VPS deployment).

---

## 2. Final tech stack

| Layer | Choice | Notes |
|---|---|---|
| Client (mobile) | Flutter (Dart) | Single codebase targeting Android & iOS |
| UI & Styling | Flutter Material 3 / Cupertino | Unified Codie chat + task/artifact/inbox views |
| State & data fetching | Riverpod + Dio | Reactive state caching and typed API client |
| Backend API & Orchestrator | Node.js + Fastify + TypeScript | Intent router, coding agent control plane, scheduler, connectors |
| Coding Agent Providers | Copilot Tasks API, Claude (API / Routines / CLI), Gemini (`agy` CLI) | Unified `AgentTaskProvider` interface |
| Assistant Reasoning / Docs / Diagrams | Configurable LLM provider (Gemini via `agy` / AI Pro, Claude, or API) | Intent classification, summarization, doc & Mermaid generation |
| Diagram Rendering | Mermaid (`flutter_svg` / WebView or backend `mermaid-cli` / Kroki) | Converts Mermaid/PlantUML into mobile-friendly SVG/PNG |
| Email Ingestion | IMAP (`imapflow` + App Password) or Gmail API (OAuth) | IMAP + App Password recommended for personal 24/7 use (avoids 7-day Gmail Testing token expiry) |
| Calendar Integration | Google Calendar API (OAuth 2.0) | Two-way schedule reads + confirmed event creation |
| WhatsApp Triage | Android `NotificationListenerService` *(recommended)* or optional `Baileys` bridge | Notification listener has zero WhatsApp ToS/ban risk; linked-device bridge is optional & read-only by default |
| DB | Postgres (Supabase) via Drizzle ORM | Encrypted credentials, tasks, memories, reminders, inbox summaries, artifacts |
| Scheduler / Polling | Node interval jobs / `node-cron` | Status polling with exponential backoff, reminder/briefing triggers, inbox sync |
| Realtime updates | WebSockets (`@fastify/websocket`, `web_socket_channel`) | Live task streams, assistant message deltas, status alerts |
| Push notifications | Firebase Cloud Messaging (`firebase-admin` + `firebase_messaging`) | Alerts for PR reviews, failures, scheduled reminders, and urgent inbox digests |
| Secrets storage | AES-256-GCM encrypted Postgres columns | Per-user PATs, API keys, IMAP passwords, OAuth tokens; mobile stores JWT in `flutter_secure_storage` |
| Hosting (backend) | **TierHive Maximum VPS** (4 GB RAM, 50 GB NVMe SSD) + PM2 + Caddy | Caddy provides automatic HTTPS/`wss://` reverse proxy; 2 GB swap recommended |

---

## 3. Monorepo structure

```
/repo-root
  /apps
    /mobile                    # Flutter mobile app (Codie / WalkieCodie)
    /backend                   # Fastify API server, WebSocket hub, pollers, Codie orchestrator & connectors
  /packages
    /shared-types              # Shared Zod schemas & TS types (providers, tasks, assistant, reminders, inbox, artifacts)
    /db                        # Drizzle schema + Supabase migrations
    /providers                 # Coding agent providers + local CLI/Git PR orchestrator
      provider.interface.ts
      local-git-cli.runner.ts
      github-copilot.provider.ts
      claude-routine.provider.ts
      gemini-antigravity.provider.ts
  package.json
```

---

## 4. Provider & Tool Abstractions

### Coding Agent Interface (`AgentTaskProvider` — Implemented)

```typescript
// packages/providers/src/provider.interface.ts

interface AgentTaskProvider {
  readonly id: 'github_copilot' | 'claude_routine' | 'gemini_antigravity';

  createTask(input: {
    repoFullName: string;
    baseBranch: string;
    prompt: string;
    userCredentials: ProviderCredentials;
    repoAccessToken?: string;
  }): Promise<{ providerTaskId: string }>;

  getTaskStatus(providerTaskId: string, creds: ProviderCredentials): Promise<{
    status: 'queued' | 'in_progress' | 'awaiting_review' | 'completed' | 'failed' | 'timed_out' | 'cancelled';
    prUrl?: string;
    activityLog?: TaskActivityEvent[];
  }>;

  sendFollowup(providerTaskId: string, prompt: string, creds: ProviderCredentials): Promise<void>;
  cancelTask(providerTaskId: string, creds: ProviderCredentials): Promise<void>;
}
```

### Codie Skill & Connector Modules (Phases 11–14)
- **Intent Router**: Classifies user prompts/voice commands into structured actions (`conversation`, `coding_task`, `reminder_manage`, `artifact_doc_diagram`, `inbox_briefing`).
- **Connector Adapters**: Modular read + draft-only interfaces for `EmailConnector` (`imapflow` / Gmail), `CalendarConnector` (Google Calendar), and `MessagingDigestConnector` (Android Notification Sync / optional `Baileys` bridge).
- **Artifact Service**: Generates and versions Markdown documents and Mermaid diagrams, optionally exporting/committing them to a chosen GitHub repo.

---

## 5. Data model (Postgres via Drizzle)

### Existing Tables (Phases 0–9)
- `users` (`id`, `github_user_id`, `github_username`, `avatar_url`, `encrypted_github_token`, `created_at`)
- `user_credentials` (`id`, `user_id`, `provider`, `encrypted_secret`, `created_at`)
- `repos` (`id`, `user_id`, `github_repo_id`, `full_name`, `default_branch`, `created_at`)
- `tasks` (`id`, `repo_id`, `user_id`, `provider`, `provider_task_id`, `status`, `prompt`, `pr_url`, `created_at`, `updated_at`)
- `task_events` (`id`, `task_id`, `type`, `payload`, `created_at`)
- `device_push_tokens` (`id`, `user_id`, `token`, `platform`, `created_at`, `updated_at`)

### Planned Codie Tables (Phases 10–14)
```
cli_runs                                   # Phase 10: persist LocalGitCliOrchestrator runs across VPS restarts
  id                text PK                -- e.g. agy_... / ccli_...
  user_id           uuid FK -> users.id
  provider          text
  repo_full_name    text
  base_branch       text
  branch_name       text
  repo_dir          text
  session_id        text nullable
  status            text
  pr_url            text nullable
  activity_log      jsonb
  updated_at        timestamptz

assistant_threads & assistant_messages     # Phase 11: Codie chat history & tool call audit
  id                uuid PK
  user_id           uuid FK -> users.id
  role              text                   -- 'user' | 'assistant' | 'system'
  intent            text                   -- 'chat' | 'coding' | 'reminder' | 'artifact' | 'inbox'
  content           text
  metadata          jsonb                  -- linked taskId, artifactId, reminderId, etc.
  created_at        timestamptz

reminders                                  # Phase 11: future plans, deadlines & recurring briefings
  id                uuid PK
  user_id           uuid FK -> users.id
  title             text
  notes             text nullable
  due_at            timestamptz
  recurrence_rule   text nullable          -- optional cron/RRULE
  status            text                   -- 'pending' | 'notified' | 'completed' | 'snoozed'
  source            text                   -- 'manual' | 'calendar' | 'email' | 'whatsapp'
  created_at        timestamptz

memories                                   # Phase 11: long-term user preferences & facts
  id                uuid PK
  user_id           uuid FK -> users.id
  category          text                   -- 'preference' | 'plan' | 'contact' | 'project'
  content           text
  created_at        timestamptz

artifacts                                  # Phase 12: generated docs & Mermaid/SVG diagrams
  id                uuid PK
  user_id           uuid FK -> users.id
  kind              text                   -- 'markdown_doc' | 'mermaid_diagram'
  title             text
  source_content    text                   -- Markdown or Mermaid definition
  rendered_svg      text nullable
  linked_repo_id    uuid nullable FK -> repos.id
  created_at        timestamptz

inbox_items                                # Phases 13–14: sanitized summaries of unread emails/WhatsApp
  id                uuid PK
  user_id           uuid FK -> users.id
  channel           text                   -- 'email' | 'whatsapp'
  external_id       text
  sender            text
  subject_or_chat   text nullable
  summary           text
  priority          text                   -- 'urgent' | 'normal' | 'low'
  draft_reply       text nullable
  received_at       timestamptz
  is_read_by_user   boolean default false
```

---

## 6. Auth & External Connections

1. **GitHub Login & Coding Credentials (Implemented)**:
   - GitHub OAuth session JWT + per-provider encrypted entries in `user_credentials` (`github_copilot` PAT, `claude_routine` API Key / Routine Webhook / Max CLI, `gemini_antigravity` AI Pro `agy` CLI).
2. **Email / Calendar Credentials (Phase 13)**:
   - Email stored per user in `user_credentials` (`provider = 'email_imap'` with encrypted `{ host, port, user, appPassword }`, or Gmail OAuth tokens).
   - Google Calendar stored with standard OAuth 2.0 refresh token (`provider = 'google_calendar'`).
3. **WhatsApp Ingestion (Phase 14)**:
   - Preferred on-device Android `NotificationListenerService` sends sanitized incoming message notifications directly over the user's existing authenticated JWT session (`POST /inbox/ingest/notification`).
   - Optional self-hosted `Baileys` session keys stored encrypted on the TierHive VPS if explicit linked-device history sync is opted into.

---

## 7. Backend API surface

### Implemented (Phases 0–9)
```
GET    /health
GET    /auth/github/login
GET    /auth/github/callback
GET    /me

GET    /credentials
POST   /credentials/:provider
DELETE /credentials/:provider

GET    /repos
GET    /repos/github
GET    /repos/github/:owner/:repo/branches
POST   /repos/connect

POST   /tasks
GET    /tasks
GET    /tasks/:id
POST   /tasks/:id/sync
POST   /tasks/:id/retry
GET    /tasks/:id/diff
POST   /tasks/:id/followup
POST   /tasks/:id/approve
POST   /tasks/:id/cancel
WS     /tasks/:id/stream

POST   /devices/push-token
DELETE /devices/push-token
GET    /usage
```

### Planned Codie Endpoints (Phases 11–14)
```
POST   /assistant/chat                  # Send prompt/command to Codie intent router
GET    /assistant/threads               # List conversation history
WS     /assistant/stream                # Live streaming Codie responses & tool updates

GET    /reminders                       # List upcoming plans/reminders
POST   /reminders
PATCH  /reminders/:id                   # Complete, snooze, or reschedule

GET    /memories                        # View/manage saved personal context
DELETE /memories/:id

GET    /artifacts                       # List generated docs & diagrams
POST   /artifacts/generate              # Create Markdown doc or Mermaid diagram
POST   /artifacts/:id/commit            # Optional: push doc/diagram to connected GitHub repo

GET    /inbox/digest                    # Filtered summary of WhatsApp + email while busy
POST   /inbox/sync                      # Trigger immediate email/calendar sync
POST   /inbox/ingest/notification       # Android on-device notification ingestion endpoint
POST   /inbox/:id/approve-reply         # Explicit user confirmation required to send drafted reply
```

---

## 8. Frontend (Flutter) structure

```
/apps/mobile/lib
  /core
    /auth
    /constants
    /network
    /notifications
    /storage
    /ui                         # Shared rootScaffoldMessengerKey & snackbar helpers
    /websocket
  /models                       # Task, Repo, Diff, Usage, Credential (+ future Reminder, Artifact, InboxItem)
  /providers                    # Riverpod providers
  /router/app_router.dart
  /screens
    /auth                       # Login, ConnectCopilot, ConnectClaude, ConnectGemini
    /dashboard                  # Codie Home / Dashboard, Repos, Usage (+ future Briefings, Reminders, Inbox, Artifacts)
    /task                       # TaskDetailScreen (live stream, diff review, approve/followup/cancel/retry)
  /widgets                      # ActivityFeed, DiffViewer, PromptInputCard, ProviderBadge, StateViews (+ DiagramViewer)
```

---

## 9. Environment variables / secrets checklist

```
# Backend (Phases 0–9 Implemented)
PORT=3000
HOST=0.0.0.0
NODE_ENV=production
DATABASE_URL
JWT_SECRET
CREDENTIAL_ENCRYPTION_KEY
GITHUB_OAUTH_CLIENT_ID
GITHUB_OAUTH_CLIENT_SECRET
GITHUB_OAUTH_CALLBACK_URL
FIREBASE_SERVICE_ACCOUNT_KEY
TASK_CREATE_RATE_LIMIT_MAX=10
TASK_CREATE_RATE_LIMIT_WINDOW_MS=60000
AGY_PATH                              # optional override on Linux VPS
CLAUDE_PATH                           # optional override on Linux VPS

# Backend Additions (Phases 11–14)
GOOGLE_CALENDAR_CLIENT_ID             # optional if using Calendar OAuth
GOOGLE_CALENDAR_CLIENT_SECRET
CODIE_LLM_PROVIDER                    # default reasoning backend for summaries/docs/diagrams

# Mobile (--dart-define)
API_BASE_URL
WS_BASE_URL
```

---

## 10. Phased build plan

### WalkieCodie Foundation (Completed)
- **Phase 0 — Repo scaffolding**: Monorepo, TS configs, Drizzle Postgres schema, Fastify health endpoint, Flutter shell. ✅
- **Phase 1 — GitHub login**: OAuth flow, JWT session, `/me`, `/repos`, Flutter deep-link login & repo/branch picker. ✅
- **Phase 2 — Copilot credential + provider**: Encrypted PAT storage, `GithubCopilotProvider` (`createTask`, `getTaskStatus`, `cancelTask`). ✅
- **Phase 3 — Task creation + polling**: `POST /tasks`, `TaskPoller`, `task_events` audit log, mobile composer & list. ✅
- **Phase 4 — Diff retrieval + review UI**: `GET /tasks/:id/diff`, Octokit proxy, mobile `DiffViewer`. ✅
- **Phase 5 — Approve / follow-up / cancel**: PR merge (`squash`/`merge`/`rebase`), `@copilot` follow-up comments, cancel controls. ✅
- **Phase 6 — Live activity feed + WebSocket**: `@fastify/websocket`, `TaskStreamHub`, Flutter live timeline updates. ✅
- **Phase 7 — Push notifications + usage**: `device_push_tokens`, Firebase Admin SDK alerts, `GET /usage` & `UsageScreen`. ✅
- **Phase 8 — Multi-provider expansion**: `ClaudeRoutineProvider` (API Key, Routine Trigger, & Pro/Max CLI) + `GeminiAntigravityProvider` (Google AI Pro `agy` CLI) + 3-way mobile provider picker + `POST /tasks/:id/retry`. ✅
- **Phase 9 — Polish / hardening**: Sliding-window per-user rate limiter (`429`), poller exponential backoff & failure surfacing, empty/loading/error UI polish, provider status guidance, Flutter `_dependents.isEmpty` lifecycle fixes. ✅

### Codie Expansion (Local-First Sequence, Then TierHive Deployment)
- **Phase 10 — Local CLI Run Persistence (`cli_runs`)**
  Persist `LocalGitCliOrchestrator` run state (`cli_runs` table in Postgres) so active/finished `agy` and `claude` workspaces survive local backend restarts cleanly, reconcile interrupted runs on startup, and support follow-ups after restarts.
- **Phase 11 — Codie Assistant Brain, Memory & Proactive Reminders**
  Rebrand the mobile shell to **Codie** with a conversational assistant tab routing between general Q&A, coding tasks, memory saves, and reminder scheduling. Add Postgres `assistant_messages`, `reminders`, and `memories` tables plus a background scheduler sending **FCM** plan reminders and morning briefings. *(Optional follow-on: push-to-talk voice input & TTS responses.)*
- **Phase 12 — Documentation & Diagram Generation**
  Add Markdown documentation & **Mermaid** diagram generation (`POST /artifacts/generate`) backed by user-configured Claude/Gemini quota, render crisp zoomable SVG diagrams inside Flutter, and support one-tap export/commit to a selected GitHub repository.
- **Phase 13 — Email Triage & Google Calendar Sync**
  Add read-only email synchronization (`imapflow` + App Password recommended, plus optional Gmail OAuth) and **Google Calendar** sync for tracking plans/meetings. Codie summarizes unread messages when busy, highlights urgent items, links deadlines into `reminders`, and prepares draft replies (never sending without explicit tap confirmation).
- **Phase 14 — WhatsApp Catch-up & Busy Digest**
  Implement on-device Android `NotificationListenerService` capture (encrypted sync to `POST /inbox/ingest/notification`, zero WhatsApp ban risk) to summarize missed personal WhatsApp messages/groups while busy — with an optional isolated VPS `Baileys` bridge toggle clearly gated as read-only unless user confirms any drafted reply.
- **Phase 15 — TierHive VPS Deployment & Signed Release APK (Moved to Later)**
  Deploy `apps/backend` on the TierHive Maximum VPS (4 GB RAM, 50 GB NVMe, 2 GB swap, PM2, Caddy auto-HTTPS/`wss://`), log in CLI providers on the VPS, update GitHub OAuth callbacks, and build the signed release Android APK.

---

## 11. Security & Safety Checklist

- Encrypt all user credentials (PATs, API keys, IMAP app passwords, OAuth tokens) at rest with AES-256-GCM; decrypt only in memory per request/job and never return secrets to clients.
- Enforce per-user rate limits on task creation, assistant generation endpoints, and external connector syncs.
- **Prompt Injection Isolation (Phases 13–14)**: Treat all incoming email bodies and WhatsApp notifications as **untrusted data** during summarization — strip/deny direct tool invocation from untrusted message text so malicious messages cannot trigger code edits, PR merges, or outgoing replies.
- **Manual Confirmation Gate**: Never auto-merge PRs, never auto-send emails, and never auto-send WhatsApp messages — every external write/send action requires an explicit user confirmation tap on mobile.
- Store mobile session JWT in `flutter_secure_storage` (Android KeyStore / iOS Keychain) and audit all task & connector actions in Postgres.

---

## 12. Explicitly out of scope for now

Multi-user workspace sharing/teams, automated unattended outbound email/WhatsApp replies without user confirmation, multi-repo edits in a single coding run, custom diff syntax theme editors, and in-app billing.
