# Codie (formerly WalkieCodie) — Implementation Status

Last Updated: 2026-12-03

## 1. Project Overview & Progress Summary

**Codie** (evolving from **WalkieCodie**) is a mobile-first AI personal assistant and remote coding-agent control plane built with **Flutter (iOS & Android)** and an always-on **Node.js/Fastify** backend. Phases 0–9 (multi-provider coding control plane across **GitHub Copilot**, **Claude API/Routines/Pro+Max CLI**, and **Gemini Antigravity CLI**) are complete; Phases 10–14 build **Codie**'s local assistant features (CLI persistence, assistant brain/memory/reminders, docs, diagrams, email/calendar, and WhatsApp digests) first, with **Phase 15** handling TierHive VPS deployment and release builds later.

### Status Tracker

| Phase | Description | Status | Completion Date |
|---|---|---|---|
| **Phase 0** | **Repo scaffolding & architecture setup** | **COMPLETED** | **2026-09-03** |
| **Phase 1** | **GitHub OAuth login, session & repo picker** | **COMPLETED** | **2026-12-01** |
| **Phase 2** | **Copilot credential (PAT) & provider implementation** | **COMPLETED** | **2026-12-02** |
| **Phase 3** | **Task creation (`POST /tasks`) & background status polling** | **COMPLETED** | **2026-12-02** |
| **Phase 4** | **PR diff retrieval & Flutter mobile diff review UI** | **COMPLETED** | **2026-12-02** |
| **Phase 5** | **Approve, follow-up (PR comments), & cancel actions** | **COMPLETED** | **2026-12-02** |
| **Phase 6** | **Live activity feed & WebSocket event streaming** | **COMPLETED** | **2026-12-02** |
| **Phase 7** | **Push notifications (FCM / APNs) & usage dashboard** | **COMPLETED** | **2026-12-02** |
| **Phase 8** | **Claude (API/Routines/CLI) & Gemini Antigravity integrations** | **COMPLETED** | **2026-12-03** |
| **Phase 9** | **Hardening, error states, retry logic, & polish** | **COMPLETED** | **2026-12-03** |
| **Phase 10** | **Local CLI run persistence (`cli_runs` DB recovery)** | **COMPLETED** | **2026-12-03** |
| **Phase 11** | **Codie assistant brain, memory, proactive briefings & reminders** | **COMPLETED** | **2026-12-03** |
| **Phase 12** | **Documentation & Mermaid/SVG diagram generation + repo export** | **COMPLETED** | **2026-12-04** |
| Phase 13 | Email inbox triage (Gmail OAuth) & Google Calendar `.ics` sync | **COMPLETED** | **2026-12-04** |
| Phase 14 | WhatsApp catch-up & busy digest (Android `NotificationListenerService` bridge) | **COMPLETED** | **2026-12-04** |
| Phase 15 | TierHive VPS deployment (`wss://`/PM2/Caddy) & signed release APK | POSTPONED / LATER | Pending |

---

## 2. Phase 0 Deliverables & Verification Checklist

### Monorepo & Infrastructure
- [x] **Monorepo Workspaces**: Configured `pnpm-workspace.yaml` managing `apps/*` and `packages/*`.
- [x] **Shared Root Tooling**: Root `package.json` with scripts for build, typecheck, lint, and database operations.
- [x] **Shared TypeScript Config**: `tsconfig.base.json` targeting ES2022 with NodeNext module resolution and strict type checks.
- [x] **Git Configuration**: Root `.gitignore` filtering Node, pnpm, Drizzle meta, Flutter, iOS, Android, and environment secrets.
- [x] **Environment Variables**: `.env.example` created with template variables for backend and mobile configuration.

### Packages
- [x] **`@walkie-codie/shared-types`**:
  - Defined Zod schemas and TypeScript models for `ProviderId`, `ProviderCredentials`, `User`, `Repo`, `Task`, `TaskEvent`, and `TaskActivityEvent`.
  - Built and typechecked (`dist/` generated with declarations).
- [x] **`@walkie-codie/db`**:
  - Drizzle ORM schema defining PostgreSQL tables: `users`, `user_credentials`, `repos`, `tasks`, and `task_events`.
  - Relational mapping configured across all entities.
  - Generated initial SQL migration file: `drizzle/0000_petite_layla_miller.sql`.
  - Exported reusable client helper `createDbClient()`.
