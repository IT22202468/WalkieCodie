# Remote AI Coding Agent Control Plane — Implementation Plan (v2)

## 1. What we're building

A mobile app (iOS and Android, built with Flutter) that acts as a control-plane UI over **hosted coding agent APIs** — GitHub Copilot's coding agent and, later, Claude Code Routines / Managed Agents. We do not run our own agent loop, sandbox, or queue. The provider (GitHub or Anthropic) does that. Our job is:

1. Let the user connect GitHub and pick a repo
2. Send a prompt, which we forward to the chosen provider's task API
3. Poll/stream the provider for status and activity
4. Show the resulting PR/diff for review
5. Let the user approve, request changes (follow-up prompt), or cancel
6. Give this a genuinely good mobile UX: push notifications, live status, usage visibility — the part hosted providers don't offer

**v1 targets one provider only: GitHub Copilot coding agent (Tasks API).** The backend is built with a provider-abstraction layer from the start so Claude Code Routines can be added in a later phase without restructuring anything.

This is a build backlog for Claude Code — work phase by phase, don't attempt everything in one pass. A few details below (exact Copilot/Anthropic API auth requirements) are on services that evolved recently — confirm current docs before implementing Phase 1 and Phase 2, since auth mechanics in particular may have changed.

---

## 2. Final tech stack

| Layer | Choice | Notes |
|---|---|---|
| Client (mobile only) | Flutter (Dart) | Native iOS and Android apps compiled from a single Dart codebase |
| UI & Styling | Flutter Material 3 / Cupertino | Widget-based declarative UI with custom themes and mobile-optimized layouts |
| State & data fetching | Riverpod + Dio | Riverpod for reactive state caching; Dio for HTTP networking |
| Backend API | Node.js + Fastify + TypeScript | Thin — no worker/queue infra needed for agent execution itself |
| GitHub auth (login + repo access) | GitHub OAuth App or GitHub App user-to-server flow | For login and repo listing |
| Copilot task trigger auth | User-scoped fine-grained PAT (see §6) | Required because Copilot billing is tied to a specific user account — confirm current requirement against GitHub's docs, this has been in flux |
| DB | Postgres (Supabase or Neon) | |
| ORM | Drizzle ORM | |
| Status polling | Lightweight repeatable job (BullMQ + Redis, or even a simple cron-style interval job) | Not an execution queue — just polls provider task status, since Copilot's API is poll-based |
| Realtime updates to client | WebSockets (`@fastify/websocket` backend, `web_socket_channel` Flutter) | Backend polls provider, pushes deltas to connected mobile clients |
| Push notifications | Firebase Cloud Messaging (`firebase_messaging` + APNs/FCM) | Backend triggers push alerts via Firebase Admin SDK when tasks change state |
| GitHub API calls (repo, PR, diff) | Octokit | |
| Secrets storage | Encrypted columns in Postgres (per-user PAT / API keys) | Never expose these to the client after initial entry; client stores session JWT in `flutter_secure_storage` |
| Hosting (backend) | Fly.io or Railway | |
| Mobile app distribution | Apple TestFlight / Google Play Console | Pure mobile client distribution |

---

## 3. Monorepo structure

```
/repo-root
  /apps
    /mobile              # Flutter mobile app (iOS & Android)
    /backend             # Fastify API server + status poller
  /packages
    /shared-types         # Shared schemas & TS types for backend; Dart models in mobile matched via freezed/json_serializable
    /db                    # Drizzle schema + migrations
    /providers              # Provider abstraction + implementations
      provider.interface.ts
      github-copilot.provider.ts
      claude-routine.provider.ts   # added in Phase 8, stubbed earlier
  package.json
```

No `/worker` app in this version — there's no sandbox execution happening on our infrastructure.

---

## 4. Provider abstraction (the key design decision)

Every provider implements the same interface. The backend and UI never talk to GitHub Copilot or Claude APIs directly — only through this.

```typescript
// packages/providers/provider.interface.ts

interface AgentTaskProvider {
  id: 'github_copilot' | 'claude_routine';

  createTask(input: {
    repoFullName: string;
    baseBranch: string;
    prompt: string;
    userCredentials: ProviderCredentials;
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

`GithubCopilotProvider` implements this against the Copilot Tasks API (create task with `create_pull_request: true`, poll status, post PR review comments for follow-ups since that's how Copilot ingests iteration requests). `ClaudeRoutineProvider` is written in Phase 8 against the Routines/Managed Agents API, mapping its session/event model onto the same interface. Because the rest of the app only depends on the interface, adding it is additive.

---

## 5. Data model (Postgres via Drizzle)

```
users
  id                uuid PK
  github_user_id     bigint unique
  github_username    text
  avatar_url         text
  created_at         timestamptz

