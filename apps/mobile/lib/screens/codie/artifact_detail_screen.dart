import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/ui/app_messenger.dart';
import '../../models/codie_models.dart';
import '../../models/provider_models.dart';
import '../../providers/codie_provider.dart';
import '../../providers/repos_provider.dart';
import '../../widgets/markdown_doc_view.dart';
import '../../widgets/state_views.dart';

class ArtifactDetailScreen extends ConsumerStatefulWidget {
  final String artifactId;

  const ArtifactDetailScreen({
    super.key,
    required this.artifactId,
  });

  @override
  ConsumerState<ArtifactDetailScreen> createState() => _ArtifactDetailScreenState();
}

class _ArtifactDetailScreenState extends ConsumerState<ArtifactDetailScreen> {
  bool _showSource = false;

  Future<void> _copySource(ArtifactModel artifact) async {
    await Clipboard.setData(ClipboardData(text: artifact.sourceContent));
    if (mounted) {
      showAppSnackBar(
        context,
        artifact.isDiagram ? 'Mermaid syntax copied.' : 'Markdown copied.',
      );
    }
  }

  Future<void> _openCommitDialog(ArtifactModel artifact) async {
    final exported = await showDialog<ArtifactModel>(
      context: context,
      builder: (_) => _CommitArtifactDialog(artifact: artifact),
    );
    if (exported != null && mounted) {
      showAppSnackBar(
        context,
        'Committed to ${exported.exportedPath ?? 'GitHub'}!',
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final artifactAsync = ref.watch(artifactDetailProvider(widget.artifactId));

    return Scaffold(
      appBar: AppBar(
        title: const Text('Artifact Viewer'),
        actions: artifactAsync.maybeWhen(
          data: (artifact) => [
            IconButton(
              icon: Icon(_showSource ? Icons.visibility : Icons.code),
              tooltip: _showSource ? 'Show Preview' : 'View Source',
              onPressed: () => setState(() => _showSource = !_showSource),
            ),
            IconButton(
              icon: const Icon(Icons.copy_outlined),
              tooltip: 'Copy Source',
              onPressed: () => _copySource(artifact),
            ),
            IconButton(
              icon: const Icon(Icons.cloud_upload_outlined),
              tooltip: 'Commit to GitHub',
              onPressed: () => _openCommitDialog(artifact),
            ),
          ],
          orElse: () => const [],
        ),
      ),
      body: artifactAsync.when(
        data: (artifact) => ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(
              artifact.title,
              style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              children: [
                Chip(
                  visualDensity: VisualDensity.compact,
                  label: Text(
                    artifact.isDiagram ? 'Mermaid Diagram' : 'Markdown Doc',
                    style: const TextStyle(fontSize: 12),
                  ),
                ),
                if (artifact.provider != null)
                  Chip(
                    visualDensity: VisualDensity.compact,
                    label: Text(
                      formatProviderModelBadge(artifact.provider, artifact.model),
                      style: const TextStyle(fontSize: 12),
                    ),
                  ),
              ],
            ),
            if (artifact.exportedPath != null) ...[
              const SizedBox(height: 12),
              Card(
                color: Colors.green.withValues(alpha: 0.08),
                child: ListTile(
                  leading: const Icon(Icons.check_circle, color: Colors.green),
                  title: Text('Exported to ${artifact.exportedPath}'),
                  subtitle: artifact.exportedCommitUrl != null
                      ? Text(
                          artifact.exportedCommitUrl!,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        )
                      : null,
                  trailing: artifact.exportedCommitUrl != null
                      ? const Icon(Icons.open_in_new)
                      : null,
                  onTap: artifact.exportedCommitUrl != null
                      ? () => launchUrl(
                            Uri.parse(artifact.exportedCommitUrl!),
                            mode: LaunchMode.externalApplication,
                          )
                      : null,
                ),
              ),
            ],
            const SizedBox(height: 16),
            if (_showSource)
              _CodeSourceCard(
                label: artifact.isDiagram ? 'Mermaid Source' : 'Markdown Source',
                source: artifact.sourceContent,
              )
            else if (artifact.isDiagram)
              _MermaidDiagramCard(artifact: artifact)
            else
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: MarkdownDocView(markdown: artifact.sourceContent),
                ),
              ),
          ],
        ),
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, _) => Padding(
          padding: const EdgeInsets.all(16),
          child: ErrorStateCard(
            title: 'Unable to load artifact',
            message: formatApiError(err),
            onRetry: () => ref.invalidate(artifactDetailProvider(widget.artifactId)),
          ),
        ),
      ),
    );
  }
}

class _MermaidDiagramCard extends StatelessWidget {
  final ArtifactModel artifact;

  const _MermaidDiagramCard({required this.artifact});