- [x] **`@walkie-codie/providers`**:
  - Declared `AgentTaskProvider` interface (`createTask`, `getTaskStatus`, `sendFollowup`, `cancelTask`).
  - Stubbed `GithubCopilotProvider` (Phase 2 target).
  - Stubbed `ClaudeRoutineProvider` (Phase 8 target).
  - Provider registry factory function `getProvider(id)`.

### Backend API (`apps/backend`)
- [x] **Fastify Server**: Initialized with `@fastify/cors` and `@fastify/sensible`.
- [x] **Environment Validation**: Zod-based configuration parser (`src/config/env.ts`).
- [x] **Health Endpoint**: `GET /health` responding with `{ status: "ok", timestamp: "...", service: "walkie-codie-backend" }`.
- [x] **Automated Smoke Test**: `src/test/health.test.ts` passing (HTTP 200 verification).

### Flutter Mobile Client (`apps/mobile`)
- [x] **Platform Targets**: Scaffolding restricted strictly to native **iOS** and **Android**.
- [x] **Core Dependencies Installed**:
  - `flutter_riverpod` (reactive state management)
  - `dio` (networking with auth interceptor)
  - `flutter_secure_storage` (secure storage for JWTs via iOS Keychain & Android KeyStore)
  - `web_socket_channel` (realtime event stream support)
  - `go_router` (declarative mobile routing)
- [x] **App Architecture**:
  - `lib/core/` (constants, network client, secure storage service, WebSocket client)
  - `lib/models/` (`TaskModel`, `RepoModel`, `UserModel`, `TaskEventModel`)
  - `lib/providers/` (`apiClientProvider`, `secureStorageProvider`, `backendHealthProvider`)
  - `lib/router/` (`appRouter` with routes for `/`, `/login`, `/task/:id`)
  - `lib/screens/dashboard/` (Control plane UI displaying backend health card and supported providers)
  - `lib/app.dart` & `lib/main.dart` (Material 3 light and dark theme configuration wrapped in `ProviderScope`)
- [x] **Static Analysis & Tests**:
  - `dart analyze`: Passed with **0 issues**.
  - `flutter test`: Passed all widget smoke tests.

---

## 3. How to Run and Verify the Project

### Backend
```bash
# Build all TypeScript packages
pnpm build

# Run type checks across monorepo
pnpm typecheck

# Run backend health smoke test
pnpm --filter @walkie-codie/backend exec tsx src/test/health.test.ts

# Start backend in development mode
pnpm dev:backend
```

### Database
```bash
# Generate new migrations after schema edits
pnpm db:generate

# Push schema directly to development database
pnpm db:push
```

### Mobile App (Flutter)
```bash
cd apps/mobile

# Analyze Dart code
dart analyze

# Run unit and widget tests
flutter test

# Run app on iOS Simulator or Android Emulator
flutter run
```

---

## 4. Phase 1 Deliverables & Verification Checklist

### Schema & Shared Types
- [x] Added `encrypted_github_token` column to `users` in `@walkie-codie/db` (`drizzle/0001_fixed_kabuki.sql` generated).
- [x] Added `GitHubRepoSummary`, `GitHubBranch`, and `ConnectRepoInput` schemas/types to `@walkie-codie/shared-types`.

### Backend API (`apps/backend`)
- [x] AES-256-GCM encryption utility (`src/utils/crypto.ts`) for GitHub OAuth tokens at rest.
- [x] HS256 JWT session & signed OAuth state service (`src/services/jwt.service.ts`) + Bearer auth middleware (`src/middleware/auth.ts`).
- [x] Octokit-backed GitHub service (`src/services/github-oauth.service.ts`) and Drizzle store (`src/services/data-store.ts`).
- [x] Auth routes (`GET /auth/github/login`, `GET /auth/github/callback`, `GET /me`) and Repo routes (`GET /repos`, `GET /repos/:owner/:repo/branches`, `GET /repos/connected`, `POST /repos`).
- [x] Automated smoke & Phase 1 route tests passing (`src/test/health.test.ts`, `src/test/phase1.test.ts`).

### Flutter Mobile Client (`apps/mobile`)
- [x] Added `flutter_web_auth_2` + configured `walkiecodie` deep-link scheme in `AndroidManifest.xml` and `Info.plist`.
- [x] Implemented `AuthNotifier`, `OAuthLauncher`, `ApiClient` Phase 1 methods, and GoRouter auth redirect guard.
- [x] Wired `LoginScreen` to GitHub OAuth flow, built `ReposScreen` with debounced search & branch picker sheet, and updated `DashboardScreen` with user profile & connected repositories.
- [x] `dart analyze` (0 issues) and `flutter test` (3/3 widget tests) passing.

