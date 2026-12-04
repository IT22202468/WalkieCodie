import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../providers/auth_provider.dart';
import '../screens/auth/connect_claude_screen.dart';
import '../screens/auth/connect_copilot_screen.dart';
import '../screens/auth/connect_gemini_screen.dart';
import '../screens/auth/login_screen.dart';
import '../screens/codie/artifact_detail_screen.dart';
import '../screens/codie/artifacts_screen.dart';
import '../screens/codie/codie_home_shell.dart';
import '../screens/codie/inbox_screen.dart';
import '../screens/codie/memories_screen.dart';
import '../screens/codie/personal_files_screen.dart';
import '../screens/dashboard/repos_screen.dart';
import '../screens/dashboard/usage_screen.dart';
import '../screens/task/task_detail_screen.dart';

final appRouterProvider = Provider<GoRouter>((ref) {
  final refreshNotifier = ValueNotifier<int>(0);
  ref.listen<AuthState>(authStateProvider, (_, _) {
    refreshNotifier.value++;
  });
  ref.onDispose(refreshNotifier.dispose);

  return GoRouter(
    initialLocation: '/',
    refreshListenable: refreshNotifier,
    redirect: (context, state) {
      final authState = ref.read(authStateProvider);
      if (authState.status == AuthStatus.initial) {
        return null;
      }

      final isLoggingIn = state.matchedLocation == '/login';
      if (!authState.isAuthenticated && !isLoggingIn) {
        return '/login';
      }
      if (authState.isAuthenticated && isLoggingIn) {
        return '/';
      }
      return null;
    },
    routes: [
      GoRoute(
        path: '/',
        builder: (context, state) {
          final tabParam = int.tryParse(state.uri.queryParameters['tab'] ?? '') ?? 0;
          return CodieHomeShell(initialTab: tabParam);
        },
      ),
      GoRoute(
        path: '/memories',
        builder: (context, state) => const MemoriesScreen(),
      ),
      GoRoute(
        path: '/inbox',
        builder: (context, state) => const InboxScreen(),
      ),
      GoRoute(
        path: '/artifacts',
        builder: (context, state) => const ArtifactsScreen(),
      ),
      GoRoute(
        path: '/artifacts/:id',
        builder: (context, state) {
          final id = state.pathParameters['id'] ?? '';
          return ArtifactDetailScreen(key: ValueKey(id), artifactId: id);
        },
      ),
      GoRoute(
        path: '/files',
        builder: (context, state) => const PersonalFilesScreen(),
      ),
      GoRoute(
        path: '/files/:id',
        builder: (context, state) {
          final id = state.pathParameters['id'] ?? '';
          return PersonalFileDetailScreen(key: ValueKey(id), fileId: id);
        },
      ),
      GoRoute(
        path: '/login',
        builder: (context, state) => const LoginScreen(),
      ),
      GoRoute(
        path: '/repos',
        builder: (context, state) => const ReposScreen(),
      ),
      GoRoute(
        path: '/usage',
        builder: (context, state) => const UsageScreen(),
      ),
      GoRoute(
        path: '/connect-copilot',
        builder: (context, state) => const ConnectCopilotScreen(),
      ),
      GoRoute(
        path: '/connect-claude',
        builder: (context, state) => const ConnectClaudeScreen(),
      ),
      GoRoute(
        path: '/connect-gemini',
        builder: (context, state) => const ConnectGeminiScreen(),
      ),
      GoRoute(
        path: '/task/:id',
        builder: (context, state) {
          final id = state.pathParameters['id'] ?? '';
          return TaskDetailScreen(key: ValueKey(id), taskId: id);
        },
      ),
    ],
  );
});
