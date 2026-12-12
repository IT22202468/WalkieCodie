import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/theme/app_theme.dart';
import '../../core/ui/app_messenger.dart';
import '../../models/github_repo_model.dart';
import '../../providers/api_provider.dart';
import '../../providers/repos_provider.dart';
import '../../widgets/codie_bot.dart';
import '../../widgets/state_views.dart';

class ReposScreen extends ConsumerStatefulWidget {
  const ReposScreen({super.key});

  @override
  ConsumerState<ReposScreen> createState() => _ReposScreenState();
}

class _ReposScreenState extends ConsumerState<ReposScreen> {
  final TextEditingController _searchController = TextEditingController();
  Timer? _debounce;

  @override
  void dispose() {
    _debounce?.cancel();
    _searchController.dispose();
    super.dispose();
  }

  void _onSearchChanged(String value) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () {
      if (mounted) {
        ref.read(repoSearchQueryProvider.notifier).setQuery(value);
      }
    });
  }

  Future<void> _openBranchPicker(GitHubRepoSummaryModel repo) async {
    final selectedBranch = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      builder: (context) => _BranchPickerSheet(repo: repo),
    );

    if (selectedBranch == null || !mounted) {
      return;
    }

    try {
      final client = ref.read(apiClientProvider);
      final connected = await client.connectRepo(
        githubRepoId: repo.githubRepoId,
        fullName: repo.fullName,
        defaultBranch: selectedBranch,
      );
      ref.read(selectedRepoProvider.notifier).select(connected);
      ref.invalidate(connectedReposProvider);

      if (mounted) {
        showAppSnackBar(
          context,
          'Connected ${connected.fullName} ($selectedBranch)',
        );
        context.pop();
      }
    } catch (err) {
      if (mounted) {
        showAppSnackBar(context, 'Failed to connect repo: $err', isError: true);
      }
    }
  }

  Future<void> _showOrgHelpDialog() async {
    await showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Missing Organization Repos?'),
        content: const SingleChildScrollView(
          child: Text(
            'If an organization repository does not appear:\n\n'
            '1. GitHub restricts OAuth Apps from reading organization repos until approved.\n'
            '2. Open GitHub Settings → Applications → Authorized OAuth Apps → WalkieCodie, then click "Grant" next to your organization.\n'
            '3. Or try typing the exact "org/repo" name in the search box, or Sign Out & Sign In again to grant read:org access.',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: const Text('Close'),
          ),
          FilledButton.icon(
            onPressed: () async {
              final uri = Uri.parse('https://github.com/settings/applications');
              Navigator.of(dialogContext).pop();
              await launchUrl(uri, mode: LaunchMode.externalApplication);
            },
            icon: PhosphorIcon(PhosphorIcons.arrowSquareOut(), size: 16),
            label: const Text('GitHub Settings'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final reposAsync = ref.watch(githubReposProvider);
    final colorScheme = Theme.of(context).colorScheme;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Select Repository', overflow: TextOverflow.ellipsis),
        actions: [
          IconButton(
            icon: PhosphorIcon(PhosphorIcons.question()),
            tooltip: 'Organization Repos Help',
            onPressed: _showOrgHelpDialog,
          ),
          IconButton(
            icon: PhosphorIcon(PhosphorIcons.arrowsClockwise()),
            tooltip: 'Refresh Repositories',
            onPressed: () => ref.invalidate(githubReposProvider),
          ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(
              AppSpacing.base,
              AppSpacing.md,
              AppSpacing.base,
              AppSpacing.sm,
            ),
            child: TextField(
              controller: _searchController,
              onChanged: _onSearchChanged,
              decoration: InputDecoration(
                hintText: 'Search GitHub repositories...',
                prefixIcon: PhosphorIcon(PhosphorIcons.magnifyingGlass()),
                suffixIcon: _searchController.text.isNotEmpty
                    ? IconButton(
                        icon: PhosphorIcon(PhosphorIcons.x()),
                        onPressed: () {
                          _searchController.clear();
                          ref
                              .read(repoSearchQueryProvider.notifier)
                              .setQuery('');
                        },
                      )
                    : null,
              ),
            ),
          ),
          Expanded(
            child: reposAsync.when(
              data: (repos) {
                if (repos.isEmpty) {
                  return Center(
                    child: Padding(
                      padding: const EdgeInsets.all(AppSpacing.xl),
                      child: EmptyStateView(
                        icon: PhosphorIcons.folderMinus(),
                        title: 'No matching repositories',
                        subtitle:
                            'Try clearing your search or refreshing your GitHub repository list.',
                      ),
                    ),
                  );
                }
                return RefreshIndicator(
                  onRefresh: () async {
                    ref.invalidate(githubReposProvider);
                    await ref.read(githubReposProvider.future);
                  },
                  child: ListView.separated(
                    itemCount: repos.length,
                    separatorBuilder: (_, _) => const Divider(height: 1),
                    itemBuilder: (context, index) {
                      final repo = repos[index];
                      return ListTile(
                        leading: CircleAvatar(
                          backgroundColor: repo.isPrivate
                              ? AppColors.warning.withValues(alpha: 0.15)
                              : colorScheme.primaryContainer,
                          child: PhosphorIcon(
                            repo.isPrivate
                                ? PhosphorIcons.lock()
                                : PhosphorIcons.globe(),
                            color: repo.isPrivate
                                ? AppColors.warning
                                : colorScheme.primary,
                            size: 20,
                          ),
                        ),
                        title: Text(
                          repo.fullName,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        subtitle: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            if (repo.description != null &&
                                repo.description!.isNotEmpty)
                              Text(
                                repo.description!,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            const SizedBox(height: 4),
                            Row(
                              children: [
                                PhosphorIcon(
                                  PhosphorIcons.gitBranch(),
                                  size: 14,
                                  color: colorScheme.onSurface.withValues(
                                    alpha: 0.45,
                                  ),
                                ),
                                const SizedBox(width: 4),
                                Expanded(
                                  child: Text(
                                    repo.defaultBranch,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      fontSize: 12,
                                      color: colorScheme.onSurface.withValues(
                                        alpha: 0.45,
                                      ),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                        trailing: PhosphorIcon(PhosphorIcons.caretRight()),
                        onTap: () => _openBranchPicker(repo),
                      );
                    },
                  ),
                );
              },
              loading: () => const Center(
                child: CodieBot(state: CodieState.queued, size: 72),
              ),
              error: (err, _) => Center(
                child: Padding(
                  padding: const EdgeInsets.all(AppSpacing.xl),
                  child: ErrorStateCard(
                    title: 'Could not load repositories',
                    message: err.toString(),
                    onRetry: () => ref.invalidate(githubReposProvider),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _BranchPickerSheet extends ConsumerStatefulWidget {
  final GitHubRepoSummaryModel repo;

  const _BranchPickerSheet({required this.repo});

  @override
  ConsumerState<_BranchPickerSheet> createState() => _BranchPickerSheetState();
}

class _BranchPickerSheetState extends ConsumerState<_BranchPickerSheet> {
  late Future<List<GitHubBranchModel>> _branchesFuture;

  @override
  void initState() {
    super.initState();
    _branchesFuture = ref
        .read(apiClientProvider)
        .getRepoBranches(widget.repo.owner, widget.repo.name);
  }

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.base),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Choose Base Branch',
              style: Theme.of(
                context,
              ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 4),
            Text(
              widget.repo.fullName,
              style: TextStyle(
                color: colorScheme.onSurface.withValues(alpha: 0.5),
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 320),
              child: FutureBuilder<List<GitHubBranchModel>>(
                future: _branchesFuture,
                builder: (context, snapshot) {
                  if (snapshot.connectionState == ConnectionState.waiting) {
                    return const SizedBox(
                      height: 120,
                      child: Center(
                        child: CodieBot(state: CodieState.queued, size: 56),
                      ),
                    );
                  }
                  if (snapshot.hasError) {
                    return ListTile(
                      leading: PhosphorIcon(PhosphorIcons.gitBranch()),
                      title: Text(widget.repo.defaultBranch),
                      subtitle: const Text('Use default branch'),
                      onTap: () =>
                          Navigator.of(context).pop(widget.repo.defaultBranch),
                    );
                  }
                  final branches = snapshot.data ?? const [];
                  if (branches.isEmpty) {
                    return ListTile(
                      leading: PhosphorIcon(PhosphorIcons.gitBranch()),
                      title: Text(widget.repo.defaultBranch),
                      onTap: () =>
                          Navigator.of(context).pop(widget.repo.defaultBranch),
                    );
                  }
                  return ListView.builder(
                    shrinkWrap: true,
                    itemCount: branches.length,
                    itemBuilder: (context, index) {
                      final branch = branches[index];
                      final isDefault =
                          branch.name == widget.repo.defaultBranch;
                      return ListTile(
                        leading: PhosphorIcon(
                          PhosphorIcons.gitBranch(),
                          color: isDefault ? colorScheme.primary : null,
                        ),
                        title: Text(branch.name),
                        trailing: isDefault
                            ? Chip(
                                label: const Text('default'),
                                side: BorderSide.none,
                                backgroundColor: colorScheme.primaryContainer,
                              )
                            : (branch.isProtected
                                  ? PhosphorIcon(
                                      PhosphorIcons.shield(),
                                      size: 18,
                                    )
                                  : null),
                        onTap: () => Navigator.of(context).pop(branch.name),
                      );
                    },
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}