---

## 5. Phase 2 Deliverables & Verification Checklist

- [x] **Shared Types (`@walkie-codie/shared-types`)**: Added `StoreCredentialBodySchema` (`secret`).
- [x] **Copilot Provider (`@walkie-codie/providers`)**: Implemented `GithubCopilotProvider` against GitHub Agent Tasks REST API (`POST /agents/repos/:owner/:repo/tasks`, `GET /agents/tasks/:task_id`), mapping `state` values (`waiting_for_user`/`idle` → `awaiting_review`, etc.) and extracting `pull_request.html_url`.
- [x] **Backend Credentials API (`apps/backend`)**: Implemented `GET /credentials`, `POST /credentials/:provider` (AES-256-GCM encrypted at rest in `user_credentials`, never exposed in responses), and `DELETE /credentials/:provider` with PAT validation.
- [x] **Flutter Mobile (`apps/mobile`)**: Added `CredentialSummaryModel`, `credentialsProvider` / `CredentialActionsNotifier`, `ConnectCopilotScreen` (`/connect-copilot`) with required-permissions guide and GitHub PAT link, plus live Copilot connection badge on `DashboardScreen`.
- [x] **Verification**: `health.test.ts`, `phase1.test.ts`, `phase2.test.ts` passed; `dart analyze` (0 issues) and `flutter test` (4/4) passed.

---

## 6. Phase 3 Deliverables & Verification Checklist

- [x] **Shared Types (`@walkie-codie/shared-types`)**: Added optional `repoFullName` on `TaskSchema`.
- [x] **Backend Tasks & Poller (`apps/backend`)**:
  - Implemented `POST /tasks`, `GET /tasks`, `GET /tasks/:id`, and `POST /tasks/:id/sync` in `src/routes/tasks.routes.ts`.
  - Implemented `TaskPoller` (`src/services/task-poller.service.ts`) polling active `queued`/`in_progress` tasks every 15s, updating `tasks`, and logging `prompt_submitted`, `status_change`, `pr_opened`, and `error` rows to `task_events`.
- [x] **Flutter Mobile (`apps/mobile`)**:
  - Added `tasksProvider`, `taskDetailProvider`, and `createTaskProvider` (`lib/providers/tasks_provider.dart`).
  - Built `PromptInputCard` (`lib/widgets/prompt_input.dart`), `TaskStatusChip` (`lib/widgets/task_status_chip.dart`), `ActivityFeed` (`lib/widgets/activity_feed.dart`), `Agent Tasks` dashboard list, and `TaskDetailScreen` (`lib/screens/task/task_detail_screen.dart`) with manual sync, auto-refresh while active, and PR launch link.
- [x] **Verification**: `health.test.ts`, `phase1.test.ts`, `phase2.test.ts`, and `phase3.test.ts` passed; `dart analyze` (0 issues) and `flutter test` (5/5) passed.

---

## 7. Phase 4 Deliverables & Verification Checklist

- [x] **Shared Types (`@walkie-codie/shared-types`)**: Added `PrDiffFileSchema` and `TaskDiffResponseSchema`.
- [x] **Backend PR Diff Proxy (`apps/backend`)**:
  - Implemented `parsePullRequestUrl` (`src/utils/github-pr.ts`) and `OctokitGitHubService.getPullRequestDiff` (`src/services/github-oauth.service.ts`).
  - Added `GET /tasks/:id/diff` in `src/routes/tasks.routes.ts` proxying PR metadata + paginated file patches via Octokit.
- [x] **Flutter Mobile Diff Viewer (`apps/mobile`)**:
  - Added `TaskDiffModel` / `PrDiffFileModel` (`lib/models/diff_model.dart`) and `taskDiffProvider` (`lib/providers/tasks_provider.dart`).
  - Built `DiffViewer` (`lib/widgets/diff_viewer.dart`) with PR summary card, file status badges (`A`/`M`/`D`/`R`), expand/collapse per file & expand/collapse all, horizontal scrolling, color-coded unified diff lines, and keyword/string/comment highlighting, wired into `TaskDetailScreen`.
- [x] **Verification**: `health.test.ts`, `phase1.test.ts`, `phase2.test.ts`, `phase3.test.ts`, and `phase4.test.ts` passed; `dart analyze` (0 issues) and `flutter test` (5/5) passed.

