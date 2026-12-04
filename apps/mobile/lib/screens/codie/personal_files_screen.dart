import 'dart:convert';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/ui/app_messenger.dart';
import '../../models/codie_models.dart';
import '../../providers/codie_provider.dart';
import '../../widgets/markdown_doc_view.dart';
import '../../widgets/state_views.dart';

/// Shared helper to pick a local document/CV file and upload it to Codie's File Vault.
Future<PersonalFileModel?> pickAndUploadPersonalFile(
  BuildContext context,
  WidgetRef ref,
) async {
  try {
    final files = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: const ['md', 'txt', 'docx', 'pdf'],
    );
    if (files.isEmpty) return null;

    final picked = files.first;
    final bytes = await picked.readAsBytes();
    if (bytes.isEmpty) {
      if (context.mounted) {
        showAppSnackBar(context, 'Selected file was empty.', isError: true);
      }
      return null;
    }

    final saved = await ref.read(personalFileActionsProvider).upload(
          name: picked.name,
          contentBase64: base64Encode(bytes),
        );
    if (context.mounted) {
      showAppSnackBar(context, 'Attached "${saved.name}".');
    }
    return saved;
  } catch (err) {
    if (context.mounted) {
      showAppSnackBar(
        context,
        'Upload failed: ${formatApiError(err)}',
        isError: true,
      );
    }
    return null;
  }
}

/// Dialog for pasting or typing document text directly without file picker.
Future<PersonalFileModel?> showPastePersonalFileDialog(BuildContext context) {
  return showDialog<PersonalFileModel>(
    context: context,
    builder: (_) => const _PasteFileDialog(),
  );
}

class PersonalFilesScreen extends ConsumerWidget {
  const PersonalFilesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final filesAsync = ref.watch(personalFilesProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('My Documents'),
        actions: [
          IconButton(
            icon: const Icon(Icons.upload_file),
            tooltip: 'Upload Document',
            onPressed: () => pickAndUploadPersonalFile(context, ref),
          ),
          IconButton(
            icon: const Icon(Icons.note_add_outlined),
            tooltip: 'Paste Document Text',
            onPressed: () => showPastePersonalFileDialog(context),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(personalFilesProvider),
        child: filesAsync.when(
          data: (files) {
            if (files.isEmpty) {
              return ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  EmptyStateView(
                    icon: Icons.description_outlined,
                    title: 'No documents uploaded yet',
                    subtitle:
                        'Upload a .pdf, .docx, .md, or .txt file, or paste text so Codie can read, check, and update it for you.',
                    actionLabel: 'Paste Document Text',
                    onAction: () => showPastePersonalFileDialog(context),
                  ),
                ],
              );
            }

            return ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: files.length,
              separatorBuilder: (_, _) => const SizedBox(height: 8),
              itemBuilder: (context, idx) {
                final file = files[idx];
                return Card(
                  child: ListTile(
                    leading: CircleAvatar(
                      backgroundColor: Colors.blueAccent.withValues(alpha: 0.14),
                      child: const Icon(
                        Icons.description_outlined,
                        color: Colors.blueAccent,
                      ),
                    ),
                    title: Text(
                      file.name,
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                    subtitle: Text(
                      '${file.category.toUpperCase()} • v${file.version} • updated by ${file.updatedBy}',
                    ),
                    trailing: IconButton(
                      icon: const Icon(Icons.delete_outline),
                      tooltip: 'Delete',
                      onPressed: () async {
                        try {
                          await ref.read(personalFileActionsProvider).delete(file.id);
                        } catch (err) {
                          if (context.mounted) {
                            showAppSnackBar(
                              context,
                              'Delete failed: ${formatApiError(err)}',
                              isError: true,
                            );
                          }
                        }
                      },
                    ),
                    onTap: () => context.push('/files/${file.id}'),
                  ),
                );
              },
            );
          },
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (err, _) => Padding(
            padding: const EdgeInsets.all(16),
            child: ErrorStateCard(
              title: 'Unable to load files',
              message: formatApiError(err),
              onRetry: () => ref.invalidate(personalFilesProvider),
            ),
          ),
        ),
      ),
    );
  }
}

class PersonalFileDetailScreen extends ConsumerStatefulWidget {
  final String fileId;

  const PersonalFileDetailScreen({super.key, required this.fileId});

  @override
  ConsumerState<PersonalFileDetailScreen> createState() =>
      _PersonalFileDetailScreenState();
}