  @override
  Widget build(BuildContext context) {
    final svg = artifact.renderedSvg;
    if (svg == null || svg.trim().isEmpty) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Card(
            color: Colors.amber.withValues(alpha: 0.1),
            child: const Padding(
              padding: EdgeInsets.all(12),
              child: Row(
                children: [
                  Icon(Icons.info_outline, color: Colors.amber),
                  SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      'SVG preview is unavailable offline; displaying Mermaid definition below (GitHub commits render Mermaid natively in .md files).',
                      style: TextStyle(fontSize: 12),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 10),
          _CodeSourceCard(label: 'Mermaid Definition', source: artifact.sourceContent),
        ],
      );
    }

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              'Pinch or drag to inspect diagram',
              style: TextStyle(fontSize: 12, color: Colors.grey),
            ),
            const SizedBox(height: 8),
            SizedBox(
              height: 360,
              child: ClipRect(
                child: InteractiveViewer(
                  minScale: 0.4,
                  maxScale: 4.0,
                  boundaryMargin: const EdgeInsets.all(40),
                  child: Center(
                    child: SvgPicture.string(
                      svg,
                      fit: BoxFit.contain,
                      placeholderBuilder: (_) => const CircularProgressIndicator(),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _CodeSourceCard extends StatelessWidget {
  final String label;
  final String source;

  const _CodeSourceCard({
    required this.label,
    required this.source,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              label,
              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 8),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: SelectableText(
                source,
                style: const TextStyle(fontFamily: 'monospace', fontSize: 12),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _CommitArtifactDialog extends ConsumerStatefulWidget {
  final ArtifactModel artifact;

  const _CommitArtifactDialog({required this.artifact});

  @override
  ConsumerState<_CommitArtifactDialog> createState() =>
      _CommitArtifactDialogState();
}

class _CommitArtifactDialogState extends ConsumerState<_CommitArtifactDialog> {
  final TextEditingController _pathController = TextEditingController();
  final TextEditingController _messageController = TextEditingController();
  String? _repoId;
  bool _includeSvg = false;
  bool _submitting = false;

  @override
  void initState() {
    super.initState();
    final repos = ref.read(connectedReposProvider).asData?.value ?? const [];
    final preferredRepo = widget.artifact.linkedRepoId;
    if (preferredRepo != null && repos.any((r) => r.id == preferredRepo)) {
      _repoId = preferredRepo;
    } else if (repos.isNotEmpty) {
      _repoId = repos.first.id;
    }

    final slug = widget.artifact.title
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
        .replaceAll(RegExp(r'^-+|-+$'), '');
    final safeSlug = slug.isEmpty ? 'codie-doc' : slug;
    _pathController.text = 'docs/codie/$safeSlug.md';
    _messageController.text = 'docs(codie): add ${widget.artifact.title}';
  }

  @override
  void dispose() {
    _pathController.dispose();
    _messageController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_repoId == null || _repoId!.isEmpty) return;

    setState(() => _submitting = true);
    try {
      final updated = await ref.read(artifactActionsProvider).commitToRepo(
            widget.artifact.id,
            repoId: _repoId!,
            filePath: _pathController.text.trim(),
            commitMessage: _messageController.text.trim(),
            includeRenderedSvg: _includeSvg,
          );
      if (mounted) Navigator.of(context).pop(updated);
    } catch (err) {
      if (mounted) {
        setState(() => _submitting = false);
        showAppSnackBar(
          context,
          'GitHub export failed: ${formatApiError(err)}',
          isError: true,
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final repos = ref.watch(connectedReposProvider).asData?.value ?? const [];
    return AlertDialog(
      title: const Text('Commit to GitHub Repo'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (repos.isEmpty)
              const Text(
                'No connected repository found. Connect a repo under Coding -> Select Repo first.',
                style: TextStyle(color: Colors.grey),
              )
            else ...[
              DropdownButtonFormField<String>(
                initialValue: _repoId,
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'Repository',
                  border: OutlineInputBorder(),
                ),
                items: repos
                    .map(
                      (r) => DropdownMenuItem<String>(
                        value: r.id,
                        child: Text(r.fullName, overflow: TextOverflow.ellipsis),
                      ),
                    )
                    .toList(),
                onChanged: _submitting ? null : (v) => setState(() => _repoId = v),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _pathController,
                decoration: const InputDecoration(
                  labelText: 'File Path',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _messageController,
                decoration: const InputDecoration(
                  labelText: 'Commit Message',
                  border: OutlineInputBorder(),
                ),
              ),
              if (widget.artifact.isDiagram && widget.artifact.renderedSvg != null)
                CheckboxListTile(
                  contentPadding: EdgeInsets.zero,
                  value: _includeSvg,
                  onChanged: _submitting
                      ? null
                      : (v) {
                          setState(() {
                            _includeSvg = v ?? false;
                            if (_includeSvg && _pathController.text.endsWith('.md')) {
                              _pathController.text = _pathController.text
                                  .replaceFirst(RegExp(r'\.md$'), '.svg');
                            } else if (!_includeSvg &&
                                _pathController.text.endsWith('.svg')) {
                              _pathController.text = _pathController.text
                                  .replaceFirst(RegExp(r'\.svg$'), '.md');
                            }
                          });
                        },
                  title: const Text(
                    'Commit rendered .svg instead of Markdown Mermaid',
                    style: TextStyle(fontSize: 13),
                  ),
                ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _submitting ? null : () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        if (repos.isNotEmpty)
          FilledButton(
            onPressed: _submitting ? null : _submit,
            child: Text(_submitting ? 'Committing...' : 'Commit File'),
          ),
      ],
    );
  }
}
