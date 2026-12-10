import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/app.dart';
import 'package:mobile/core/utils/url_validator.dart';
import 'package:mobile/core/websocket/websocket_service.dart';
import 'package:mobile/models/credential_model.dart';
import 'package:mobile/models/deployment_model.dart';
import 'package:mobile/models/diff_model.dart';
import 'package:mobile/models/github_repo_model.dart';
import 'package:mobile/models/repo_model.dart';
import 'package:mobile/models/task_event_model.dart';
import 'package:mobile/models/task_model.dart';
import 'package:mobile/models/usage_model.dart';
import 'package:mobile/models/user_model.dart';
import 'package:mobile/providers/api_provider.dart';
import 'package:mobile/providers/auth_provider.dart';
import 'package:mobile/providers/credentials_provider.dart';
import 'package:mobile/providers/repos_provider.dart';
import 'package:mobile/providers/tasks_provider.dart';
import 'package:mobile/providers/usage_provider.dart';
import 'package:mobile/screens/auth/connect_claude_screen.dart';
import 'package:mobile/screens/auth/connect_copilot_screen.dart';
import 'package:mobile/screens/auth/connect_gemini_screen.dart';
import 'package:mobile/screens/dashboard/repos_screen.dart';
import 'package:mobile/screens/dashboard/usage_screen.dart';
import 'package:mobile/screens/task/task_detail_screen.dart';
import 'package:mobile/widgets/prompt_input.dart';

class _TestAuthNotifier extends AuthNotifier {
  final AuthState _initial;
  _TestAuthNotifier(this._initial);

  @override
  AuthState build() => _initial;
}