class _PersonalFileDetailScreenState
    extends ConsumerState<PersonalFileDetailScreen> {
  bool _showRaw = false;

  Future<void> _copy(PersonalFileModel file) async {
    await Clipboard.setData(ClipboardData(text: file.textContent));
    if (mounted) {
      showAppSnackBar(context, 'Copied "${file.name}" content.');
    }
  }

  Future<void> _openEditDialog(PersonalFileModel file) async {
    await showDialog<void>(
      context: context,
      builder: (_) => _EditFileContentDialog(file: file),
    );
  }

  @override
  Widget build(BuildContext context) {
    final fileAsync = ref.watch(personalFileDetailProvider(widget.fileId));

    return Scaffold(
      appBar: AppBar(
        title: const Text('Personal File'),
        actions: fileAsync.maybeWhen(
          data: (file) => [
            IconButton(
              icon: Icon(_showRaw ? Icons.visibility : Icons.code),
              tooltip: _showRaw ? 'Formatted View' : 'Raw Text',
              onPressed: () => setState(() => _showRaw = !_showRaw),
            ),
            IconButton(
              icon: const Icon(Icons.edit_outlined),
              tooltip: 'Edit Content',
              onPressed: () => _openEditDialog(file),
            ),
            IconButton(
              icon: const Icon(Icons.copy_outlined),
              tooltip: 'Copy',
              onPressed: () => _copy(file),
            ),
          ],
          orElse: () => const [],
        ),
      ),
      body: fileAsync.when(
        data: (file) => ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(
              file.name,
              style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              children: [
                Chip(
                  visualDensity: VisualDensity.compact,
                  label: Text(file.category.toUpperCase()),
                ),
                Chip(
                  visualDensity: VisualDensity.compact,
                  label: Text('v${file.version}'),
                ),
                Chip(
                  visualDensity: VisualDensity.compact,
                  label: Text('Updated by ${file.updatedBy}'),
                ),
              ],
            ),
            const SizedBox(height: 14),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: _showRaw
                    ? SelectableText(
                        file.textContent,
                        style: const TextStyle(fontFamily: 'monospace', fontSize: 12),
                      )
                    : MarkdownDocView(markdown: file.textContent),
              ),
            ),
          ],
        ),
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, _) => Padding(
          padding: const EdgeInsets.all(16),
          child: ErrorStateCard(
            title: 'Unable to load file',
            message: formatApiError(err),
            onRetry: () => ref.invalidate(personalFileDetailProvider(widget.fileId)),
          ),
        ),
      ),
    );
  }
}

class _PasteFileDialog extends ConsumerStatefulWidget {
  const _PasteFileDialog();

  @override
  ConsumerState<_PasteFileDialog> createState() => _PasteFileDialogState();
}

class _PasteFileDialogState extends ConsumerState<_PasteFileDialog> {
  final TextEditingController _nameController =
      TextEditingController(text: 'Document.md');
  final TextEditingController _contentController = TextEditingController();
  String _category = 'document';
  bool _saving = false;

  @override
  void dispose() {
    _nameController.dispose();
    _contentController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final name = _nameController.text.trim();
    final content = _contentController.text.trim();
    if (name.isEmpty || content.isEmpty) return;

    setState(() => _saving = true);
    try {
      final saved = await ref.read(personalFileActionsProvider).upload(
            name: name,
            category: _category,
            mimeType: name.endsWith('.md') ? 'text/markdown' : 'text/plain',
            textContent: content,
          );
      if (mounted) Navigator.of(context).pop(saved);
    } catch (err) {
      if (mounted) {
        setState(() => _saving = false);
        showAppSnackBar(
          context,
          'Save failed: ${formatApiError(err)}',
          isError: true,
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Save Document'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: _nameController,
              decoration: const InputDecoration(
                labelText: 'Filename',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 10),
            DropdownButtonFormField<String>(
              initialValue: _category,
              decoration: const InputDecoration(
                labelText: 'Type',
                border: OutlineInputBorder(),
              ),
              items: const [
                DropdownMenuItem(value: 'document', child: Text('Document')),
                DropdownMenuItem(value: 'note', child: Text('Note')),
              ],
              onChanged: _saving
                  ? null
                  : (v) {
                      if (v != null) setState(() => _category = v);
                    },
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _contentController,
              minLines: 6,
              maxLines: 10,
              decoration: const InputDecoration(
                labelText: 'Paste document text',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _saving ? null : _submit,
          child: Text(_saving ? 'Saving...' : 'Save'),
        ),
      ],
    );
  }
}

class _EditFileContentDialog extends ConsumerStatefulWidget {
  final PersonalFileModel file;

  const _EditFileContentDialog({required this.file});

  @override
  ConsumerState<_EditFileContentDialog> createState() =>
      _EditFileContentDialogState();
}

class _EditFileContentDialogState
    extends ConsumerState<_EditFileContentDialog> {
  late final TextEditingController _contentController;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _contentController = TextEditingController(text: widget.file.textContent);
  }

  @override
  void dispose() {
    _contentController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final updatedText = _contentController.text.trim();
    if (updatedText.isEmpty) return;

    setState(() => _saving = true);
    try {
      await ref.read(personalFileActionsProvider).update(
            widget.file.id,
            textContent: updatedText,
          );
      if (mounted) Navigator.of(context).pop();
    } catch (err) {
      if (mounted) {
        setState(() => _saving = false);
        showAppSnackBar(
          context,
          'Update failed: ${formatApiError(err)}',
          isError: true,
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text('Edit ${widget.file.name}'),
      content: TextField(
        controller: _contentController,
        minLines: 8,
        maxLines: 14,
        decoration: const InputDecoration(border: OutlineInputBorder()),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _saving ? null : _submit,
          child: Text(_saving ? 'Saving...' : 'Save v${widget.file.version + 1}'),
        ),
      ],
    );
  }
}
