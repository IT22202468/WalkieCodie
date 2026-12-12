import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import '../models/provider_models.dart';
import '../models/repo_model.dart';
import '../models/task_model.dart';
import '../providers/credentials_provider.dart';
import '../providers/repos_provider.dart';
import '../providers/tasks_provider.dart';

class _SelectedProviderNotifier extends Notifier<String> {
  @override
  String build() => githubCopilotProviderId;

  void select(String providerId) => state = providerId;
}

final selectedProviderProvider =
    NotifierProvider<_SelectedProviderNotifier, String>(
  _SelectedProviderNotifier.new,
);

class _ProviderUiMeta {
  final String displayName;
  final String connectRoute;
  final String connectCta;
  final String setupHint;
  final bool isConnected;

  const _ProviderUiMeta({
    required this.displayName,
    required this.connectRoute,
    required this.connectCta,
    required this.setupHint,
    required this.isConnected,
  });
}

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
  String _selectedMode = 'edit';
  String _selectedEffort = 'medium';
  String? _selectedModel;
  String? _continueTaskId;

  @override
  void dispose() {
    _promptController.dispose();
    super.dispose();
  }

  _ProviderUiMeta _metaFor(
    String providerId, {
    required bool hasCopilot,
    required bool hasClaude,
    required bool hasGemini,
  }) {
    switch (providerId) {
      case claudeRoutineProviderId:
        return _ProviderUiMeta(
          displayName: 'Claude',
          connectRoute: '/connect-claude',
          connectCta: 'Connect Claude Code',
          setupHint:
              'Connect your Anthropic API key (or Routine trigger) to launch Claude cloud coding tasks.',
          isConnected: hasClaude,
        );
      case geminiAntigravityProviderId:
        return _ProviderUiMeta(
          displayName: 'Gemini',
          connectRoute: '/connect-gemini',
          connectCta: 'Enable Gemini (AI Pro)',
          setupHint:
              'Enable Google Gemini via Antigravity CLI (using your Google AI Pro account) to launch coding tasks.',
          isConnected: hasGemini,
        );
      case githubCopilotProviderId:
      default:
        return _ProviderUiMeta(
          displayName: 'Copilot',
          connectRoute: '/connect-copilot',
          connectCta: 'Connect GitHub Copilot',
          setupHint:
              'Connect your GitHub Copilot PAT to launch remote coding tasks.',
          isConnected: hasCopilot,
        );
    }
  }

  Future<void> _submit(
    RepoModel activeRepo,
    String selectedProvider,
    _ProviderUiMeta meta,
    String? continueTaskId,
  ) async {
    final prompt = _promptController.text.trim();
    if (prompt.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Enter a prompt for ${meta.displayName} first.')),
      );
      return;
    }

    final effectiveMode = continueTaskId != null ? 'edit' : _selectedMode;
    final created = await ref.read(createTaskProvider.notifier).submitTask(
          repoId: activeRepo.id,
          prompt: prompt,
          provider: selectedProvider,
          baseBranch: activeRepo.defaultBranch,
          mode: effectiveMode,
          effort: _selectedEffort,
          model: _selectedModel,
          continueTaskId: continueTaskId,
        );

    if (created != null && mounted) {
      _promptController.clear();
      setState(() {
        _continueTaskId = null;
      });
      context.push('/task/${created.id}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final selectedProvider = ref.watch(selectedProviderProvider);
    final hasCopilot = ref.watch(hasCopilotCredentialProvider);
    final hasClaude = ref.watch(hasClaudeCredentialProvider);
    final hasGemini = ref.watch(hasGeminiCredentialProvider);
    final selectedRepo = ref.watch(selectedRepoProvider);
    final createState = ref.watch(createTaskProvider);

    final meta = _metaFor(
      selectedProvider,
      hasCopilot: hasCopilot,
      hasClaude: hasClaude,
      hasGemini: hasGemini,
    );

    final activeRepo = selectedRepo ??
        (widget.connectedRepos.isNotEmpty ? widget.connectedRepos.first : null);
    final supportsAskMode = selectedProvider != githubCopilotProviderId;
    final effectiveMode = supportsAskMode ? _selectedMode : 'edit';
    final availableModels = modelsForProvider(selectedProvider);
    final selectedModelValue =
        availableModels.any((m) => m.id == (_selectedModel ?? ''))
            ? (_selectedModel ?? '')
            : '';
    final allTasks = ref.watch(tasksProvider).asData?.value ?? const <TaskModel>[];
    final continuableTasks = activeRepo == null
        ? const <TaskModel>[]
        : allTasks
            .where(
              (t) =>
                  t.repoId == activeRepo.id &&
                  t.mode == 'edit' &&
                  (t.status == TaskStatus.awaitingReview ||
                      t.status == TaskStatus.completed),
            )
            .toList();
    final validContinueId =
        continuableTasks.any((t) => t.id == _continueTaskId)
            ? _continueTaskId
            : null;
    final isAskMode = effectiveMode == 'ask' && validContinueId == null;

    return Card(
      elevation: 2,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      child: Padding(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'New Agent Task',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 10),
            SizedBox(
              width: double.infinity,
              child: SegmentedButton<String>(
                showSelectedIcon: false,
                style: ButtonStyle(
                  visualDensity: VisualDensity.compact,
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                ),
                segments: [
                  const ButtonSegment<String>(
                    value: githubCopilotProviderId,
                    label: Text('Copilot', overflow: TextOverflow.ellipsis),
                  ),
                  const ButtonSegment<String>(
                    value: claudeRoutineProviderId,
                    label: Text('Claude', overflow: TextOverflow.ellipsis),
                  ),
                  const ButtonSegment<String>(
                    value: geminiAntigravityProviderId,
                    label: Text('Gemini', overflow: TextOverflow.ellipsis),
                  ),
                ],
                selected: {selectedProvider},
                onSelectionChanged: createState.isSubmitting
                    ? null
                    : (selection) {
                        final nextProvider = selection.first;
                        ref
                            .read(selectedProviderProvider.notifier)
                            .select(nextProvider);
                        setState(() {
                          _selectedModel = null;
                          if (nextProvider == githubCopilotProviderId) {
                            _selectedMode = 'edit';
                          }
                        });
                      },
              ),
            ),
            const SizedBox(height: 12),
            if (!meta.isConnected) ...[
              Text(
                meta.setupHint,
                style: const TextStyle(color: Colors.grey),
              ),
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed: () => context.push(meta.connectRoute),
                icon: PhosphorIcon(PhosphorIcons.signIn()),
                label: Text(meta.connectCta),
              ),
            ] else if (activeRepo == null) ...[
              Text(
                'Select a repository first so ${meta.displayName} knows where to work.',
                style: const TextStyle(color: Colors.grey),
              ),
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed: () => context.push('/repos'),
                icon: PhosphorIcon(PhosphorIcons.folder()),
                label: const Text('Select Repository'),
              ),
            ] else ...[
              Row(
                children: [
                  PhosphorIcon(
                    PhosphorIcons.bookOpen(),
                    size: 16,
                    color: Colors.blueAccent,
                  ),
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
              const SizedBox(height: 6),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  ChoiceChip(
                    visualDensity: VisualDensity.compact,
                    materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    label: const Text('Edit Code', style: TextStyle(fontSize: 12)),
                    selected: !isAskMode,
                    onSelected: createState.isSubmitting
                        ? null
                        : (_) {
                            setState(() {
                              _selectedMode = 'edit';
                            });
                          },
                  ),
                  if (supportsAskMode)
                    ChoiceChip(
                      visualDensity: VisualDensity.compact,
                      materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      label: const Text('Ask Repo', style: TextStyle(fontSize: 12)),
                      avatar: PhosphorIcon(PhosphorIcons.chatCircle(), size: 14),
                      selected: isAskMode,
                      onSelected: createState.isSubmitting || validContinueId != null
                          ? null
                          : (_) {
                              setState(() {
                                _selectedMode = 'ask';
                                if (_selectedEffort == 'medium') {
                                  _selectedEffort = 'low';
                                }
                              });
                            },
                    ),
                  ...taskEffortOptions.map(
                    (opt) => ChoiceChip(
                      visualDensity: VisualDensity.compact,
                      materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      label: Text(opt.label, style: const TextStyle(fontSize: 12)),
                      tooltip: opt.subtitle,
                      selected: _selectedEffort == opt.id,
                      onSelected: createState.isSubmitting
                          ? null
                          : (_) {
                              setState(() {
                                _selectedEffort = opt.id;
                              });
                            },
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                initialValue: selectedModelValue,
                isExpanded: true,
                decoration: InputDecoration(
                  labelText: 'Model',
                  isDense: true,
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 8,
                  ),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(10),
                  ),
                ),
                items: availableModels
                    .map(
                      (m) => DropdownMenuItem<String>(
                        value: m.id,
                        child: Text(
                          m.label,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    )
                    .toList(),
                onChanged: createState.isSubmitting
                    ? null
                    : (val) {
                        setState(() {
                          _selectedModel =
                              val == null || val.isEmpty ? null : val;
                        });
                      },
              ),
              if (continuableTasks.isNotEmpty) ...[
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  initialValue: validContinueId ?? '',
                  isExpanded: true,
                  decoration: InputDecoration(
                    labelText: 'Target Session',
                    isDense: true,
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 10,
                    ),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(10),
                    ),
                  ),
                  items: [
                    const DropdownMenuItem<String>(
                      value: '',
                      child: Text('New Task & Branch'),
                    ),
                    ...continuableTasks.take(10).map(
                          (task) => DropdownMenuItem<String>(
                            value: task.id,
                            child: Text(
                              'Continue: ${task.prompt}',
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ),
                  ],
                  onChanged: createState.isSubmitting
                      ? null
                      : (val) {
                          setState(() {
                            _continueTaskId =
                                val == null || val.isEmpty ? null : val;
                            if (_continueTaskId != null) {
                              _selectedMode = 'edit';
                            }
                          });
                        },
                ),
              ],
              const SizedBox(height: 10),
              TextField(
                controller: _promptController,
                minLines: 3,
                maxLines: 6,
                enabled: !createState.isSubmitting,
                decoration: InputDecoration(
                  hintText: isAskMode
                      ? 'Ask a read-only question about ${activeRepo.fullName}...'
                      : validContinueId != null
                          ? 'Describe follow-up changes for the existing branch...'
                          : 'Describe the bugfix, feature, or refactor for ${meta.displayName}...',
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
                    border:
                        Border.all(color: Colors.red.withValues(alpha: 0.3)),
                  ),
                  child: Text(
                    createState.errorMessage!,
                    style: const TextStyle(color: Colors.red, fontSize: 13),
                  ),
                ),
              ],
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed: createState.isSubmitting
                    ? null
                    : () => _submit(
                          activeRepo,
                          selectedProvider,
                          meta,
                          validContinueId,
                        ),
                icon: createState.isSubmitting
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : PhosphorIcon(
                        isAskMode
                            ? PhosphorIcons.chatCircle()
                            : PhosphorIcons.paperPlaneRight(),
                      ),
                label: Text(
                  createState.isSubmitting
                      ? 'Launching Task...'
                      : validContinueId != null
                          ? 'Continue on ${meta.displayName}'
                          : isAskMode
                              ? 'Ask ${meta.displayName}'
                              : 'Send to ${meta.displayName}',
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
