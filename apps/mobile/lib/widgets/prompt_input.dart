import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../models/provider_models.dart';
import '../models/repo_model.dart';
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

class _SelectedCodingModelsNotifier extends Notifier<Map<String, String>> {
  @override
  Map<String, String> build() => const {};

  void setModel(String providerId, String modelId) {
    state = {...state, providerId: modelId};
  }
}

final selectedCodingModelsProvider =
    NotifierProvider<_SelectedCodingModelsNotifier, Map<String, String>>(
  _SelectedCodingModelsNotifier.new,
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
    String? selectedModel,
    _ProviderUiMeta meta,
  ) async {
    final prompt = _promptController.text.trim();
    if (prompt.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Enter a prompt for ${meta.displayName} first.')),
      );
      return;
    }

    final created = await ref.read(createTaskProvider.notifier).submitTask(
          repoId: activeRepo.id,
          prompt: prompt,
          provider: selectedProvider,
          baseBranch: activeRepo.defaultBranch,
          model: selectedModel != null && selectedModel.isNotEmpty ? selectedModel : null,
        );

    if (created != null && mounted) {
      _promptController.clear();
      context.push('/task/${created.id}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final selectedProvider = ref.watch(selectedProviderProvider);
    final selectedModelsMap = ref.watch(selectedCodingModelsProvider);
    final modelOptions = codingModelsForProvider(selectedProvider);
    final rawSelectedModel = selectedModelsMap[selectedProvider] ?? '';
    final selectedModel =
        modelOptions.any((m) => m.id == rawSelectedModel) ? rawSelectedModel : '';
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
                segments: const [
                  ButtonSegment<String>(
                    value: githubCopilotProviderId,
                    icon: Icon(Icons.code, size: 16),
                    label: Text('Copilot'),
                  ),
                  ButtonSegment<String>(
                    value: claudeRoutineProviderId,
                    icon: Icon(Icons.auto_awesome, size: 16),
                    label: Text('Claude'),
                  ),
                  ButtonSegment<String>(
                    value: geminiAntigravityProviderId,
                    icon: Icon(Icons.diamond_outlined, size: 16),
                    label: Text('Gemini'),
                  ),
                ],
                selected: {selectedProvider},
                onSelectionChanged: createState.isSubmitting
                    ? null
                    : (selection) {
                        ref
                            .read(selectedProviderProvider.notifier)
                            .select(selection.first);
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
                icon: const Icon(Icons.key),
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
                icon: const Icon(Icons.folder_open),
                label: const Text('Select Repository'),
              ),
            ] else ...[
              Row(
                children: [
                  const Icon(
                    Icons.book_outlined,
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
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                key: ValueKey('coding-model-$selectedProvider-$selectedModel'),
                initialValue: selectedModel,
                isExpanded: true,
                decoration: InputDecoration(
                  labelText: '${meta.displayName} Model',
                  isDense: true,
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 10,
                  ),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
                items: modelOptions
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
                        if (val != null) {
                          ref
                              .read(selectedCodingModelsProvider.notifier)
                              .setModel(selectedProvider, val);
                        }
                      },
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _promptController,
                minLines: 3,
                maxLines: 6,
                enabled: !createState.isSubmitting,
                decoration: InputDecoration(
                  hintText:
                      'Describe the bugfix, feature, or refactor for ${meta.displayName}...',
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
                    : () => _submit(activeRepo, selectedProvider, selectedModel, meta),
                icon: createState.isSubmitting
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.send),
                label: Text(
                  createState.isSubmitting
                      ? 'Launching Task...'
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