void main() {
  testWidgets('Unauthenticated user is redirected to Login screen', (
    WidgetTester tester,
  ) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authStateProvider.overrideWith(
            () => _TestAuthNotifier(
              const AuthState(status: AuthStatus.unauthenticated),
            ),
          ),
        ],
        child: const WalkieCodieApp(),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('Sign In'), findsOneWidget);
    expect(find.text('Continue with GitHub'), findsOneWidget);
  });

  testWidgets('Authenticated user sees Dashboard with prompt composer, tasks, repo, and health', (
    WidgetTester tester,
  ) async {
    final mockUser = UserModel(
      id: 'user-1',
      githubUserId: '123456',
      githubUsername: 'octocat',
      avatarUrl: null,
      createdAt: DateTime.parse('2026-12-01T00:00:00Z'),
    );
    final mockRepo = RepoModel(
      id: 'repo-1',
      userId: 'user-1',
      githubRepoId: '991',
      fullName: 'octocat/walkie-codie',
      defaultBranch: 'main',
      createdAt: DateTime.parse('2026-12-01T00:00:00Z'),
    );
    final mockTask = TaskModel(
      id: 'task-1',
      repoId: 'repo-1',
      userId: 'user-1',
      provider: 'github_copilot',
      providerTaskId: 'copilot-123',
      status: TaskStatus.inProgress,
      prompt: 'Add dark mode toggle',
      repoFullName: 'octocat/walkie-codie',
      createdAt: DateTime.parse('2026-12-02T00:00:00Z'),
      updatedAt: DateTime.parse('2026-12-02T00:00:00Z'),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authStateProvider.overrideWith(
            () => _TestAuthNotifier(
              AuthState(status: AuthStatus.authenticated, user: mockUser),
            ),
          ),
          connectedReposProvider.overrideWith((ref) async => [mockRepo]),
          tasksProvider.overrideWith((ref) async => [mockTask]),
          credentialsProvider.overrideWith(
            (ref) async => [
              CredentialSummaryModel(
                id: 'cred-1',
                provider: 'github_copilot',
                createdAt: DateTime.parse('2026-12-02T00:00:00Z'),
              ),
            ],
          ),
          backendHealthProvider.overrideWith((ref) async {
            return {
              'status': 'ok',
              'service': 'walkie-codie-backend',
              'timestamp': '2026-12-02T00:00:00.000Z',
            };
          }),
        ],
        child: const WalkieCodieApp(),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('WalkieCodie'), findsOneWidget);
    expect(find.text('@octocat'), findsOneWidget);
    expect(find.text('Send to Copilot'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Add dark mode toggle'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();
    expect(find.text('Add dark mode toggle'), findsOneWidget);
    expect(find.text('In Progress'), findsOneWidget);

    await tester.scrollUntilVisible(
      find.text('Connected'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();
    expect(find.text('Connected'), findsOneWidget);
  });

  testWidgets('TaskDetailScreen renders PR banner and activity timeline', (
    WidgetTester tester,
  ) async {
    final mockTask = TaskModel(
      id: 'task-1',
      repoId: 'repo-1',
      userId: 'user-1',
      provider: 'github_copilot',
      providerTaskId: 'copilot-123',
      status: TaskStatus.awaitingReview,
      prompt: 'Implement Phase 3 poller',
      prUrl: 'https://github.com/octocat/walkie-codie/pull/42',
      repoFullName: 'octocat/walkie-codie',
      createdAt: DateTime.parse('2026-12-02T00:00:00Z'),
      updatedAt: DateTime.parse('2026-12-02T00:01:00Z'),
    );
    final mockEvents = [
      TaskEventModel(
        id: 'evt-1',
        taskId: 'task-1',
        type: 'prompt_submitted',
        payload: {'baseBranch': 'main', 'provider': 'github_copilot'},
        createdAt: DateTime.parse('2026-12-02T00:00:00Z'),
      ),
      TaskEventModel(
        id: 'evt-2',
        taskId: 'task-1',
        type: 'pr_opened',
        payload: {'prUrl': 'https://github.com/octocat/walkie-codie/pull/42'},
        createdAt: DateTime.parse('2026-12-02T00:01:00Z'),
      ),
    ];

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          taskWebSocketStreamProvider('task-1').overrideWith(
            (ref) => const Stream.empty(),
          ),
          taskDetailProvider('task-1').overrideWith(
            (ref) async => TaskDetailData(task: mockTask, events: mockEvents),
          ),
          taskDeploymentsProvider('task-1').overrideWith(
            (ref) async => DeploymentViewModel(
              repoFullName: 'octocat/walkie-codie',
              ref: 'copilot/poller',
              prNumber: 42,
              deployments: [
                DeploymentItemModel(
                  id: 'dep-42',
                  environment: 'Preview',
                  ref: 'copilot/poller',
                  sha: '1234567abcdef',
                  state: 'success',
                  description: 'Deployed to Vercel Preview',
                  previewUrl: 'https://pr-42-walkie.vercel.app',
                  logUrl: 'https://vercel.com/octocat/logs/42',
                  creator: 'vercel',
                  createdAt: DateTime.parse('2026-12-02T00:01:00Z'),
                  updatedAt: DateTime.parse('2026-12-02T00:02:00Z'),
                ),
              ],
              checks: [
                CheckRunItemModel(
                  id: 'chk-1',
                  name: 'ci / build-and-test',
                  status: 'completed',
                  conclusion: 'success',
                  htmlUrl: 'https://github.com/octocat/walkie-codie/runs/1',
                ),
              ],
            ),
          ),
          taskDiffProvider('task-1').overrideWith(
            (ref) async => const TaskDiffModel(
              taskId: 'task-1',
              prNumber: 42,
              prTitle: 'Implement Phase 3 poller',
              prState: 'open',
              merged: false,
              prUrl: 'https://github.com/octocat/walkie-codie/pull/42',
              headRef: 'copilot/poller',
              baseRef: 'main',
              totalAdditions: 5,
              totalDeletions: 1,
              changedFiles: 1,
              files: [
                PrDiffFileModel(
                  filename: 'apps/backend/src/poller.ts',
                  status: 'modified',
                  additions: 5,
                  deletions: 1,
                  changes: 6,
                  patch: '@@ -1,2 +1,6 @@\n-const x = 1;\n+const x = 2;',
                ),
              ],
            ),
          ),
        ],
        child: const MaterialApp(home: TaskDetailScreen(taskId: 'task-1')),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('Implement Phase 3 poller'), findsOneWidget);
    expect(find.text('Pull Request Ready'), findsOneWidget);
    expect(find.text('Approve & Merge'), findsOneWidget);
    expect(find.text('Follow-up'), findsOneWidget);
    expect(find.text('Cancel Task'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Deployments & Preview'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();
    expect(find.text('Deployments & Preview'), findsOneWidget);
    expect(find.text('Preview • Ready'), findsOneWidget);
    expect(find.text('Open Preview'), findsOneWidget);
    expect(find.text('ci / build-and-test'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('PR #42: Implement Phase 3 poller'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();
    expect(find.text('PR #42: Implement Phase 3 poller'), findsOneWidget);
    expect(find.text('apps/backend/src/poller.ts'), findsOneWidget);

    await tester.scrollUntilVisible(
      find.text('Prompt submitted'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();
    expect(find.text('Prompt submitted'), findsOneWidget);
    expect(find.text('Pull Request opened'), findsOneWidget);
  });

  testWidgets('TaskDetailScreen updates live from WebSocket stream', (
    WidgetTester tester,
  ) async {
    final controller = StreamController<Map<String, dynamic>>();
    addTearDown(controller.close);

    final initialTask = TaskModel(
      id: 'task-live',
      repoId: 'repo-1',
      userId: 'user-1',
      provider: 'github_copilot',
      providerTaskId: 'copilot-live',
      status: TaskStatus.queued,
      prompt: 'Live streaming test',
      repoFullName: 'octocat/walkie-codie',
      createdAt: DateTime.parse('2026-12-02T00:00:00Z'),
      updatedAt: DateTime.parse('2026-12-02T00:00:00Z'),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          taskWebSocketStreamProvider('task-live').overrideWith(
            (ref) => controller.stream,
          ),
          taskDetailProvider('task-live').overrideWith(
            (ref) async => TaskDetailData(task: initialTask, events: const []),
          ),
        ],
        child: const MaterialApp(home: TaskDetailScreen(taskId: 'task-live')),
      ),
    );

    await tester.pumpAndSettle();
    expect(find.text('Queued'), findsOneWidget);

    controller.add({
      'type': 'task_update',
      'task': {
        ...initialTask.toJson(),
        'status': 'in_progress',
      },
      'newEvents': [
        {
          'id': 'evt-live-1',
          'taskId': 'task-live',
          'type': 'status_change',
          'payload': {'from': 'queued', 'to': 'in_progress'},
          'createdAt': '2026-12-02T00:01:00.000Z',
        },
      ],
    });

    await tester.pumpAndSettle();

    expect(find.text('Live'), findsOneWidget);
    expect(find.text('In Progress'), findsOneWidget);
    expect(find.text('Status: queued → in_progress'), findsOneWidget);
  });

  testWidgets('ConnectCopilotScreen displays PAT onboarding form', (
    WidgetTester tester,
  ) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          credentialsProvider.overrideWith((ref) async => const []),
        ],
        child: const MaterialApp(home: ConnectCopilotScreen()),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('Connect GitHub Copilot'), findsOneWidget);
    expect(find.text('Save & Connect Copilot'), findsOneWidget);
    expect(find.text('• Agent tasks — Read and write'), findsOneWidget);
  });

  testWidgets('ReposScreen displays fetched GitHub repositories', (
    WidgetTester tester,
  ) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          githubReposProvider.overrideWith(
            (ref) async => const [
              GitHubRepoSummaryModel(
                githubRepoId: '991',
                name: 'walkie-codie',
                owner: 'octocat',
                fullName: 'octocat/walkie-codie',
                defaultBranch: 'main',
                isPrivate: true,
                description: 'Mobile control plane',
                htmlUrl: 'https://github.com/octocat/walkie-codie',
              ),
            ],
          ),
        ],
        child: const MaterialApp(home: ReposScreen()),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('Select Repository'), findsOneWidget);
    expect(find.text('octocat/walkie-codie'), findsOneWidget);
    expect(find.text('main'), findsOneWidget);
  });

  testWidgets('UsageScreen renders local task metrics and Copilot usage', (
    WidgetTester tester,
  ) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          usageProvider.overrideWith(
            (ref) async => const UsageSummaryModel(
              totalTasks: 7,
              tasksThisMonth: 5,
              tasksLast30Days: 6,
              byStatus: [
                StatusUsageCountModel(status: 'completed', count: 4),
                StatusUsageCountModel(status: 'awaiting_review', count: 3),
              ],
              byProvider: [
                ProviderUsageCountModel(provider: 'github_copilot', count: 7),
              ],
              copilotPremiumUsage: CopilotPremiumUsageModel(
                available: true,
                totalRequests: 24,
                billedAmount: 0,
                periodLabel: '2026-12',
              ),
            ),
          ),
        ],
        child: const MaterialApp(home: UsageScreen()),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('Usage & Alerts'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('24 requests used'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('24 requests used'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Completed'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Completed'), findsOneWidget);
    expect(find.text('Awaiting Review'), findsOneWidget);
  });

  testWidgets('ConnectClaudeScreen displays Routine, Max CLI, and API Key tabs', (
    WidgetTester tester,
  ) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          credentialsProvider.overrideWith((ref) async => const []),
        ],
        child: const MaterialApp(home: ConnectClaudeScreen()),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('Connect Claude Code'), findsOneWidget);
    expect(find.text('Routine'), findsOneWidget);
    expect(find.text('Max CLI'), findsOneWidget);
    expect(find.text('API Key'), findsOneWidget);
    expect(find.text('Claude Routine Trigger ID'), findsOneWidget);
    expect(find.text('Routine Bearer Token'), findsOneWidget);

    await tester.tap(find.text('Max CLI'));
    await tester.pumpAndSettle();

    expect(find.text('Claude Max CLI Model'), findsOneWidget);
    expect(find.text('Enable Claude Max (CLI)'), findsOneWidget);

    await tester.tap(find.text('API Key'));
    await tester.pumpAndSettle();

    expect(find.text('Anthropic API Key'), findsOneWidget);
    expect(find.text('Save & Connect Claude'), findsOneWidget);
  });

  testWidgets('ConnectGeminiScreen displays Google AI Pro Antigravity setup', (
    WidgetTester tester,
  ) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          credentialsProvider.overrideWith((ref) async => const []),
        ],
        child: const MaterialApp(home: ConnectGeminiScreen()),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('Connect Gemini (AI Pro)'), findsOneWidget);
    expect(find.text('Uses Your Google AI Pro Account'), findsOneWidget);
    expect(find.text('Antigravity Gemini Model'), findsOneWidget);
    expect(find.text('Enable Gemini (Google AI Pro)'), findsOneWidget);
  });

  testWidgets('PromptInputCard provider picker switches across Copilot, Claude, and Gemini', (
    WidgetTester tester,
  ) async {
    final mockRepo = RepoModel(
      id: 'repo-1',
      userId: 'user-1',
      githubRepoId: '991',
      fullName: 'octocat/walkie-codie',
      defaultBranch: 'main',
      createdAt: DateTime.parse('2026-12-01T00:00:00Z'),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          credentialsProvider.overrideWith(
            (ref) async => [
              CredentialSummaryModel(
                id: 'cred-1',
                provider: 'github_copilot',
                createdAt: DateTime.parse('2026-12-02T00:00:00Z'),
              ),
              CredentialSummaryModel(
                id: 'cred-2',
                provider: 'claude_routine',
                createdAt: DateTime.parse('2026-12-03T00:00:00Z'),
              ),
              CredentialSummaryModel(
                id: 'cred-3',
                provider: 'gemini_antigravity',
                createdAt: DateTime.parse('2026-12-03T00:00:00Z'),
              ),
            ],
          ),
        ],
        child: MaterialApp(
          home: Scaffold(
            body: Padding(
              padding: const EdgeInsets.all(16.0),
              child: PromptInputCard(connectedRepos: [mockRepo]),
            ),
          ),
        ),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('Copilot'), findsOneWidget);
    expect(find.text('Claude'), findsOneWidget);
    expect(find.text('Gemini'), findsOneWidget);
    expect(find.text('Send to Copilot'), findsOneWidget);

    await tester.tap(find.text('Claude'));
    await tester.pumpAndSettle();

    expect(find.text('Send to Claude'), findsOneWidget);

    await tester.tap(find.text('Gemini'));
    await tester.pumpAndSettle();

    expect(find.text('Send to Gemini'), findsOneWidget);
  });

  testWidgets('TaskDetailScreen shows error reason and Retry Task button when failed', (
    WidgetTester tester,
  ) async {
    final failedTask = TaskModel(
      id: 'task-failed-1',
      repoId: 'repo-1',
      userId: 'user-1',
      provider: 'gemini_antigravity',
      providerTaskId: 'agy_fail_123',
      status: TaskStatus.failed,
      prompt: 'Fix header comment',
      repoFullName: 'octocat/walkie-codie',
      createdAt: DateTime.parse('2026-12-03T00:00:00Z'),
      updatedAt: DateTime.parse('2026-12-03T00:01:00Z'),
    );
    final events = [
      TaskEventModel(
        id: 'evt-f1',
        taskId: 'task-failed-1',
        type: 'status_change',
        payload: {
          'from': 'queued',
          'to': 'failed',
          'activityLog': [
            {'type': 'error', 'message': 'Antigravity CLI exited cleanly with test error'},
          ],
        },
        createdAt: DateTime.parse('2026-12-03T00:01:00Z'),
      ),
    ];

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          taskWebSocketStreamProvider('task-failed-1').overrideWith(
            (ref) => const Stream<Map<String, dynamic>>.empty(),
          ),
          taskDetailProvider('task-failed-1').overrideWith(
            (ref) async => TaskDetailData(task: failedTask, events: events),
          ),
        ],
        child: const MaterialApp(home: TaskDetailScreen(taskId: 'task-failed-1')),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('Retry Task'), findsOneWidget);
    expect(
      find.text('Antigravity CLI exited cleanly with test error'),
      findsAtLeastNWidgets(1),
    );
  });

  testWidgets('Dashboard renders empty tasks state', (
    WidgetTester tester,
  ) async {
    final mockUser = UserModel(
      id: 'user-1',
      githubUserId: '123456',
      githubUsername: 'octocat',
      avatarUrl: null,
      createdAt: DateTime.parse('2026-12-01T00:00:00Z'),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authStateProvider.overrideWith(
            () => _TestAuthNotifier(
              AuthState(status: AuthStatus.authenticated, user: mockUser),
            ),
          ),
          connectedReposProvider.overrideWith((ref) async => const []),
          tasksProvider.overrideWith((ref) async => const []),
          credentialsProvider.overrideWith((ref) async => const []),
          backendHealthProvider.overrideWith((ref) async {
            return {
              'status': 'ok',
              'service': 'walkie-codie-backend',
              'timestamp': '2026-12-03T00:00:00.000Z',
            };
          }),
        ],
        child: const WalkieCodieApp(),
      ),
    );

    await tester.pumpAndSettle();
    expect(find.text('No agent tasks yet'), findsOneWidget);
  });

  testWidgets('TaskDetail shows provider guidance and Follow-up bottom sheet safely', (
    WidgetTester tester,
  ) async {
    final reviewTask = TaskModel(
      id: 'task-review-1',
      repoId: 'repo-1',
      userId: 'user-1',
      provider: 'claude_routine',
      providerTaskId: 'sesn_99',
      status: TaskStatus.awaitingReview,
      prompt: 'Refine error states',
      repoFullName: 'octocat/walkie-codie',
      createdAt: DateTime.parse('2026-12-03T00:00:00Z'),
      updatedAt: DateTime.parse('2026-12-03T00:01:00Z'),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          taskWebSocketStreamProvider('task-review-1').overrideWith(
            (ref) => const Stream<Map<String, dynamic>>.empty(),
          ),
          taskDetailProvider('task-review-1').overrideWith(
            (ref) async => TaskDetailData(task: reviewTask, events: const []),
          ),
        ],
        child: const MaterialApp(
          home: TaskDetailScreen(taskId: 'task-review-1'),
        ),
      ),
    );

    await tester.pumpAndSettle();
    expect(
      find.text(
        'Claude session is idle and ready — review changes, approve, or send a follow-up prompt.',
      ),
      findsOneWidget,
    );

    await tester.tap(find.text('Follow-up'));
    await tester.pumpAndSettle();
    expect(find.text('Request Changes (Follow-up)'), findsOneWidget);
    Navigator.of(tester.element(find.text('Request Changes (Follow-up)'))).pop();
    await tester.pumpAndSettle();
  });

  testWidgets('PromptInputCard supports Ask Repo toggle, complexity chips, and Continue session picker', (
    WidgetTester tester,
  ) async {
    final mockRepo = RepoModel(
      id: 'repo-1',
      userId: 'user-1',
      githubRepoId: '991',
      fullName: 'octocat/walkie-codie',
      defaultBranch: 'main',
      createdAt: DateTime.parse('2026-12-01T00:00:00Z'),
    );
    final openTask = TaskModel(
      id: 'open-task-1',
      repoId: 'repo-1',
      userId: 'user-1',
      provider: 'gemini_antigravity',
      providerTaskId: 'agy_open_1',
      status: TaskStatus.awaitingReview,
      mode: 'edit',
      effort: 'medium',
      prompt: 'Fix login redirect',
      repoFullName: 'octocat/walkie-codie',
      createdAt: DateTime.parse('2026-12-03T00:00:00Z'),
      updatedAt: DateTime.parse('2026-12-03T00:01:00Z'),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          credentialsProvider.overrideWith(
            (ref) async => [
              CredentialSummaryModel(
                id: 'cred-1',
                provider: 'github_copilot',
                createdAt: DateTime.parse('2026-12-02T00:00:00Z'),
              ),
              CredentialSummaryModel(
                id: 'cred-3',
                provider: 'gemini_antigravity',
                createdAt: DateTime.parse('2026-12-03T00:00:00Z'),
              ),
            ],
          ),
          tasksProvider.overrideWith((ref) async => [openTask]),
        ],
        child: MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              padding: const EdgeInsets.all(16.0),
              child: PromptInputCard(connectedRepos: [mockRepo]),
            ),
          ),
        ),
      ),
    );

    await tester.pumpAndSettle();

    // Copilot hides Ask Repo; shows complexity chips & Target Session dropdown
    expect(find.text('Edit Code'), findsOneWidget);
    expect(find.text('Ask Repo'), findsNothing);
    expect(find.text('Quick'), findsOneWidget);
    expect(find.text('Standard'), findsOneWidget);
    expect(find.text('Deep'), findsOneWidget);
    expect(find.text('New Task & Branch'), findsOneWidget);

    // Switch to Gemini -> Ask Repo appears & Ask button activates on tap
    await tester.tap(find.text('Gemini'));
    await tester.pumpAndSettle();
    expect(find.text('Ask Repo'), findsOneWidget);

    await tester.tap(find.text('Ask Repo'));
    await tester.pumpAndSettle();
    expect(find.text('Ask Gemini'), findsOneWidget);

    // Switch Target Session to existing open PR -> forces edit continue mode
    await tester.tap(find.text('New Task & Branch'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Continue: Fix login redirect').last);
    await tester.pumpAndSettle();
    expect(find.text('Continue on Gemini'), findsOneWidget);
  });

  testWidgets('TaskDetailScreen renders Answer card for Ask Repo tasks cleanly', (
    WidgetTester tester,
  ) async {
    final askTask = TaskModel(
      id: 'task-ask-1',
      repoId: 'repo-1',
      userId: 'user-1',
      provider: 'gemini_antigravity',
      providerTaskId: 'agy_ask_99',
      status: TaskStatus.completed,
      mode: 'ask',
      effort: 'low',
      model: 'gemini-4-hydrogen-low',
      prompt: 'Where is task routing defined?',
      repoFullName: 'octocat/walkie-codie',
      createdAt: DateTime.parse('2026-12-03T00:00:00Z'),
      updatedAt: DateTime.parse('2026-12-03T00:01:00Z'),
    );
    final events = [
      TaskEventModel(
        id: 'evt-a1',
        taskId: 'task-ask-1',
        type: 'answer',
        payload: {
          'answer': 'Task routes are implemented in apps/backend/src/routes/tasks.routes.ts.',
        },
        createdAt: DateTime.parse('2026-12-03T00:01:00Z'),
      ),
    ];

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          taskWebSocketStreamProvider('task-ask-1').overrideWith(
            (ref) => const Stream<Map<String, dynamic>>.empty(),
          ),
          taskDetailProvider('task-ask-1').overrideWith(
            (ref) async => TaskDetailData(task: askTask, events: events),
          ),
        ],
        child: const MaterialApp(
          home: TaskDetailScreen(taskId: 'task-ask-1'),
        ),
      ),
    );

    await tester.pumpAndSettle();
    expect(find.text('Ask Repo'), findsOneWidget);
    expect(find.text('Quick'), findsOneWidget);
    expect(find.text('gemini-4-hydrogen-low'), findsOneWidget);
    expect(find.text('Answer'), findsOneWidget);
    expect(
      find.text('Task routes are implemented in apps/backend/src/routes/tasks.routes.ts.'),
      findsAtLeastNWidgets(1),
    );
    expect(find.text('Approve & Merge'), findsNothing);
    expect(find.text('Follow-up'), findsNothing);
  });

  testWidgets('Approve & Merge PR dialog renders without horizontal overflow on narrow screens', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final prTask = TaskModel(
      id: 'task-narrow-1',
      repoId: 'repo-1',
      userId: 'user-1',
      provider: 'gemini_antigravity',
      providerTaskId: 'agy_narrow_1',
      status: TaskStatus.awaitingReview,
      mode: 'edit',
      effort: 'low',
      prompt: 'Short task title',
      prUrl: 'https://github.com/IT22202468/Very-Long-Repository-Name-Example/pull/12',
      repoFullName: 'IT22202468/Very-Long-Repository-Name-Example',
      createdAt: DateTime.parse('2026-12-08T00:00:00Z'),
      updatedAt: DateTime.parse('2026-12-08T00:01:00Z'),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          taskWebSocketStreamProvider('task-narrow-1').overrideWith(
            (ref) => const Stream<Map<String, dynamic>>.empty(),
          ),
          taskDetailProvider('task-narrow-1').overrideWith(
            (ref) async => TaskDetailData(task: prTask, events: const []),
          ),
          taskDeploymentsProvider('task-narrow-1').overrideWith(
            (ref) async => const DeploymentViewModel(
              repoFullName: 'IT22202468/Very-Long-Repository-Name-Example',
              ref: 'walkiecodie/agy_narrow_1',
              prNumber: 12,
              deployments: [],
              checks: [],
            ),
          ),
          taskDiffProvider('task-narrow-1').overrideWith(
            (ref) async => const TaskDiffModel(
              taskId: 'task-narrow-1',
              prNumber: 12,
              prTitle: 'Short PR',
              prState: 'open',
              merged: false,
              prUrl: 'https://github.com/IT22202468/Very-Long-Repository-Name-Example/pull/12',
              headRef: 'walkiecodie/agy_narrow_1',
              baseRef: 'main',
              totalAdditions: 1,
              totalDeletions: 0,
              changedFiles: 0,
              files: [],
            ),
          ),
        ],
        child: const MaterialApp(home: TaskDetailScreen(taskId: 'task-narrow-1')),
      ),
    );

    await tester.pumpAndSettle();
    await tester.tap(find.text('Approve & Merge'));
    await tester.pumpAndSettle();

    expect(find.text('Approve & Merge PR'), findsOneWidget);
    expect(find.text('Squash and merge'), findsOneWidget);

    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
  });

  testWidgets('UsageScreen renders without overflow on narrow screens', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          usageProvider.overrideWith(
            (ref) async => const UsageSummaryModel(
              totalTasks: 12,
              tasksThisMonth: 5,
              tasksLast30Days: 8,
              byStatus: [StatusUsageCountModel(status: 'awaiting_review', count: 4)],
              byProvider: [
                ProviderUsageCountModel(
                  provider: 'gemini_antigravity',
                  count: 7,
                  inputTokens: 4500,
                  outputTokens: 600,
                  totalTokens: 5100,
                ),
                ProviderUsageCountModel(
                  provider: 'claude_routine',
                  count: 3,
                  inputTokens: 1000,
                  outputTokens: 500,
                  totalTokens: 1500,
                  costUsd: 0.012,
                ),
              ],
              tokenUsage: TokenUsageSummaryModel(
                inputTokens: 5500,
                outputTokens: 1100,
                cacheReadTokens: 300,
                thinkingTokens: 45,
                totalTokens: 6945,
                estimatedCostUsd: 0.012,
                tokensThisMonth: 6945,
                tokensLast5Hours: 2400,
              ),
              copilotPremiumUsage: CopilotPremiumUsageModel(
                available: true,
                totalRequests: 42,
                billedAmount: 0.0,
                periodLabel: '2026-12',
              ),
              geminiQuota: GeminiQuotaStatusModel(
                available: true,
                planLabel: 'Gemini Models',
                buckets: [
                  QuotaBucketModel(
                    id: 'gemini-weekly',
                    name: 'Weekly Limit Remaining',
                    window: 'weekly',
                    remainingPercent: 81.0,
                    resetAt: '2026-12-15T06:53:06Z',
                  ),
                ],
              ),
              claudeQuota: ClaudeQuotaStatusModel(
                available: true,
                subscriptionType: 'pro',
                email: 'dev@example.com',
                tokensLast5Hours: 1500,
                tokensLast7Days: 3200,
                costLast7DaysUsd: 0.012,
              ),
            ),
          ),
        ],
        child: const MaterialApp(home: UsageScreen()),
      ),
    );

    await tester.pumpAndSettle();
    expect(find.text('Usage & Alerts'), findsOneWidget);
    expect(find.text('Tokens Spent'), findsOneWidget);
    expect(find.text('6.9K tokens'), findsOneWidget);

    await tester.scrollUntilVisible(
      find.text('Weekly Limit Remaining'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Gemini (Antigravity) Quota'), findsOneWidget);
    expect(find.text('81% left'), findsOneWidget);

    await tester.scrollUntilVisible(
      find.text('Claude Limits & Usage'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Pro'), findsOneWidget);
    expect(find.text('5h Window: 1.5K tok'), findsOneWidget);

    await tester.scrollUntilVisible(
      find.text('Copilot Premium Requests'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Copilot Premium Requests'), findsOneWidget);
    expect(find.text('2026-12'), findsOneWidget);
  });

  test('External URL validator rejects unsafe schemes and WS URI omits token query', () {
    expect(parseSafeExternalHttpUri('https://example.app/preview')?.host, 'example.app');
    expect(parseSafeExternalHttpUri('http://localhost:3000/test')?.scheme, 'http');
    expect(parseSafeExternalHttpUri('javascript:alert(1)'), isNull);
    expect(parseSafeExternalHttpUri('intent://scan/#Intent;end'), isNull);
    expect(parseSafeExternalHttpUri('file:///etc/passwd'), isNull);
    expect(parseSafeExternalHttpUri('tel:+1234567890'), isNull);
    expect(parseSafeExternalHttpUri('walkiecodie://auth/callback?token=abc'), isNull);

    final wsUri = WebSocketService.buildTaskStreamUri('task-123');
    expect(wsUri.queryParameters.containsKey('token'), isFalse);
    expect(wsUri.path, '/tasks/task-123/stream');
  });
}
