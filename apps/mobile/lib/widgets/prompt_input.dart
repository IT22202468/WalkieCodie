import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../models/repo_model.dart';
import '../providers/credentials_provider.dart';
import '../providers/repos_provider.dart';
import '../providers/tasks_provider.dart';

class PromptInputCard extends ConsumerStatefulWidget {
  final List<RepoModel> connectedRepos;

  const PromptInputCard({
    super.key,
    required this.connectedRepos,
  });

  @override
  ConsumerState<PromptInputCard> createState() => _PromptInputCardState();
}

class _PromptInputCardState extends ConsumerState<PromptInputCard> {
  final TextEditingController _promptController = TextEditingController();

  @override
  void dispose() {
    _promptController.dispose();
    super.dispose();
  }

  Future<void> _submit(RepoModel activeRepo) async {
    final prompt = _promptController.text.trim();
    if (prompt.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Enter a prompt for Copilot first.')),
      );
      return;
    }

    final created = await ref.read(createTaskProvider.notifier).submitTask(
          repoId: activeRepo.id,
          prompt: prompt,
          provider: githubCopilotProviderId,
          baseBranch: activeRepo.defaultBranch,
        );

    if (created != null && mounted) {
      _promptController.clear();
      context.push('/task/${created.id}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final hasCopilot = ref.watch(hasCopilotCredentialProvider);
    final selectedRepo = ref.watch(selectedRepoProvider);
    final createState = ref.watch(createTaskProvider);

    final activeRepo = selectedRepo ??
        (widget.connectedRepos.isNotEmpty ? widget.connectedRepos.first : null);

    return Card(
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
                  'New Agent Task',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                ),
                Chip(
                  avatar: const Icon(Icons.code, size: 16),
                  label: const Text('Copilot'),
                  backgroundColor: Colors.blue.withValues(alpha: 0.1),
                ),
              ],
            ),
            const SizedBox(height: 8),
            if (!hasCopilot) ...[
              const Text(
                'Connect your GitHub Copilot PAT to launch remote coding tasks.',
                style: TextStyle(color: Colors.grey),
              ),
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed: () => context.push('/connect-copilot'),
                icon: const Icon(Icons.key),
                label: const Text('Connect GitHub Copilot'),
              ),
            ] else if (activeRepo == null) ...[
              const Text(
                'Select a repository first so Copilot knows where to work.',
                style: TextStyle(color: Colors.grey),
              ),
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed: () => context.push('/repos'),
                icon: const Icon(Icons.folder_open),
                label: const Text('Select Repository'),
              ),
            ] else ...[
              Row(
                children: [
                  const Icon(Icons.book_outlined, size: 16, color: Colors.blueAccent),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      '${activeRepo.fullName} (${activeRepo.defaultBranch})',
                      style: const TextStyle(fontWeight: FontWeight.w600),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  TextButton(
                    onPressed: () => context.push('/repos'),
                    child: const Text('Change'),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _promptController,
                minLines: 3,
                maxLines: 6,
                enabled: !createState.isSubmitting,
                decoration: InputDecoration(
                  hintText: 'Describe the bugfix, feature, or refactor...',
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
              ),
              if (createState.errorMessage != null) ...[
                const SizedBox(height: 10),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: Colors.red.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: Colors.red.withValues(alpha: 0.3)),
                  ),
                  child: Text(
                    createState.errorMessage!,
                    style: const TextStyle(color: Colors.red, fontSize: 13),
                  ),
                ),
              ],
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed:
                    createState.isSubmitting ? null : () => _submit(activeRepo),
                icon: createState.isSubmitting
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.send),
                label: Text(
                  createState.isSubmitting ? 'Launching Task...' : 'Send to Copilot',
                ),
                style: FilledButton.styleFrom(
                  minimumSize: const Size(double.infinity, 46),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