---

## 8. Phase 5 Deliverables & Verification Checklist

- [x] **Shared Types & Provider (`@walkie-codie/shared-types`, `@walkie-codie/providers`)**:
  - Added `MergeMethodSchema` and `ApproveTaskInputSchema` in `packages/shared-types/src/task.ts`.
  - Implemented `GithubCopilotProvider.sendFollowup` posting `@copilot` iteration comments to the task's PR (`/repos/{owner}/{repo}/issues/{pull_number}/comments`).
- [x] **Backend Task Actions (`apps/backend`)**:
  - Added `OctokitGitHubService.mergePullRequest` (`pulls.merge`) and `DrizzleDataStore.applyTaskAction`.
  - Implemented `POST /tasks/:id/followup`, `POST /tasks/:id/approve` (with `409` merge-conflict protection and manual-only merge), and `POST /tasks/:id/cancel` in `src/routes/tasks.routes.ts`.
- [x] **Flutter Mobile Actions (`apps/mobile`)**:
  - Added `sendTaskFollowup`, `approveTask`, `cancelTask` in `ApiClient` and `TaskActionNotifier` in `tasks_provider.dart`.
  - Added **Approve & Merge** (with merge method selector), **Follow-up** (bottom sheet), and **Cancel Task** confirmation controls to `TaskDetailScreen`.
- [x] **Verification**: `health.test.ts`, `phase1.test.ts`, `phase2.test.ts`, `phase3.test.ts`, `phase4.test.ts`, and `phase5.test.ts` passed; `dart analyze` (0 issues) and `flutter test` (5/5) passed.

---

## 9. Phase 6 Deliverables & Verification Checklist

- [x] **Shared Types (`@walkie-codie/shared-types`)**: Added `TaskStreamMessageSchema` (`snapshot` | `task_update`).
- [x] **Backend WebSocket Streaming (`apps/backend`)**:
  - Registered `@fastify/websocket` in `src/app.ts` and implemented `TaskStreamHub` (`src/services/task-stream.service.ts`).
  - Added `WS /tasks/:id/stream` (`src/routes/tasks.routes.ts`) authenticating via Bearer header or `?token=` query param, verifying task ownership, sending initial `snapshot`, and pushing live `task_update` broadcasts from `TaskPoller` and `followup`/`approve`/`cancel` actions.
- [x] **Flutter Live Stream (`apps/mobile`)**:
  - Updated `WebSocketService` (`lib/core/websocket/websocket_service.dart`) and added `taskWebSocketStreamProvider` (`lib/providers/tasks_provider.dart`).
  - Wired `TaskDetailScreen` (`lib/screens/task/task_detail_screen.dart`) to merge live `snapshot`/`task_update` payloads, refresh PR diffs automatically when `prUrl` arrives, and show a `Live` connection badge.
- [x] **Verification**: `health.test.ts` and `phase1.test.ts`–`phase6.test.ts` passed; `dart analyze` (0 issues) and `flutter test` (6/6) passed.

---

## 10. Phase 7 Deliverables & Verification Checklist

- [x] **Database & Shared Types (`@walkie-codie/db`, `@walkie-codie/shared-types`)**:
  - Added `device_push_tokens` table + migration `drizzle/0002_clean_colleen_wing.sql` applied to Supabase.
  - Added push token schemas and `UsageSummaryResponseSchema` / `CopilotPremiumUsageSchema`.
- [x] **Backend Push & Usage (`apps/backend`)**:
  - Installed `firebase-admin`, built `PushNotificationService` & `FirebasePushSender` (`src/services/push.service.ts`) notifying on `awaiting_review`, `failed`, and `completed` and pruning invalid FCM tokens.
  - Added `POST /devices/push-token`, `DELETE /devices/push-token` (`src/routes/devices.routes.ts`), and `GET /usage` (`src/routes/usage.routes.ts`) combining local Postgres task counts with best-effort GitHub Copilot premium-request billing data.
- [x] **Flutter Push & UsageScreen (`apps/mobile`)**:
  - Added `firebase_core` & `firebase_messaging`, built graceful `PushNotificationService` (`lib/core/notifications/push_notification_service.dart`), wired token sync/cleanup in `AuthNotifier` and tap navigation in `main.dart`.
  - Built `UsageScreen` (`lib/screens/dashboard/usage_screen.dart`, `/usage` route) showing task metrics, status/provider breakdowns, Copilot premium requests (or local proxy fallback), and FCM setup status.
