import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/app.dart';
import 'package:mobile/models/credential_model.dart';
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
import 'package:mobile/screens/auth/connect_copilot_screen.dart';
import 'package:mobile/screens/dashboard/repos_screen.dart';
import 'package:mobile/screens/dashboard/usage_screen.dart';
import 'package:mobile/screens/task/task_detail_screen.dart';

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
    expect(find.text('24 requests used'), findsOneWidget);
    expect(find.text('Completed'), findsOneWidget);
    expect(find.text('Awaiting Review'), findsOneWidget);
  });
}
