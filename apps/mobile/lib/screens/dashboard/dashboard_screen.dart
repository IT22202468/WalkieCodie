import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import '../../core/theme/app_theme.dart';
import '../../providers/api_provider.dart';
import '../../providers/auth_provider.dart';
import '../../providers/credentials_provider.dart';
import '../../providers/repos_provider.dart';
import '../../providers/tasks_provider.dart';
import '../../widgets/codie_bot.dart';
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
    final colorScheme = Theme.of(context).colorScheme;

    if (authState.status == AuthStatus.initial) {
      return Scaffold(
        body: Center(child: CodieBot(state: CodieState.idle, size: 72)),
      );
    }

    final user = authState.user;

    return Scaffold(
      appBar: AppBar(
        title: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Hero(
              tag: 'codie_bot_hero',
              child: CodieBot(state: CodieState.idle, size: 28),
            ),
            const SizedBox(width: AppSpacing.sm),
            Text(
              'WalkieCodie',
              style: GoogleFonts.spaceGrotesk(
                fontSize: 18,
                fontWeight: FontWeight.w700,
                color: colorScheme.primary,
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            icon: PhosphorIcon(PhosphorIcons.chartBar()),
            tooltip: 'Usage & Alerts',
            onPressed: () => context.push('/usage'),
          ),
          IconButton(
            icon: PhosphorIcon(PhosphorIcons.arrowsClockwise()),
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
              icon: PhosphorIcon(PhosphorIcons.signOut()),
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
          padding: const EdgeInsets.all(AppSpacing.base),
          children: [
            if (user != null) ...[
              Card(
                child: ListTile(
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.base,
                    vertical: AppSpacing.xs,
                  ),
                  leading: CircleAvatar(
                    backgroundImage: user.avatarUrl != null
                        ? NetworkImage(user.avatarUrl!)
                        : null,
                    child: user.avatarUrl == null
                        ? PhosphorIcon(PhosphorIcons.user())
                        : null,
                  ),
                  title: Text(
                    '@${user.githubUsername}',
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                  subtitle: const Text('Connected with GitHub OAuth'),
                  trailing: TextButton.icon(
                    onPressed: () => context.push('/repos'),
                    icon: PhosphorIcon(PhosphorIcons.folder(), size: 18),
                    label: const Text('Pick Repo'),
                  ),
                ),
              ),
              const SizedBox(height: AppSpacing.base),
            ],

            // New Agent Task Prompt Composer
            PromptInputCard(
              connectedRepos: connectedReposAsync.asData?.value ?? const [],
            ),
            const SizedBox(height: AppSpacing.base),

            // Tasks List Card
            Card(
              child: Padding(
                padding: const EdgeInsets.all(AppSpacing.base),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text('Agent Tasks', style: context.cardTitle),
                        IconButton(
                          icon: PhosphorIcon(
                            PhosphorIcons.arrowsClockwise(),
                            size: 18,
                          ),
                          tooltip: 'Refresh Tasks',
                          onPressed: () => ref.invalidate(tasksProvider),
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    tasksAsync.when(
                      data: (tasks) {
                        if (tasks.isEmpty) {
                          return CodieBotEmptyState(
                            botState: CodieState.idle,
                            title: 'No agent tasks yet',
                            subtitle:
                                'Pick Copilot, Claude, or Gemini above and submit a prompt to launch a remote coding run.',
                          );
                        }
                        return AnimatedSwitcher(
                          duration: const Duration(milliseconds: 300),
                          child: Column(
                            key: ValueKey(tasks.length),
                            children: tasks.map((task) {
                              return ListTile(
                                contentPadding: EdgeInsets.zero,
                                title: Text(
                                  task.prompt,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                subtitle: Padding(
                                  padding: const EdgeInsets.only(top: 6),
                                  child: Wrap(
                                    spacing: AppSpacing.sm,
                                    runSpacing: 4,
                                    crossAxisAlignment:
                                        WrapCrossAlignment.center,
                                    children: [
                                      TaskStatusChip(status: task.status),
                                      ProviderBadge(
                                        provider: task.provider,
                                        compact: true,
                                      ),
                                      if (task.repoFullName != null)
                                        Text(
                                          task.repoFullName!,
                                          style: context.bodyMuted.copyWith(
                                            fontSize: 12,
                                          ),
                                        ),
                                    ],
                                  ),
                                ),
                                trailing: PhosphorIcon(PhosphorIcons.caretRight()),
                                onTap: () => context.push('/task/${task.id}'),
                              );
                            }).toList(),
                          ),
                        );
                      },
                      loading: () => const Padding(
                        padding: EdgeInsets.all(AppSpacing.sm),
                        child: Center(
                          child: CodieBot(
                            state: CodieState.inProgress,
                            size: 48,
                          ),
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
            const SizedBox(height: AppSpacing.base),

            // Connected Repositories Card
            Card(
              child: Padding(
                padding: const EdgeInsets.all(AppSpacing.base),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            'Repositories',
                            overflow: TextOverflow.ellipsis,
                            style: context.cardTitle,
                          ),
                        ),
                        const SizedBox(width: AppSpacing.sm),
                        FilledButton.tonalIcon(
                          onPressed: () => context.push('/repos'),
                          icon: PhosphorIcon(PhosphorIcons.plus(), size: 18),
                          label: const Text('Select Repo'),
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.md),
                    connectedReposAsync.when(
                      data: (repos) {
                        if (repos.isEmpty) {
                          return Text(
                            'No repository connected yet. Tap "Select Repo" to choose a repository and base branch.',
                            style: context.bodyMuted,
                          );
                        }
                        return Column(
                          children: repos.map((repo) {
                            final isSelected = selectedRepo?.id == repo.id;
                            return ListTile(
                              contentPadding: EdgeInsets.zero,
                              leading: PhosphorIcon(
                                isSelected
                                    ? PhosphorIcons.checkCircle()
                                    : PhosphorIcons.bookOpen(),
                                color: isSelected
                                    ? AppColors.success
                                    : colorScheme.primary,
                              ),
                              title: Text(
                                repo.fullName,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              subtitle: Text(
                                'Base branch: ${repo.defaultBranch}',
                              ),
                              trailing: IconButton(
                                icon: PhosphorIcon(PhosphorIcons.rocketLaunch()),
                                tooltip: 'View Deployments',
                                onPressed: () => _showRepoDeploymentsSheet(
                                  context,
                                  repo.fullName,
                                  repo.defaultBranch,
                                ),
                              ),
                              onTap: () => ref
                                  .read(selectedRepoProvider.notifier)
                                  .select(repo),
                            );
                          }).toList(),
                        );
                      },
                      loading: () => const Padding(
                        padding: EdgeInsets.all(AppSpacing.sm),
                        child: Center(
                          child: CodieBot(state: CodieState.queued, size: 48),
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
            const SizedBox(height: AppSpacing.base),

            // Backend Service Health Check
            Card(
              child: Padding(
                padding: const EdgeInsets.all(AppSpacing.base),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Backend Service Health', style: context.cardTitle),
                    const SizedBox(height: AppSpacing.md),
                    AnimatedSwitcher(
                      duration: const Duration(milliseconds: 300),
                      child: healthAsync.when(
                        data: (data) => _HealthBanner(
                          key: const ValueKey('healthy'),
                          isHealthy: true,
                          statusText:
                              'Status: ${data['status']?.toString().toUpperCase()}',
                          serviceText: 'Service: ${data['service']}',
                          pingText: 'Ping: ${data['timestamp']}',
                        ),
                        loading: () => const Padding(
                          key: ValueKey('loading'),
                          padding: EdgeInsets.all(AppSpacing.sm),
                          child: Center(
                            child: CodieBot(state: CodieState.queued, size: 44),
                          ),
                        ),
                        error: (err, _) => _HealthBanner(
                          key: const ValueKey('unhealthy'),
                          isHealthy: false,
                          statusText: 'Backend offline or unreachable',
                          serviceText: 'Start backend with: pnpm dev:backend',
                          pingText: err.toString(),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: AppSpacing.base),

            // Provider Readiness
            Text('Supported Providers', style: context.cardTitle),
            const SizedBox(height: AppSpacing.sm),
            _ProviderTile(
              accentColor: colorScheme.onSurface,
              avatarBg: colorScheme.onSurface.withValues(alpha: 0.85),
              icon: PhosphorIcons.code(),
              title: 'GitHub Copilot Agent (Tasks API)',
              subtitle: hasCopilot
                  ? 'Fine-grained PAT configured'
                  : 'Tap to connect your fine-grained PAT',
              isConnected: hasCopilot,
              onTap: () => context.push('/connect-copilot'),
            ),
            _ProviderTile(
              accentColor: AppColors.claudeAmber,
              avatarBg: AppColors.claudeAmber,
              icon: PhosphorIcons.sparkle(),
              title: 'Claude Code Routines & Max',
              subtitle: hasClaude
                  ? 'Claude Max (Routine/CLI) or API key active'
                  : 'Tap to connect Claude Max (Routine/CLI) or API key',
              isConnected: hasClaude,
              onTap: () => context.push('/connect-claude'),
            ),
            _ProviderTile(
              accentColor: AppColors.geminiPurple,
              avatarBg: AppColors.geminiPurple,
              icon: PhosphorIcons.diamond(),
              title: 'Google Gemini (Antigravity)',
              subtitle: hasGemini
                  ? 'Google AI Pro (agy CLI) active'
                  : 'Tap to enable with your Google AI Pro account',
              isConnected: hasGemini,
              onTap: () => context.push('/connect-gemini'),
            ),
            const SizedBox(height: AppSpacing.base),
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
        padding: const EdgeInsets.fromLTRB(
          AppSpacing.base,
          AppSpacing.base,
          AppSpacing.base,
          28,
        ),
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

class _HealthBanner extends StatelessWidget {
  final bool isHealthy;
  final String statusText;
  final String serviceText;
  final String pingText;

  const _HealthBanner({
    super.key,
    required this.isHealthy,
    required this.statusText,
    required this.serviceText,
    required this.pingText,
  });

  @override
  Widget build(BuildContext context) {
    final color = isHealthy ? AppColors.success : AppColors.warning;

    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(AppRadius.sm),
        border: Border.all(color: color.withValues(alpha: 0.3)),
      ),
      child: Row(
        children: [
          PhosphorIcon(
            isHealthy ? PhosphorIcons.checkCircle() : PhosphorIcons.info(),
            color: color,
          ),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  statusText,
                  style: TextStyle(fontWeight: FontWeight.w600, color: color),
                ),
                Text(serviceText, style: const TextStyle(fontSize: 13)),
                Text(
                  pingText,
                  style: TextStyle(
                    fontSize: 11,
                    color: Theme.of(
                      context,
                    ).colorScheme.onSurface.withValues(alpha: 0.5),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ProviderTile extends StatelessWidget {
  final Color accentColor;
  final Color avatarBg;
  final PhosphorIconData icon;
  final String title;
  final String subtitle;
  final bool isConnected;
  final VoidCallback onTap;

  const _ProviderTile({
    required this.accentColor,
    required this.avatarBg,
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.isConnected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return ListTile(
      leading: CircleAvatar(
        backgroundColor: avatarBg,
        child: PhosphorIcon(icon, color: Colors.white, size: 20),
      ),
      title: Text(title),
      subtitle: Text(subtitle),
      trailing: Chip(
        label: Text(isConnected ? 'Connected' : 'Setup'),
        backgroundColor: isConnected
            ? AppColors.success.withValues(alpha: 0.15)
            : AppColors.warning.withValues(alpha: 0.15),
        labelStyle: TextStyle(
          color: isConnected ? AppColors.success : AppColors.warning,
          fontWeight: FontWeight.w600,
          fontSize: 12,
        ),
        side: BorderSide.none,
      ),
      onTap: onTap,
    );
  }
}