- [x] **Verification**: `health.test.ts` and `phase1.test.ts`–`phase7.test.ts` passed; `dart analyze` (0 issues) and `flutter test` (7/7) passed.

---

## 11. Phase 8 Deliverables & Verification Checklist

- [x] **Provider Layer (`@walkie-codie/shared-types`, `@walkie-codie/providers`)**:
  - Added `'gemini_antigravity'` to `ProviderIdSchema` (`packages/shared-types/src/provider.ts`) and optional `repoAccessToken` on `CreateTaskInput` (`packages/providers/src/provider.interface.ts`).
  - Implemented `ClaudeRoutineProvider` (`packages/providers/src/claude-routine.provider.ts`) and `parseClaudeCredential` supporting Anthropic Managed Agents Sessions (`/v1/agents`, `/v1/environments`, `/v1/sessions`, `/v1/sessions/:id/events`, `user.interrupt` + `/archive`, PR URL extraction) and Claude Code Routine API webhooks (`POST /v1/claude_code/routines/:id/fire`).
  - Implemented `GeminiAntigravityProvider` (`packages/providers/src/gemini-antigravity.provider.ts`) backed by the local Antigravity CLI (`agy`) using the user's Google AI Pro quota: clones repos cleanly into isolated temp workspaces via GitHub token header auth, executes `agy -p --output-format stream-json --mode auto`, pushes commits, opens GitHub PRs via REST API, and supports follow-ups (`--conversation`) and cancellation.
- [x] **Backend Wiring (`apps/backend`)**:
  - Added Anthropic API key / Routine validation and Antigravity CLI (`agy`) availability/config validation (`resolveAgyBinary` + `--help`) in `defaultValidateCredential` (`src/routes/credentials.routes.ts`).
  - Passed user's decrypted GitHub OAuth `repoAccessToken` to non-Copilot providers in `POST /tasks` (`src/routes/tasks.routes.ts`).
- [x] **Flutter Provider Picker & Onboarding (`apps/mobile`)**:
  - Updated `credentials_provider.dart` with shared `saveCredential`/`disconnectCredential` helpers, `hasClaudeCredentialProvider`, and `hasGeminiCredentialProvider`.
  - Added `ConnectClaudeScreen` (`/connect-claude`) and `ConnectGeminiScreen` (`lib/screens/auth/connect_gemini_screen.dart`, `/connect-gemini`) for Google AI Pro + Antigravity CLI model/mode setup.
  - Added `ProviderBadge` (`lib/widgets/provider_badge.dart`), upgraded `PromptInputCard` (`lib/widgets/prompt_input.dart`) with a 3-way picker (**Copilot** | **Claude** | **Gemini**), updated `DashboardScreen` provider tiles, and enabled pre-PR follow-ups for Claude & Gemini Antigravity sessions in `TaskDetailScreen`.
  - Refactored shared temp-clone/commit/push/PR execution into `LocalGitCliOrchestrator` (`packages/providers/src/local-git-cli.runner.ts`) and added local Claude Pro/Max CLI mode (`claude_cli`, validated via `claude auth status`) alongside Routine Trigger & API Key tabs in `ConnectClaudeScreen`.
- [x] **Verification**: `health.test.ts` and `phase1.test.ts`–`phase8.test.ts` passed; `dart analyze` (0 issues) and `flutter test` passed.

---

## 12. Phase 9 Deliverables & Verification Checklist

- [x] **Rate Limiting & Poller Resilience (`apps/backend`)**:
  - Added per-user `SlidingWindowRateLimiter` (`src/services/rate-limit.service.ts`) enforced across `POST /tasks` and `POST /tasks/:id/retry` (`429 Too Many Requests` + `Retry-After` header, configurable via `TASK_CREATE_RATE_LIMIT_MAX` / `TASK_CREATE_RATE_LIMIT_WINDOW_MS`).
  - Added exponential backoff & transient failure tracking to `TaskPoller` (`src/services/task-poller.service.ts`), marking a task `failed` with explicit `error` event after max consecutive failures while allowing `POST /tasks/:id/sync` (`force: true`) to bypass backoff.
- [x] **Provider-Specific Status Messaging (`@walkie-codie/providers`)**:
  - Added clear human-readable status messages for Copilot (`waiting_for_user`/`idle`/`in_progress`), Claude (`idle`/`running`), and Gemini Antigravity states.
