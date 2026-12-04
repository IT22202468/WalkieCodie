import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/ui/app_messenger.dart';
import '../../models/codie_models.dart';
import '../../models/provider_models.dart';
import '../../providers/codie_provider.dart';
import '../../providers/credentials_provider.dart';
import '../../providers/repos_provider.dart';
import '../../widgets/state_views.dart';

class ArtifactsScreen extends ConsumerStatefulWidget {
  const ArtifactsScreen({super.key});

  @override
  ConsumerState<ArtifactsScreen> createState() => _ArtifactsScreenState();
}

class _ArtifactsScreenState extends ConsumerState<ArtifactsScreen> {
  String _filter = 'all'; // 'all' | 'markdown_doc' | 'mermaid_diagram'

  Future<void> _openGenerateDialog() async {
    final created = await showDialog<ArtifactModel>(
      context: context,
      builder: (_) => const _GenerateArtifactDialog(),
    );
    if (created != null && mounted) {
      context.push('/artifacts/${created.id}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final artifactsAsync = ref.watch(artifactsProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Docs & Diagrams'),
        actions: [
          IconButton(
            icon: const Icon(Icons.add),
            tooltip: 'Generate Doc or Diagram',
            onPressed: _openGenerateDialog,
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(artifactsProvider),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Row(
              children: [
                Expanded(
                  child: SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(value: 'all', label: Text('All')),
                      ButtonSegment(value: 'markdown_doc', label: Text('Docs')),
                      ButtonSegment(value: 'mermaid_diagram', label: Text('Diagrams')),
                    ],
                    selected: {_filter},
                    onSelectionChanged: (val) => setState(() => _filter = val.first),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            artifactsAsync.when(
              data: (items) {
                final filtered = _filter == 'all'
                    ? items
                    : items.where((a) => a.kind == _filter).toList();

                if (filtered.isEmpty) {
                  return EmptyStateView(
                    icon: Icons.schema_outlined,
                    title: 'No docs or diagrams yet',
                    subtitle:
                        'Tap + or ask Codie to "Draw an architecture diagram" or "Write docs" in chat.',
                    actionLabel: 'Generate Now',
                    onAction: _openGenerateDialog,
                  );
                }

                return Column(
                  children: filtered.map((artifact) {
                    return Card(
                      margin: const EdgeInsets.only(bottom: 12),
                      child: ListTile(
                        leading: CircleAvatar(
                          backgroundColor: artifact.isDiagram
                              ? const Color(0xFF7C3AED).withValues(alpha: 0.14)
                              : Colors.blueAccent.withValues(alpha: 0.14),
                          child: Icon(
                            artifact.isDiagram
                                ? Icons.schema_outlined
                                : Icons.description_outlined,
                            color: artifact.isDiagram
                                ? const Color(0xFF7C3AED)
                                : Colors.blueAccent,
                          ),
                        ),
                        title: Text(
                          artifact.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        subtitle: Padding(
                          padding: const EdgeInsets.only(top: 4),
                          child: Wrap(
                            spacing: 6,
                            runSpacing: 4,
                            children: [
                              Text(
                                artifact.isDiagram ? 'Mermaid Diagram' : 'Markdown Doc',
                                style: const TextStyle(fontSize: 12),
                              ),
                              if (artifact.provider != null)
                                Text(
                                  '• ${formatProviderModelBadge(artifact.provider, artifact.model)}',
                                  style: const TextStyle(
                                    fontSize: 12,
                                    color: Colors.grey,
                                  ),
                                ),
                              if (artifact.exportedPath != null)
                                Text(
                                  '• GitHub: ${artifact.exportedPath}',
                                  style: const TextStyle(
                                    fontSize: 12,
                                    color: Colors.green,
                                  ),
                                ),
                            ],
                          ),
                        ),
                        trailing: PopupMenuButton<String>(
                          onSelected: (action) async {
                            if (action == 'open') {
                              context.push('/artifacts/${artifact.id}');
                            } else if (action == 'delete') {
                              try {
                                await ref
                                    .read(artifactActionsProvider)
                                    .delete(artifact.id);
                              } catch (err) {
                                if (context.mounted) {
                                  showAppSnackBar(
                                    context,
                                    'Delete failed: ${formatApiError(err)}',
                                    isError: true,
                                  );
                                }
                              }
                            }
                          },
                          itemBuilder: (_) => const [
                            PopupMenuItem(value: 'open', child: Text('View')),
                            PopupMenuItem(value: 'delete', child: Text('Delete')),
                          ],
                        ),
                        onTap: () => context.push('/artifacts/${artifact.id}'),
                      ),
                    );
                  }).toList(),
                );
              },
              loading: () => const Center(
                child: Padding(
                  padding: EdgeInsets.all(24),
                  child: CircularProgressIndicator(),
                ),
              ),
              error: (err, _) => ErrorStateCard(
                title: 'Unable to load artifacts',
                message: formatApiError(err),
                onRetry: () => ref.invalidate(artifactsProvider),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _GenerateArtifactDialog extends ConsumerStatefulWidget {
  const _GenerateArtifactDialog();

  @override
  ConsumerState<_GenerateArtifactDialog> createState() =>
      _GenerateArtifactDialogState();
}

class _GenerateArtifactDialogState extends ConsumerState<_GenerateArtifactDialog> {
  final TextEditingController _titleController = TextEditingController();
  final TextEditingController _promptController = TextEditingController();
  String _kind = 'mermaid_diagram';
  String _provider = '';
  String _model = '';
  String? _repoId;
  bool _submitting = false;

  @override
  void initState() {
    super.initState();
    final pref = ref.read(chatAiPreferenceProvider);
    _provider = pref.provider ?? '';
    _model = pref.model ?? '';
    _repoId = ref.read(selectedRepoProvider)?.id;
  }

  @override
  void dispose() {
    _titleController.dispose();
    _promptController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final prompt = _promptController.text.trim();
    if (prompt.isEmpty) return;

    setState(() => _submitting = true);
    try {
      final created = await ref.read(artifactActionsProvider).generate(
            prompt: prompt,
            kind: _kind,
            title: _titleController.text.trim().isEmpty
                ? null
                : _titleController.text.trim(),
            repoId: _repoId,
            provider: _provider.isEmpty ? null : _provider,
            model: _model.isEmpty ? null : _model,
          );
      if (mounted) Navigator.of(context).pop(created);
    } catch (err) {
      if (mounted) {
        setState(() => _submitting = false);
        showAppSnackBar(
          context,
          'Generation failed: ${formatApiError(err)}',
          isError: true,
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final repos = ref.watch(connectedReposProvider).asData?.value ?? const [];
    final modelOptions =
        chatModelsForProvider(_provider.isEmpty ? null : _provider);
    final validModel =
        modelOptions.any((m) => m.id == _model) ? _model : '';

    return AlertDialog(
      title: const Text('Generate Doc / Diagram'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            DropdownButtonFormField<String>(
              initialValue: _kind,
              decoration: const InputDecoration(
                labelText: 'Type',
                border: OutlineInputBorder(),
              ),
              items: const [
                DropdownMenuItem(
                  value: 'mermaid_diagram',
                  child: Text('Mermaid Architecture Diagram'),
                ),
                DropdownMenuItem(
                  value: 'markdown_doc',
                  child: Text('Markdown Documentation'),
                ),
              ],
              onChanged: _submitting
                  ? null
                  : (v) {
                      if (v != null) setState(() => _kind = v);
                    },
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _titleController,
              decoration: const InputDecoration(
                labelText: 'Title (optional)',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _promptController,
              minLines: 3,
              maxLines: 5,
              decoration: const InputDecoration(
                labelText: 'Describe what to draw or document',
                border: OutlineInputBorder(),
              ),
            ),
            if (repos.isNotEmpty) ...[
              const SizedBox(height: 10),
              DropdownButtonFormField<String?>(
                initialValue: repos.any((r) => r.id == _repoId) ? _repoId : null,
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'Project Context (optional)',
                  border: OutlineInputBorder(),
                ),
                items: [
                  const DropdownMenuItem<String?>(
                    value: null,
                    child: Text('None'),
                  ),
                  ...repos.map(
                    (r) => DropdownMenuItem<String?>(
                      value: r.id,
                      child: Text(r.fullName, overflow: TextOverflow.ellipsis),
                    ),
                  ),
                ],
                onChanged: _submitting
                    ? null
                    : (v) => setState(() => _repoId = v),
              ),
            ],
            const SizedBox(height: 10),
            DropdownButtonFormField<String>(
              initialValue: _provider,
              isExpanded: true,
              decoration: const InputDecoration(
                labelText: 'AI Service',
                border: OutlineInputBorder(),
              ),
              items: const [
                DropdownMenuItem(value: '', child: Text('Auto (Best Connected)')),
                DropdownMenuItem(
                  value: geminiAntigravityProviderId,
                  child: Text('Gemini (Google AI Pro)'),
                ),
                DropdownMenuItem(
                  value: claudeRoutineProviderId,
                  child: Text('Claude (Max / API Key)'),
                ),
                DropdownMenuItem(
                  value: githubCopilotProviderId,
                  child: Text('GitHub Copilot (Models API)'),
                ),
              ],
              onChanged: _submitting
                  ? null
                  : (val) {
                      if (val != null) {
                        setState(() {
                          _provider = val;
                          _model = '';
                        });
                      }
                    },
            ),
            const SizedBox(height: 10),
            DropdownButtonFormField<String>(
              key: ValueKey('gen-model-$_provider-$validModel'),
              initialValue: validModel,
              isExpanded: true,
              decoration: const InputDecoration(
                labelText: 'Model',
                border: OutlineInputBorder(),
              ),
              items: modelOptions
                  .map(
                    (m) => DropdownMenuItem<String>(
                      value: m.id,
                      child: Text(m.label, overflow: TextOverflow.ellipsis),
                    ),
                  )
                  .toList(),
              onChanged: _submitting || _provider.isEmpty
                  ? null
                  : (val) {
                      if (val != null) setState(() => _model = val);
                    },
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _submitting ? null : () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _submitting ? null : _submit,
          child: Text(_submitting ? 'Generating...' : 'Generate'),
        ),
      ],
    );
  }
}
