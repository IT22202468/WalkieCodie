import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/app.dart';
import 'package:mobile/models/codie_models.dart';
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
import 'package:mobile/providers/codie_provider.dart';
import 'package:mobile/providers/credentials_provider.dart';
import 'package:mobile/providers/repos_provider.dart';
import 'package:mobile/providers/tasks_provider.dart';
import 'package:mobile/providers/usage_provider.dart';
import 'package:mobile/screens/auth/connect_claude_screen.dart';
import 'package:mobile/screens/auth/connect_copilot_screen.dart';
import 'package:mobile/screens/auth/connect_gemini_screen.dart';
import 'package:mobile/screens/codie/artifact_detail_screen.dart';
import 'package:mobile/screens/codie/artifacts_screen.dart';
import 'package:mobile/screens/codie/inbox_screen.dart';
import 'package:mobile/screens/codie/personal_files_screen.dart';
import 'package:mobile/screens/codie/reminders_tab.dart';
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
          assistantMessagesProvider.overrideWith((ref) async => const []),
          remindersProvider.overrideWith((ref) async => const []),
          memoriesProvider.overrideWith((ref) async => const []),
        ],
        child: const WalkieCodieApp(),
      ),
    );

    await tester.pumpAndSettle();

    // Lands on Codie Home shell with navigation tabs
    expect(find.text('Codie'), findsWidgets);
    expect(find.text("Hey, I'm Codie."), findsOneWidget);

    // Switch to Coding tab
    await tester.tap(find.text('Coding'));
    await tester.pumpAndSettle();

    expect(find.text('@octocat'), findsOneWidget);
    expect(find.text('Send to Copilot'), findsOneWidget);

    await tester.scrollUntilVisible(
      find.text('Add dark mode toggle'),
      150,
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
    expect(find.text('Copilot Model'), findsOneWidget);
    expect(find.text('Auto (Copilot Default)'), findsOneWidget);
    expect(find.text('Send to Copilot'), findsOneWidget);

    await tester.tap(find.text('Claude'));
    await tester.pumpAndSettle();

    expect(find.text('Claude Model'), findsOneWidget);
    expect(find.text('Auto (Saved Claude Default)'), findsOneWidget);
    expect(find.text('Send to Claude'), findsOneWidget);

    await tester.tap(find.text('Gemini'));
    await tester.pumpAndSettle();

    expect(find.text('Gemini Model'), findsOneWidget);
    expect(find.text('Auto (Saved Gemini Default)'), findsOneWidget);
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
          assistantMessagesProvider.overrideWith((ref) async => const []),
          remindersProvider.overrideWith((ref) async => const []),
          memoriesProvider.overrideWith((ref) async => const []),
        ],
        child: const WalkieCodieApp(),
      ),
    );

    await tester.pumpAndSettle();
    await tester.tap(find.text('Coding'));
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

  testWidgets('Codie home displays assistant chat messages and plans tab reminders', (
    WidgetTester tester,
  ) async {
    final mockUser = UserModel(
      id: 'user-1',
      githubUserId: '123456',
      githubUsername: 'octocat',
      avatarUrl: null,
      createdAt: DateTime.parse('2026-12-01T00:00:00Z'),
    );

    final mockMessages = [
      AssistantMessageModel(
        id: 'msg-1',
        userId: 'user-1',
        role: 'user',
        intent: 'reminder',
        content: 'Remind me tomorrow at 9am to call Alice',
        metadata: const {},
        createdAt: DateTime.parse('2026-12-03T08:00:00Z'),
      ),
      AssistantMessageModel(
        id: 'msg-2',
        userId: 'user-1',
        role: 'assistant',
        intent: 'reminder',
        content: 'Scheduled reminder: "call Alice" for tomorrow.',
        metadata: const {
          'reminderId': 'rem-1',
          'provider': 'gemini_antigravity',
          'model': 'gemini-4-hydrogen-medium',
        },
        createdAt: DateTime.parse('2026-12-03T08:00:01Z'),
      ),
    ];

    final mockReminders = [
      ReminderModel(
        id: 'rem-1',
        userId: 'user-1',
        title: 'Call Alice about release plan',
        notes: 'Confirm Friday deployment window',
        dueAt: DateTime.parse('2026-12-04T09:00:00Z'),
        recurrenceRule: 'daily',
        status: 'pending',
        source: 'assistant',
        createdAt: DateTime.parse('2026-12-03T08:00:01Z'),
        updatedAt: DateTime.parse('2026-12-03T08:00:01Z'),
      ),
    ];

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authStateProvider.overrideWith(
            () => _TestAuthNotifier(
              AuthState(status: AuthStatus.authenticated, user: mockUser),
            ),
          ),
          assistantMessagesProvider.overrideWith((ref) async => mockMessages),
          remindersProvider.overrideWith((ref) async => mockReminders),
          memoriesProvider.overrideWith((ref) async => const []),
          connectedReposProvider.overrideWith((ref) async => const []),
          tasksProvider.overrideWith((ref) async => const []),
          credentialsProvider.overrideWith((ref) async => const []),
          backendHealthProvider.overrideWith((ref) async => {'status': 'ok'}),
        ],
        child: const WalkieCodieApp(),
      ),
    );

    await tester.pumpAndSettle();
    expect(find.text('AI: Auto'), findsOneWidget);
    expect(find.text('Gemini • gemini-4-hydrogen-medium'), findsOneWidget);
    expect(find.text('Scheduled reminder: "call Alice" for tomorrow.'), findsOneWidget);
    expect(find.text('View in Plans'), findsOneWidget);

    await tester.tap(find.text('View in Plans'));
    await tester.pumpAndSettle();
    expect(find.text('Plans & Reminders'), findsOneWidget);
    expect(find.text('Call Alice about release plan'), findsOneWidget);
    expect(find.text('daily'), findsOneWidget);
  });

  testWidgets('ArtifactsScreen lists docs and diagrams cleanly', (
    WidgetTester tester,
  ) async {
    final diagramArtifact = ArtifactModel(
      id: 'art-1',
      userId: 'user-1',
      kind: 'mermaid_diagram',
      title: 'Auth Flow Diagram',
      prompt: 'Draw auth flow',
      sourceContent: 'flowchart TD\n  User --> Backend',
      provider: 'gemini_antigravity',
      model: 'gemini-4-hydrogen-high',
      createdAt: DateTime.parse('2026-12-04T00:00:00Z'),
      updatedAt: DateTime.parse('2026-12-04T00:00:00Z'),
    );

    final docArtifact = ArtifactModel(
      id: 'art-2',
      userId: 'user-1',
      kind: 'markdown_doc',
      title: 'API Overview',
      prompt: 'Document backend API',
      sourceContent: '# API Overview\n\n## Endpoints\n- GET /health',
      provider: 'claude_routine',
      model: 'sonnet',
      createdAt: DateTime.parse('2026-12-04T00:01:00Z'),
      updatedAt: DateTime.parse('2026-12-04T00:01:00Z'),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          artifactsProvider.overrideWith((ref) async => [diagramArtifact, docArtifact]),
        ],
        child: const MaterialApp(home: ArtifactsScreen()),
      ),
    );

    await tester.pumpAndSettle();
    expect(find.text('Docs & Diagrams'), findsOneWidget);
    expect(find.text('Auth Flow Diagram'), findsOneWidget);
    expect(find.text('API Overview'), findsOneWidget);
  });

  testWidgets('ArtifactDetailScreen renders SVG diagram with source toggle and Markdown doc', (
    WidgetTester tester,
  ) async {
    final diagramArtifact = ArtifactModel(
      id: 'art-1',
      userId: 'user-1',
      kind: 'mermaid_diagram',
      title: 'Auth Flow Diagram',
      prompt: 'Draw auth flow',
      sourceContent: 'flowchart TD\n  User --> Backend',
      renderedSvg:
          '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60"/></svg>',
      provider: 'gemini_antigravity',
      model: 'gemini-4-hydrogen-high',
      createdAt: DateTime.parse('2026-12-04T00:00:00Z'),
      updatedAt: DateTime.parse('2026-12-04T00:00:00Z'),
    );

    final docArtifact = ArtifactModel(
      id: 'art-2',
      userId: 'user-1',
      kind: 'markdown_doc',
      title: 'API Overview',
      prompt: 'Document backend API',
      sourceContent: '# API Overview\n\n## Endpoints\n- GET /health',
      provider: 'claude_routine',
      model: 'sonnet',
      createdAt: DateTime.parse('2026-12-04T00:01:00Z'),
      updatedAt: DateTime.parse('2026-12-04T00:01:00Z'),
    );

    final sharedOverrides = [
      artifactDetailProvider('art-1').overrideWith((ref) async => diagramArtifact),
      artifactDetailProvider('art-2').overrideWith((ref) async => docArtifact),
      connectedReposProvider.overrideWith((ref) async => const []),
    ];

    await tester.pumpWidget(
      ProviderScope(
        overrides: sharedOverrides,
        child: const MaterialApp(home: ArtifactDetailScreen(artifactId: 'art-1')),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Auth Flow Diagram'), findsOneWidget);
    expect(find.text('Pinch or drag to inspect diagram'), findsOneWidget);

    await tester.tap(find.byTooltip('View Source'));
    await tester.pumpAndSettle();
    expect(find.text('flowchart TD\n  User --> Backend'), findsOneWidget);

    await tester.pumpWidget(
      ProviderScope(
        overrides: sharedOverrides,
        child: const MaterialApp(
          home: ArtifactDetailScreen(key: ValueKey('doc'), artifactId: 'art-2'),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('API Overview'), findsAtLeastNWidgets(1));
    expect(find.text('Endpoints'), findsOneWidget);
  });

  testWidgets('CodieChatTab renders inline SVG diagram right inside chat bubble', (
    WidgetTester tester,
  ) async {
    final mockUser = UserModel(
      id: 'user-1',
      githubUserId: '123456',
      githubUsername: 'octocat',
      avatarUrl: null,
      createdAt: DateTime.parse('2026-12-01T00:00:00Z'),
    );
    final diagramArtifact = ArtifactModel(
      id: 'art-inline-1',
      userId: 'user-1',
      kind: 'mermaid_diagram',
      title: 'OAuth 2.0 Flow',
      prompt: 'Explain OAuth 2.0 flow in a diagram',
      sourceContent: 'flowchart LR\n  Phone --> Backend --> GitHub',
      renderedSvg:
          '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60"/></svg>',
      provider: 'gemini_antigravity',
      model: 'gemini-4-hydrogen-medium',
      createdAt: DateTime.parse('2026-12-04T00:00:00Z'),
      updatedAt: DateTime.parse('2026-12-04T00:00:00Z'),
    );
    final mockMessages = [
      AssistantMessageModel(
        id: 'msg-art-1',
        userId: 'user-1',
        role: 'assistant',
        intent: 'artifact',
        content: 'Created Mermaid diagram: "OAuth 2.0 Flow".',
        metadata: const {
          'artifactId': 'art-inline-1',
          'kind': 'mermaid_diagram',
          'provider': 'gemini_antigravity',
          'model': 'gemini-4-hydrogen-medium',
        },
        createdAt: DateTime.parse('2026-12-04T00:00:00Z'),
      ),
    ];

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authStateProvider.overrideWith(
            () => _TestAuthNotifier(
              AuthState(status: AuthStatus.authenticated, user: mockUser),
            ),
          ),
          assistantMessagesProvider.overrideWith((ref) async => mockMessages),
          artifactDetailProvider('art-inline-1').overrideWith(
            (ref) async => diagramArtifact,
          ),
          remindersProvider.overrideWith((ref) async => const []),
          memoriesProvider.overrideWith((ref) async => const []),
          connectedReposProvider.overrideWith((ref) async => const []),
          tasksProvider.overrideWith((ref) async => const []),
          credentialsProvider.overrideWith((ref) async => const []),
          backendHealthProvider.overrideWith((ref) async => {'status': 'ok'}),
        ],
        child: const WalkieCodieApp(),
      ),
    );

    await tester.pumpAndSettle();
    expect(find.text('OAuth 2.0 Flow'), findsOneWidget);
    expect(find.text('Tap to zoom'), findsOneWidget);
  });

  testWidgets('CodieChatTab displays multi-step tool pills and inline updated CV card, and PersonalFilesScreen renders uploaded CV', (
    WidgetTester tester,
  ) async {
    final mockUser = UserModel(
      id: 'user-1',
      githubUserId: '123456',
      githubUsername: 'octocat',
      avatarUrl: null,
      createdAt: DateTime.parse('2026-12-01T00:00:00Z'),
    );
    final cvFile = PersonalFileModel(
      id: 'file-cv-1',
      userId: 'user-1',
      name: 'Nipun_CV.md',
      category: 'cv',
      mimeType: 'text/markdown',
      textContent: '# Nipun Jayasinghe\n\n- Built Codie AI Assistant',
      version: 2,
      updatedBy: 'codie',
      createdAt: DateTime.parse('2026-12-04T00:00:00Z'),
      updatedAt: DateTime.parse('2026-12-04T00:10:00Z'),
    );
    final mockMessages = [
      AssistantMessageModel(
        id: 'msg-cv-1',
        userId: 'user-1',
        role: 'assistant',
        intent: 'chat',
        content: 'Updated Nipun_CV.md to v2.',
        metadata: const {
          'fileId': 'file-cv-1',
          'fileName': 'Nipun_CV.md',
          'fileVersion': 2,
          'provider': 'gemini_antigravity',
          'model': 'gemini-4-hydrogen-medium',
          'executedSteps': [
            {'tool': 'read_file', 'summary': 'Read Nipun_CV.md (v1)'},
            {'tool': 'update_file', 'summary': 'Updated Nipun_CV.md (v2)'},
          ],
        },
        createdAt: DateTime.parse('2026-12-04T00:10:00Z'),
      ),
    ];

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authStateProvider.overrideWith(
            () => _TestAuthNotifier(
              AuthState(status: AuthStatus.authenticated, user: mockUser),
            ),
          ),
          assistantMessagesProvider.overrideWith((ref) async => mockMessages),
          personalFileDetailProvider('file-cv-1').overrideWith((ref) async => cvFile),
          personalFilesProvider.overrideWith((ref) async => [cvFile]),
          remindersProvider.overrideWith((ref) async => const []),
          memoriesProvider.overrideWith((ref) async => const []),
          connectedReposProvider.overrideWith((ref) async => const []),
          tasksProvider.overrideWith((ref) async => const []),
          credentialsProvider.overrideWith((ref) async => const []),
          backendHealthProvider.overrideWith((ref) async => {'status': 'ok'}),
        ],
        child: const WalkieCodieApp(),
      ),
    );

    await tester.pumpAndSettle();
    expect(find.text('1. Read Nipun_CV.md (v1)'), findsOneWidget);
    expect(find.text('2. Updated Nipun_CV.md (v2)'), findsOneWidget);
    expect(find.text('Nipun_CV.md • v2'), findsOneWidget);
    expect(find.byTooltip('Attach or manage documents'), findsOneWidget);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authStateProvider.overrideWith(
            () => _TestAuthNotifier(
              AuthState(status: AuthStatus.authenticated, user: mockUser),
            ),
          ),
          assistantMessagesProvider.overrideWith((ref) async => mockMessages),
          personalFileDetailProvider('file-cv-1').overrideWith((ref) async => cvFile),
          personalFilesProvider.overrideWith((ref) async => [cvFile]),
          remindersProvider.overrideWith((ref) async => const []),
          memoriesProvider.overrideWith((ref) async => const []),
          connectedReposProvider.overrideWith((ref) async => const []),
          tasksProvider.overrideWith((ref) async => const []),
          credentialsProvider.overrideWith((ref) async => const []),
          backendHealthProvider.overrideWith((ref) async => {'status': 'ok'}),
        ],
        child: const MaterialApp(home: PersonalFilesScreen()),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('My Documents'), findsOneWidget);
    expect(find.text('Nipun_CV.md'), findsOneWidget);
  });

  testWidgets('InboxScreen renders Gmail OAuth/Calendar connectors, urgent email, and Approve & Send', (
    WidgetTester tester,
  ) async {
    final digest = InboxDigestModel(
      connectors: const ConnectorStatusModel(
        gmailOauthConfigured: true,
        gmailConnected: true,
        gmailEmail: 'nipun@gmail.com',
        calendarIcsConnected: true,
      ),
      unreadCount: 1,
      urgentCount: 1,
      draftedCount: 1,
      items: [
        InboxItemModel(
          id: 'inbox-1',
          userId: 'user-1',
          channel: 'email',
          externalId: 'gmail-1',
          sender: 'Alice Fernando',
          senderEmail: 'alice@example.com',
          subjectOrChat: 'Release Window Confirmation',
          summary: 'Alice asks to confirm the deployment window before 5pm.',
          priority: 'urgent',
          draftSubject: 'Re: Release Window Confirmation',
          draftReply: 'Hi Alice,\n\nConfirmed for 4pm.\n\nBest,\nNipun',
          status: 'drafted',
          receivedAt: DateTime.parse('2026-12-04T02:00:00Z'),
          createdAt: DateTime.parse('2026-12-04T02:00:00Z'),
          updatedAt: DateTime.parse('2026-12-04T02:00:00Z'),
        ),
        InboxItemModel(
          id: 'inbox-wa-1',
          userId: 'user-1',
          channel: 'whatsapp',
          externalId: 'wa-1',
          sender: 'Kasun Perera',
          subjectOrChat: 'Product Team',
          snippet: 'Please create an Onboarding doc and email Sara.',
          summary: 'Kasun asked to create an Onboarding doc and email Sara.',
          priority: 'normal',
          status: 'needs_input',
          receivedAt: DateTime.parse('2026-12-04T03:00:00Z'),
          createdAt: DateTime.parse('2026-12-04T03:00:00Z'),
          updatedAt: DateTime.parse('2026-12-04T03:00:00Z'),
        ),
      ],
      upcomingEvents: [
        CalendarEventModel(
          id: 'cal-1',
          userId: 'user-1',
          externalId: 'evt-1',
          title: 'Product Design Review',
          startsAt: DateTime.parse('2026-12-04T10:00:00Z'),
        ),
      ],
    );

    final sharedOverrides = [
      inboxDigestProvider.overrideWith((ref) async => digest),
      connectorStatusProvider.overrideWith((ref) async => digest.connectors),
      whatsappAccessGrantedProvider.overrideWith((ref) async => false),
      automationSettingsProvider.overrideWith(
        (ref) async => const AutomationSettingsModel(
          whatsappAutoReplyEnabled: true,
          allowedSenders: ['Nelum UL'],
          confidenceThreshold: 0.85,
          cooldownMinutes: 5,
        ),
      ),
      calendarEventsProvider.overrideWith((ref) async => digest.upcomingEvents),
      remindersProvider.overrideWith((ref) async => const []),
    ];

    await tester.pumpWidget(
      ProviderScope(
        overrides: sharedOverrides,
        child: const MaterialApp(home: InboxScreen()),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Inbox & Email'), findsOneWidget);
    expect(find.text('nipun@gmail.com'), findsOneWidget);
    expect(find.text('WhatsApp Catch-up'), findsOneWidget);
    expect(find.text('Auto-Reply ON • 1 allowed'), findsOneWidget);
    expect(find.text('NEEDS INPUT'), findsOneWidget);
    expect(find.text('Private iCal feed connected'), findsNothing);
    expect(find.text('URGENT'), findsOneWidget);
    expect(find.text('Release Window Confirmation'), findsOneWidget);
    expect(find.text('Kasun Perera'), findsOneWidget);
    expect(find.text('Approve & Reply'), findsOneWidget);
    expect(find.text('Ask Codie'), findsOneWidget);
    expect(find.text('Approve & Send'), findsOneWidget);

    await tester.tap(find.byTooltip('WhatsApp Auto-Reply Rules'));
    await tester.pumpAndSettle();
    expect(find.text('WhatsApp Autonomous Rules'), findsOneWidget);
    expect(find.text('Nelum UL'), findsOneWidget);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();

    await tester.ensureVisible(find.text('WhatsApp'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('WhatsApp'));
    await tester.pumpAndSettle();
    expect(find.text('Kasun Perera'), findsOneWidget);
    expect(find.text('Release Window Confirmation'), findsNothing);

    await tester.ensureVisible(find.text('Approve & Reply'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Approve & Reply'));
    await tester.pumpAndSettle();
    expect(find.text('Confirm & Reply on WhatsApp'), findsOneWidget);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('All'));
    await tester.pumpAndSettle();

    await tester.ensureVisible(find.text('Approve & Send'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Approve & Send'));
    await tester.pumpAndSettle();
    expect(find.text('Confirm & Send Email'), findsOneWidget);
    expect(find.text('To: alice@example.com'), findsOneWidget);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();

    await tester.pumpWidget(
      ProviderScope(
        overrides: sharedOverrides,
        child: const MaterialApp(home: Scaffold(body: RemindersTab())),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Google Calendar (.ics)'), findsOneWidget);
    expect(find.text('Private iCal feed connected'), findsOneWidget);
    expect(find.text('Upcoming Google Calendar'), findsOneWidget);
    expect(find.text('Product Design Review'), findsOneWidget);
  });
}
