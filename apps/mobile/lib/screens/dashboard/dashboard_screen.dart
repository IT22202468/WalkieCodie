import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../providers/api_provider.dart';
import '../../providers/auth_provider.dart';
import '../../providers/credentials_provider.dart';
import '../../providers/repos_provider.dart';
import '../../providers/tasks_provider.dart';
import '../../widgets/deployment_status_card.dart';
import '../../widgets/prompt_input.dart';
import '../../widgets/provider_badge.dart';
import '../../widgets/state_views.dart';
import '../../widgets/task_status_chip.dart';

class DashboardScreen extends ConsumerWidget {
  const DashboardScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final authState = ref.watch(authStateProvider);
    final healthAsync = ref.watch(backendHealthProvider);
    final connectedReposAsync = ref.watch(connectedReposProvider);
    final selectedRepo = ref.watch(selectedRepoProvider);
    final hasCopilot = ref.watch(hasCopilotCredentialProvider);
    final hasClaude = ref.watch(hasClaudeCredentialProvider);
    final hasGemini = ref.watch(hasGeminiCredentialProvider);
    final tasksAsync = ref.watch(tasksProvider);

    if (authState.status == AuthStatus.initial) {
      return const Scaffold(
        body: Center(child: CircularProgressIndicator()),
      );
    }

    final user = authState.user;