- [x] **Flutter Hardening, UI Polish & Crash Fix (`apps/mobile`)**:
  - Fixed `InheritedElement.debugDeactivated` (`'_dependents.isEmpty'`) crash hazard by adding a global `rootScaffoldMessengerKey` (`lib/core/ui/app_messenger.dart` + `lib/app.dart`), keying `TaskDetailScreen` by `ValueKey(id)` in `app_router.dart`, and converting `_ApproveTaskDialog` and `_FollowupBottomSheet` into self-contained `StatefulWidget`s that dispose their own controllers safely.
  - Added reusable `EmptyStateView` and `ErrorStateCard` (`lib/widgets/state_views.dart`) across `DashboardScreen`, `ReposScreen`, and `TaskDetailScreen`, plus provider-specific status guidance banners in `TaskDetailScreen`.
- [x] **Verification**: `health.test.ts` and `phase1.test.ts`–`phase9.test.ts` (10/10) passed; `dart analyze` (0 issues) and `flutter test` (13/13) passed.

---

## 13. Phase 10 Deliverables & Verification Checklist

- [x] **Schema & Provider Persistence (`@walkie-codie/db`, `@walkie-codie/shared-types`, `@walkie-codie/providers`)**:
  - Added `cli_runs` table (`packages/db/src/schema.ts`) and `CliRunRecord` schema (`packages/shared-types/src/codie.ts`).
  - Added `CliRunStore`, `hydrateFromStore`, serialized persistence writes, and `reconcileInterruptedRuns()` to `LocalGitCliOrchestrator` (`packages/providers/src/local-git-cli.runner.ts`), `ClaudeRoutineProvider`, and `GeminiAntigravityProvider` — ensuring GitHub tokens are never persisted to `cli_runs`.
  - Implemented `CliRunStore` in `DrizzleDataStore` (`apps/backend/src/services/data-store.ts`), wired `createProviderResolver({ cliRunStore })` + startup reconciliation in `apps/backend/src/app.ts`, and passed `repoAccessToken` on follow-ups in `apps/backend/src/routes/tasks.routes.ts`.
- [x] **Verification**: `phase10.test.ts` passed (persisted state without secret leakage, restart status recovery, post-restart follow-ups, interrupted run reconciliation).

---

## 14. Phase 11 Deliverables & Verification Checklist

- [x] **Assistant Brain, Memory & Reminder Backend (`@walkie-codie/db`, `@walkie-codie/shared-types`, `apps/backend`)**:
  - Added `assistant_messages`, `reminders`, and `memories` tables (`packages/db/src/schema.ts`) plus Zod DTOs (`packages/shared-types/src/codie.ts`).
  - Built `CodieAssistantService` (`apps/backend/src/services/codie-assistant.service.ts`) routing natural prompts across memory capture, reminder scheduling, GitHub coding task delegation, briefings, and connected Claude/Gemini CLI conversational replies.
  - Built `ReminderScheduler` (`apps/backend/src/services/reminder-scheduler.service.ts`) + `PushNotificationService.notifyReminderDue` (`apps/backend/src/services/push.service.ts`) supporting recurring (`daily`/`weekly`) schedules and snoozes.
  - Added `ProviderBackedAssistantResponder` supporting explicit provider/model routing across Gemini (`agy`), Claude (`claude` CLI & `/v1/messages`), and GitHub Copilot (`models.github.ai`), plus unauthenticated public PR diff fallback (`github-oauth.service.ts`).
  - Registered `/assistant/messages`, `/assistant/chat`, `/reminders`, and `/memories` Fastify endpoints (`assistant.routes.ts`, `reminders.routes.ts`, `memories.routes.ts`).
- [x] **Codie Mobile UI Shell (`apps/mobile`)**:
  - Rebranded top-level navigation to **Codie** (`CodieHomeShell`, `CodieChatTab`, `RemindersTab`, `MemoriesScreen`, plus `DashboardBody` under the **Coding** tab), updated `ApiClient`, and added `codie_provider.dart`.
  - Added per-task Coding model picker (`prompt_input.dart`), Codie Chat AI service/model selector & reply badges (`codie_chat_tab.dart`, `provider_models.dart`), and readable `formatApiError` formatting (`app_messenger.dart`).
- [x] **Verification**: `health.test.ts` and `phase1.test.ts`–`phase11.test.ts` (12/12) passed; `dart analyze` (0 issues) and `flutter test` (14/14) passed.