user_credentials
  id                    uuid PK
  user_id                uuid FK -> users.id
  provider               text          -- 'github_copilot' | 'claude_routine'
  encrypted_secret        text          -- PAT or API key, encrypted at rest
  created_at              timestamptz

repos
  id                uuid PK
  user_id            uuid FK -> users.id
  github_repo_id      bigint unique
  full_name           text        -- "owner/repo"
  default_branch      text
  created_at           timestamptz

tasks
  id                    uuid PK
  repo_id                uuid FK -> repos.id
  user_id                uuid FK -> users.id
  provider                text        -- 'github_copilot' | 'claude_routine'
  provider_task_id         text        -- id assigned by the provider
  status                   text        -- queued | in_progress | awaiting_review | completed | failed | timed_out | cancelled
  prompt                   text        -- latest prompt (task can be updated with follow-ups)
  pr_url                    text nullable
  created_at                timestamptz
  updated_at                timestamptz

task_events
  id            uuid PK
  task_id       uuid FK -> tasks.id
  type          text     -- prompt_submitted | status_change | activity | followup | pr_opened | error
  payload       jsonb
  created_at    timestamptz
```

No `task_diffs` table in v1 — the diff lives on the GitHub PR itself; fetch it on demand via Octokit when the user opens the diff screen, optionally cache the last-fetched version in memory/client cache rather than duplicating it in Postgres.

---

## 6. Auth — the part that needs care

Two separate credentials, don't conflate them:

1. **GitHub login + repo listing** — standard OAuth (GitHub App user-to-server flow or plain OAuth App). This is what lets the user sign in and see their repos.
2. **Triggering Copilot tasks** — community reports as of mid-2026 indicate the Copilot Tasks API requires a fine-grained **personal access token** tied to the specific user, because Copilot billing is identified at the user level, and that a GitHub App token doesn't satisfy this. For v1: after login, prompt the user to generate a fine-grained PAT (scopes: read/write Contents, Issues, Pull Requests, Actions; read Metadata) and paste it in during onboarding. Store it encrypted. **Verify this requirement against current GitHub docs before building Phase 1** — this is exactly the kind of detail that gets fixed/changed as an API moves out of preview.

This two-credential model is also why `user_credentials` is a separate table keyed by provider — when Claude Routines is added, it gets its own row (an Anthropic API key, or an OAuth-linked token if Anthropic offers one by then) without touching the GitHub credential.

---

## 7. Backend API surface

```
GET    /auth/github/login             # redirect to GitHub OAuth
GET    /auth/github/callback          # exchange code, create/find user, issue session JWT
GET    /me                            # current user

POST   /credentials/:provider          # store a PAT/API key for a provider (e.g. github_copilot)
GET    /credentials                     # list which providers user has configured (never returns the secret)

GET    /repos                          # list user's repos (via GitHub API using login token)

POST   /tasks                          # { repo_id, prompt, provider } -> creates provider task, stores task row
GET    /tasks                          # list user's tasks
GET    /tasks/:id                      # task detail
GET    /tasks/:id/diff                  # proxies to GitHub API to fetch the PR diff for the task
POST   /tasks/:id/followup               # send a new prompt (posts PR comment for Copilot, or new routine event for Claude)
POST   /tasks/:id/approve                # merge PR / mark approved
POST   /tasks/:id/cancel                 # cancel task via provider

WS     /tasks/:id/stream                 # live task_events stream while task is in progress
```

The status poller (a repeatable background job) calls each in-progress task's provider `getTaskStatus`, diffs against last known status, writes `task_events` rows on change, and pushes over the WebSocket. This replaces the entire "worker executes the agent" concept from the earlier plan — the poller just watches, it doesn't do the work.

---

## 8. Frontend (Flutter) structure

```
/apps/mobile
  /android
  /ios
  /lib
    /core
      /constants
      /network                  # Dio client, auth interceptor, base options
      /storage                  # flutter_secure_storage service (JWT token storage)
      /websocket                # WebSocket client service via web_socket_channel
    /models                     # Data models (json_serializable/freezed: Task, Repo, TaskEvent, Diff)
    /providers                  # Riverpod providers (auth, task list, active task stream, repos)
    /router
      app_router.dart           # Declarative navigation with go_router
    /screens
      /auth
        login_screen.dart       # GitHub OAuth initiation via deep linking / custom tabs
        connect_copilot_screen.dart # PAT entry screen, explains why it's needed
      /dashboard
        dashboard_screen.dart   # Task list / active agent control-plane dashboard
        repos_screen.dart       # Connected repos
        usage_screen.dart       # Usage metrics (see Phase 7)
      /task
        task_detail_screen.dart # Activity feed -> diff review -> approve/followup/cancel
    /widgets
      diff_viewer.dart          # Syntax-highlighted mobile PR diff viewer with line changes
      activity_feed.dart        # Real-time event log timeline
      repo_picker.dart
      prompt_input.dart
      provider_badge.dart       # Shows which provider (Copilot/Claude) ran a task
    main.dart                   # App entrypoint (initializes Firebase, Riverpod ProviderScope)
    app.dart                    # MaterialApp with Material 3 theme & router
  pubspec.yaml