    return Scaffold(
      appBar: AppBar(
        title: const Row(
          children: [
            Icon(Icons.terminal, color: Colors.blueAccent),
            SizedBox(width: 8),
            Text('WalkieCodie'),
          ],
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.bar_chart_outlined),
            tooltip: 'Usage & Alerts',
            onPressed: () => context.push('/usage'),
          ),
          IconButton(
            icon: const Icon(Icons.refresh),
            tooltip: 'Refresh Status',
            onPressed: () {
              ref.invalidate(backendHealthProvider);
              ref.invalidate(connectedReposProvider);
              ref.invalidate(credentialsProvider);
              ref.invalidate(tasksProvider);
            },
          ),
          if (user != null)
            IconButton(
              icon: const Icon(Icons.logout),
              tooltip: 'Sign Out',
              onPressed: () => ref.read(authStateProvider.notifier).signOut(),
            ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(backendHealthProvider);
          ref.invalidate(connectedReposProvider);
          ref.invalidate(credentialsProvider);
          ref.invalidate(tasksProvider);
        },
        child: ListView(
          padding: const EdgeInsets.all(16.0),
          children: [
            if (user != null) ...[
              Card(
                elevation: 1,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                child: ListTile(
                  leading: CircleAvatar(
                    backgroundImage:
                        user.avatarUrl != null ? NetworkImage(user.avatarUrl!) : null,
                    child: user.avatarUrl == null ? const Icon(Icons.person) : null,
                  ),
                  title: Text(
                    '@${user.githubUsername}',
                    style: const TextStyle(fontWeight: FontWeight.bold),
                  ),
                  subtitle: const Text('Connected with GitHub OAuth'),
                  trailing: TextButton.icon(
                    onPressed: () => context.push('/repos'),
                    icon: const Icon(Icons.folder_open),
                    label: const Text('Pick Repo'),
                  ),
                ),
              ),
              const SizedBox(height: 16),
            ],

            // New Agent Task Prompt Composer
            PromptInputCard(
              connectedRepos: connectedReposAsync.asData?.value ?? const [],
            ),
            const SizedBox(height: 16),

            // Tasks List Card
            Card(
              elevation: 2,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              child: Padding(
                padding: const EdgeInsets.all(16.0),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text(
                          'Agent Tasks',
                          style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                        ),
                        IconButton(
                          icon: const Icon(Icons.refresh, size: 18),
                          tooltip: 'Refresh Tasks',
                          onPressed: () => ref.invalidate(tasksProvider),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    tasksAsync.when(
                      data: (tasks) {
                        if (tasks.isEmpty) {
                          return const EmptyStateView(
                            icon: Icons.rocket_launch_outlined,
                            title: 'No agent tasks yet',
                            subtitle:
                                'Pick Copilot, Claude, or Gemini above and submit a prompt to launch a remote coding run.',
                          );
                        }
                        return Column(
                          children: tasks.map((task) {
                            return ListTile(
                              contentPadding: EdgeInsets.zero,
                              title: Text(
                                task.prompt,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontWeight: FontWeight.w600),
                              ),
                              subtitle: Padding(
                                padding: const EdgeInsets.only(top: 6.0),
                                child: Wrap(
                                  spacing: 8,
                                  runSpacing: 4,
                                  crossAxisAlignment: WrapCrossAlignment.center,
                                  children: [
                                    TaskStatusChip(status: task.status),
                                    ProviderBadge(
                                      provider: task.provider,
                                      compact: true,
                                    ),
                                    if (task.repoFullName != null)
                                      Text(
                                        task.repoFullName!,
                                        style: const TextStyle(
                                          fontSize: 12,
                                          color: Colors.grey,
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                              trailing: const Icon(Icons.chevron_right),
                              onTap: () => context.push('/task/${task.id}'),
                            );
                          }).toList(),
                        );
                      },
                      loading: () => const Center(
                        child: Padding(
                          padding: EdgeInsets.all(8.0),
                          child: CircularProgressIndicator(),
                        ),
                      ),
                      error: (err, _) => ErrorStateCard(
                        title: 'Unable to load tasks',
                        message: err.toString(),
                        onRetry: () => ref.invalidate(tasksProvider),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),

            // Connected Repositories Card
            Card(
              elevation: 1,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              child: Padding(
                padding: const EdgeInsets.all(16.0),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Expanded(
                          child: Text(
                            'Repositories',
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                          ),
                        ),
                        const SizedBox(width: 8),
                        FilledButton.tonalIcon(
                          onPressed: () => context.push('/repos'),
                          icon: const Icon(Icons.add, size: 18),
                          label: const Text('Select Repo'),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    connectedReposAsync.when(
                      data: (repos) {
                        if (repos.isEmpty) {
                          return const Text(
                            'No repository connected yet. Tap "Select Repo" to choose a repository and base branch.',
                            style: TextStyle(color: Colors.grey),
                          );
                        }
                        return Column(
                          children: repos.map((repo) {
                            final isSelected = selectedRepo?.id == repo.id;
                            return ListTile(
                              contentPadding: EdgeInsets.zero,
                              leading: Icon(
                                isSelected ? Icons.check_circle : Icons.book_outlined,
                                color: isSelected ? Colors.green : Colors.blueAccent,
                              ),
                              title: Text(
                                repo.fullName,
                                style: const TextStyle(fontWeight: FontWeight.w600),
                              ),
                              subtitle: Text('Base branch: ${repo.defaultBranch}'),
                              trailing: IconButton(
                                icon: const Icon(Icons.rocket_launch_outlined),
                                tooltip: 'View Deployments',
                                onPressed: () => _showRepoDeploymentsSheet(
                                  context,
                                  repo.fullName,
                                  repo.defaultBranch,
                                ),
                              ),
                              onTap: () =>
                                  ref.read(selectedRepoProvider.notifier).select(repo),
                            );
                          }).toList(),
                        );
                      },
                      loading: () => const Center(
                        child: Padding(
                          padding: EdgeInsets.all(8.0),
                          child: CircularProgressIndicator(),
                        ),
                      ),
                      error: (err, _) => ErrorStateCard(
                        title: 'Unable to load connected repos',
                        message: err.toString(),
                        onRetry: () => ref.invalidate(connectedReposProvider),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),

            // Backend Service Health Check
            Card(
              elevation: 1,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              child: Padding(
                padding: const EdgeInsets.all(16.0),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Backend Service Health',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(height: 12),
                    healthAsync.when(
                      data: (data) => Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: Colors.green.withValues(alpha: 0.1),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: Colors.green.withValues(alpha: 0.3)),
                        ),
                        child: Row(
                          children: [
                            const Icon(Icons.check_circle, color: Colors.green),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Status: ${data['status']?.toString().toUpperCase()}',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.bold,
                                      color: Colors.green,
                                    ),
                                  ),
                                  Text(
                                    'Service: ${data['service']}',
                                    style: const TextStyle(fontSize: 13),
                                  ),
                                  Text(
                                    'Ping: ${data['timestamp']}',
                                    style: const TextStyle(fontSize: 11, color: Colors.grey),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                      loading: () => const Center(
                        child: Padding(
                          padding: EdgeInsets.all(8.0),
                          child: CircularProgressIndicator(),
                        ),
                      ),
                      error: (err, stack) => Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: Colors.orange.withValues(alpha: 0.1),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: Colors.orange.withValues(alpha: 0.3)),
                        ),
                        child: Row(
                          children: [
                            const Icon(Icons.info_outline, color: Colors.orange),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Text(
                                    'Backend offline or unreachable',
                                    style: TextStyle(
                                        fontWeight: FontWeight.bold, color: Colors.orange),
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    'Start backend with: pnpm dev:backend\n($err)',
                                    style: const TextStyle(fontSize: 12, color: Colors.grey),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),

            // Provider Readiness
            const Text(
              'Supported Providers',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 8),
            ListTile(
              leading: const CircleAvatar(
                backgroundColor: Colors.black87,
                child: Icon(Icons.code, color: Colors.white),
              ),
              title: const Text('GitHub Copilot Agent (Tasks API)'),
              subtitle: Text(
                hasCopilot
                    ? 'Fine-grained PAT configured'
                    : 'Tap to connect your fine-grained PAT',
              ),
              trailing: Chip(
                label: Text(hasCopilot ? 'Connected' : 'Setup'),
                backgroundColor: hasCopilot
                    ? Colors.green.withValues(alpha: 0.15)
                    : Colors.orange.withValues(alpha: 0.15),
              ),
              onTap: () => context.push('/connect-copilot'),
            ),
            ListTile(
              leading: const CircleAvatar(
                backgroundColor: Color(0xFFD97706),
                child: Icon(Icons.auto_awesome, color: Colors.white),
              ),
              title: const Text('Claude Code Routines & Max'),
              subtitle: Text(
                hasClaude
                    ? 'Claude Max (Routine/CLI) or API key active'
                    : 'Tap to connect Claude Max (Routine/CLI) or API key',
              ),
              trailing: Chip(
                label: Text(hasClaude ? 'Connected' : 'Setup'),
                backgroundColor: hasClaude
                    ? Colors.green.withValues(alpha: 0.15)
                    : Colors.orange.withValues(alpha: 0.15),
              ),
              onTap: () => context.push('/connect-claude'),
            ),
            ListTile(
              leading: const CircleAvatar(
                backgroundColor: Color(0xFF7C3AED),
                child: Icon(Icons.diamond_outlined, color: Colors.white),
              ),
              title: const Text('Google Gemini (Antigravity)'),
              subtitle: Text(
                hasGemini
                    ? 'Google AI Pro (agy CLI) active'
                    : 'Tap to enable with your Google AI Pro account',
              ),
              trailing: Chip(
                label: Text(hasGemini ? 'Connected' : 'Setup'),
                backgroundColor: hasGemini
                    ? Colors.green.withValues(alpha: 0.15)
                    : Colors.orange.withValues(alpha: 0.15),
              ),
              onTap: () => context.push('/connect-gemini'),
            ),
          ],
        ),
      ),
    );
  }

  void _showRepoDeploymentsSheet(
    BuildContext context,
    String fullName,
    String defaultBranch,
  ) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 28),
        child: Consumer(
          builder: (sheetContext, sheetRef, _) {
            final args = (fullName: fullName, ref: defaultBranch);
            return SingleChildScrollView(
              child: DeploymentStatusCard(
                title: '$fullName ($defaultBranch)',
                deploymentAsync: sheetRef.watch(repoDeploymentsProvider(args)),
                onRefresh: () =>
                    sheetRef.invalidate(repoDeploymentsProvider(args)),
              ),
            );
          },
        ),
      ),
    );
  }
}