---

## 15. Phase 12 Deliverables & Verification Checklist

- [x] **Schema, Types & Store (`@walkie-codie/db`, `@walkie-codie/shared-types`, `apps/backend`)**:
  - Added `artifacts` table (`packages/db/src/schema.ts`) and `Artifact` / `GenerateArtifactInput` / `CommitArtifactInput` schemas (`packages/shared-types/src/codie.ts`).
  - Implemented artifact CRUD & export persistence in `DrizzleDataStore` (`apps/backend/src/services/data-store.ts`) and `InMemoryAssistantStore` (`apps/backend/src/services/codie-store.ts`).
  - Built `CodieArtifactService` (`apps/backend/src/services/codie-artifact.service.ts`) with Markdown/Mermaid generation via configured Gemini/Claude/Copilot AI, `KrokiMermaidRenderer` SVG conversion (with offline fallback), and GitHub file commit via `OctokitGitHubService.upsertRepositoryFile` (`apps/backend/src/services/github-oauth.service.ts`).
  - Registered `/artifacts`, `/artifacts/:id`, `/artifacts/generate`, and `/artifacts/:id/commit` endpoints (`apps/backend/src/routes/artifacts.routes.ts`) and integrated `'artifact'` intent routing into `CodieAssistantService`.
- [x] **Flutter Docs & Diagrams Viewer (`apps/mobile`)**:
  - Added `ArtifactsScreen` (`/artifacts`), `ArtifactDetailScreen` (`/artifacts/:id`) with `flutter_svg` pinch/zoom diagram canvas (`InteractiveViewer`), `MarkdownDocView` renderer (`lib/widgets/markdown_doc_view.dart`), copy/source toggle, and GitHub commit export dialog.
  - Rendered generated SVG diagrams and Markdown excerpts **inline inside `CodieChatTab` message bubbles** (`_InlineArtifactPreview`, tap-to-zoom into `/artifacts/:id`) without cluttering the top app bar.
- [x] **Verification**: `health.test.ts` and `phase1.test.ts`–`phase12.test.ts` (13/13) passed; `dart analyze` (0 issues) and `flutter test` (17/17) passed.

---

## 16. Personal Document Vault & Multi-Step Tool Router (Phase 13-Prep) — COMPLETED

- [x] **Personal Document Vault (`@walkie-codie/db`, `@walkie-codie/shared-types`, `apps/backend`)**:
  - Added `personal_files` table (`packages/db/src/schema.ts`, also created in Supabase) with version tracking (`version`, `updated_by`).
  - Implemented `PersonalFileService` (`apps/backend/src/services/personal-file.service.ts`) supporting `.md`/`.txt`, full `.docx` extraction via `adm-zip`, PDF extraction via `unpdf`, general document matching, and AI-assisted document updates (`applyAiEdit`), exposed via `/files`, `/files/:id`, and `/files/:id/download` (`apps/backend/src/routes/files.routes.ts`).
- [x] **Codie Multi-Step Tool Orchestrator (`apps/backend/src/services/codie-assistant.service.ts`)**:
  - Added iterative 4-step JSON tool-calling loop (`list_files`, `read_file`, `update_file`, `generate_artifact`, `create_reminder`, `save_memory`, `create_coding_task`, `get_briefing`, `final_answer`), direct `attachedFileId` prompt inspection & editing, and deterministic edit fallback, recording `executedSteps` and returning `updatedFile`.
- [x] **Flutter Chat Attachment & Inline Document Preview (`apps/mobile`)**:
  - Added attach button (`file_picker` + paste dialog + dismissible attached-document chip) inside `CodieChatTab`, `/files` & `/files/:id` screens (`personal_files_screen.dart`), tool step pills, and `_InlinePersonalFilePreview` cards inside chat bubbles.
- [x] **Verification**: `health.test.ts` and `phase1.test.ts`–`phase13_prep.test.ts` (14/14) passed; `dart analyze` (0 issues) and `flutter test` (18/18) passed.

---

## 17. Email (Gmail OAuth 2.0) & Google Calendar (.ics) Connectors (Phase 13) — COMPLETED

- [x] **Database & Shared Schemas (`@walkie-codie/db`, `@walkie-codie/shared-types`, `apps/backend`)**:
  - Added `inbox_items` and `calendar_events` tables (`packages/db/src/schema.ts`, pushed to Supabase Postgres) and Phase 13 Zod DTOs (`InboxItemSchema`, `CalendarEventSchema`, `ConnectorStatusSchema`, `InboxDigestSchema`, `DraftEmailInputSchema`, `ApproveInboxReplyInputSchema`, plus `draftedInboxItem` on `AssistantChatResponseSchema`).