```

---

## 9. Environment variables / secrets checklist

```
# Backend
GITHUB_OAUTH_CLIENT_ID
GITHUB_OAUTH_CLIENT_SECRET
DATABASE_URL
REDIS_URL                      # only needed if using BullMQ for the status poller
JWT_SECRET
CREDENTIAL_ENCRYPTION_KEY      # for encrypting stored PATs/API keys at rest
FIREBASE_SERVICE_ACCOUNT_KEY   # for FCM push notifications via Firebase Admin SDK

# Mobile app (Flutter configuration via --dart-define or .env)
API_BASE_URL
WS_BASE_URL
```

Note there's no `ANTHROPIC_API_KEY` or `E2B_API_KEY` at the platform level anymore — per-user credentials for whichever provider they use are stored in `user_credentials`, not as global backend secrets. This is a meaningful shift: you're not paying for agent execution, your users are (via their own Copilot/Claude subscriptions), which also simplifies your own cost model considerably.

---

## 10. Phased build plan

**Phase 0 — Repo scaffolding**
Monorepo setup, shared TS config for backend, Drizzle schema + first migration, Fastify health check, Flutter app boots on iOS & Android emulator/simulator.

**Phase 1 — GitHub login**
OAuth flow, JWT session, `/me`, `/repos` endpoint using the login token. Login + repo picker screens in Flutter with deep link authentication handling. *Confirm current GitHub OAuth/App requirements before starting.*

**Phase 2 — Copilot credential + provider implementation**
PAT entry screen + encrypted storage. `GithubCopilotProvider` implementing the interface against the real Tasks API: create task, get status, cancel. *Confirm current Copilot Tasks API auth/endpoint shape before starting — this is the highest-uncertainty phase in the plan.*

**Phase 3 — Task creation + status polling**
`POST /tasks` creates a provider task and a DB row. Background poller updates status and writes `task_events`. Validate end to end with a real repo before building more UI on top.

**Phase 4 — Diff retrieval + review UI**
`GET /tasks/:id/diff` proxies the PR diff via Octokit. Mobile diff viewer widget in Flutter, file list, expand/collapse, syntax highlighting.

**Phase 5 — Approve / follow-up / cancel actions**
Wire the three actions to their endpoints — approve merges/marks-approved, follow-up posts a PR comment (Copilot's iteration mechanism), cancel calls the provider.

**Phase 6 — Live activity feed + WebSocket**
Stream `task_events` to the Flutter client via WebSocket (`web_socket_channel`) while a task is in progress instead of just polling on open.

**Phase 7 — Push notifications + usage dashboard**
Firebase Cloud Messaging (FCM/APNs) registration in Flutter via `firebase_messaging`; notify on `awaiting_review`/`failed`/`completed`. Usage screen showing task counts and, if the Copilot API exposes premium-request consumption, surface it — otherwise track task counts locally as a proxy and revisit once usage-reporting endpoints are confirmed.

**Phase 8 — Add Claude Code Routines as a second provider**
Implement `ClaudeRoutineProvider` against the same interface. Add a provider picker to the "new task" screen. This is the phase that proves the abstraction was worth building.

**Phase 9 — Polish/hardening**
Error states, retry logic on poller failures, rate-limit task creation per user, better empty/loading states, provider-specific status messaging (Copilot's `waiting_for_user` vs Claude's equivalent).

---

## 11. Security checklist

- PATs/API keys encrypted at rest, decrypted only in-memory when calling a provider, never sent back to the client after initial entry
- Rate-limit `/tasks` creation per user regardless of provider-side limits — protects against runaway UI bugs, not just abuse
- JWT stored in `flutter_secure_storage` (iOS Keychain & Android KeyStore), never in unencrypted SharedPreferences
- Log every status transition to `task_events` as an audit trail
- Never auto-merge — approval stays a manual user action regardless of provider

---

## 12. Explicitly out of scope for v1

Multi-repo tasks in one run, team/org shared workspaces, self-hosted sandbox fallback, in-app billing, offline mode, custom diff syntax themes.