- [x] **Gmail OAuth 2.0, Prompt-Injection Isolation & Calendar `.ics` Sync (`apps/backend/src/services/inbox.service.ts`, `calendar.service.ts`, `inbox.routes.ts`)**:
  - Implemented Gmail OAuth connect/callback/token-refresh (`GET /inbox/google/connect`, `/inbox/google/callback`, `DELETE /inbox/google/disconnect`) storing AES-256-GCM encrypted credentials per user.
  - Implemented `POST /inbox/sync`, `GET /inbox/digest`, `POST /inbox/draft`, `POST /inbox/:id/draft`, and mandatory human-gated `POST /inbox/:id/approve-reply` (`confirmed: true`) with MIME header sanitization and untrusted email prompt-injection boundaries.
  - Implemented `CalendarService` (`parseIcsFeed`) supporting Google Calendar private `.ics` feeds via `/calendar/ics/connect`, `/calendar/sync`, and `/calendar/events`, plus `get_inbox_digest`, `sync_inbox`, `draft_email`, and `get_calendar` tools in `CodieAssistantService`.
- [x] **Flutter Inbox Tab, Calendar Section & Chat Draft Approval (`apps/mobile`)**:
  - Added `Inbox` tab (`CodieHomeShell`, `/inbox`, `inbox_screen.dart`) with Gmail OAuth connect, `.ics` Calendar URL dialog, priority badges, draft composer, and explicit **"Confirm & Send Email"** confirmation dialog.
  - Added **Upcoming Google Calendar** card & sync button inside `RemindersTab` (`Plans`) and `_InlineInboxDraftCard` right inside `CodieChatTab`.
- [x] **Verification**: `health.test.ts` and `phase1.test.ts`–`phase13.test.ts` (15/15) passed; `dart analyze` (0 issues) and `flutter test` (19/19) passed.

---

## 18. WhatsApp Catch-up & Busy Digest (Phase 14) — COMPLETED

- [x] **Notification Ingestion, Deduplication & Isolation (`@walkie-codie/shared-types`, `apps/backend`)**:
  - Added `IngestNotificationInputSchema` ([codie.ts](file:///Users/nipun/Desktop/Projects/WalkieCodie/packages/shared-types/src/codie.ts)), `InboxService.ingestWhatsAppNotification` (`inbox.service.ts`), `POST /inbox/ingest/notification` and `?channel=` filtering on `GET /inbox/digest` (`inbox.routes.ts`).
  - Filters out OS summary banners (`Checking for new messages`), deduplicates repeated Android notification ticks, isolates untrusted text inside `BEGIN UNTRUSTED WHATSAPP DATA` boundaries during summarization/triage, and exposes `get_whatsapp_messages` in `CodieAssistantService` so users can instruct Codie to read WhatsApp alerts and create docs/reminders/email drafts.
- [x] **Android `NotificationListenerService` & Flutter Catch-up UI (`apps/mobile`)**:
  - Added native `WhatsAppNotificationListenerService.kt`, `MainActivity.kt` `MethodChannel`/`EventChannel` bridge, background HTTP ingestion, and Android `RemoteInput` direct-reply + `WhatsApp Autonomous Rules` allowlist/confidence/cooldown configuration (`GET/PUT /inbox/automation/settings`, `POST /inbox/:id/mark-sent`).
  - Added `WhatsAppListenerBridge`, auto-sync in `CodieHomeShell`, `All | Email | WhatsApp` channel filter, **"Approve & Reply"** confirmation dialog, `NEEDS INPUT` escalation badge, and **"Ask Codie"** action in `InboxScreen`.
- [x] **Verification**: `health.test.ts` and `phase1.test.ts`–`phase14.test.ts` (16/16) passed; `dart analyze` (0 issues), `flutter test` (19/19), and `:app:compileDebugKotlin` passed.

---

## 19. Upcoming: Deployment & Release (Phase 15 — Postponed)

- **Phase 15 — TierHive VPS Deployment & Release APK *(Postponed to Later)***: Host `apps/backend` on TierHive Maximum (4 GB RAM, 50 GB NVMe, PM2, Caddy HTTPS/`wss://`), configure remote OAuth callbacks, and build the signed release Android APK.
