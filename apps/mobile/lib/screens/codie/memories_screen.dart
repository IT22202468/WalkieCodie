import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/ui/app_messenger.dart';
import '../../providers/codie_provider.dart';
import '../../widgets/state_views.dart';

class MemoriesScreen extends ConsumerWidget {
  const MemoriesScreen({super.key});

  Future<void> _openAddDialog(BuildContext context, WidgetRef ref) async {
    final added = await showDialog<bool>(
      context: context,
      builder: (_) => const _AddMemoryDialog(),
    );
    if (added == true && context.mounted) {
      showAppSnackBar(context, 'Saved to Codie memory.');
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final memoriesAsync = ref.watch(memoriesProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Codie Memory'),
        actions: [
          IconButton(
            icon: const Icon(Icons.add),
            tooltip: 'Add Memory',
            onPressed: () => _openAddDialog(context, ref),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(memoriesProvider),
        child: memoriesAsync.when(
          data: (items) {
            if (items.isEmpty) {
              return ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  const EmptyStateView(
                    icon: Icons.psychology_outlined,
                    title: 'No memories stored yet',
                    subtitle:
                        'Tell Codie "Remember that..." in chat or tap + to store preferences and project context.',
                  ),
                ],
              );
            }

            return ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: items.length,
              separatorBuilder: (_, _) => const SizedBox(height: 8),
              itemBuilder: (context, index) {
                final memory = items[index];
                return Card(
                  child: ListTile(
                    leading: const Icon(Icons.bookmark_outline, color: Colors.blueAccent),
                    title: Text(memory.content),
                    subtitle: Text('Category: ${memory.category}'),
                    trailing: IconButton(
                      icon: const Icon(Icons.delete_outline),
                      tooltip: 'Forget',
                      onPressed: () async {
                        try {
                          await ref.read(memoryActionsProvider).delete(memory.id);
                        } catch (err) {
                          if (context.mounted) {
                            showAppSnackBar(context, 'Delete failed: $err', isError: true);
                          }
                        }
                      },
                    ),
                  ),
                );
              },
            );
          },
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (err, _) => Padding(
            padding: const EdgeInsets.all(16),
            child: ErrorStateCard(
              title: 'Unable to load memories',
              message: formatApiError(err),
              onRetry: () => ref.invalidate(memoriesProvider),
            ),
          ),
        ),
      ),
    );
  }
}

class _AddMemoryDialog extends ConsumerStatefulWidget {
  const _AddMemoryDialog();

  @override
  ConsumerState<_AddMemoryDialog> createState() => _AddMemoryDialogState();
}

class _AddMemoryDialogState extends ConsumerState<_AddMemoryDialog> {
  final TextEditingController _contentController = TextEditingController();
  String _category = 'preference';
  bool _saving = false;

  @override
  void dispose() {
    _contentController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final content = _contentController.text.trim();
    if (content.isEmpty) return;

    setState(() => _saving = true);
    try {
      await ref.read(memoryActionsProvider).create(
            category: _category,
            content: content,
          );
      if (mounted) Navigator.of(context).pop(true);
    } catch (err) {
      if (mounted) {
        setState(() => _saving = false);
        showAppSnackBar(context, 'Failed saving memory: $err', isError: true);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Add Codie Memory'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          DropdownButtonFormField<String>(
            initialValue: _category,
            decoration: const InputDecoration(
              labelText: 'Category',
              border: OutlineInputBorder(),
            ),
            items: const [
              DropdownMenuItem(value: 'preference', child: Text('Preference')),
              DropdownMenuItem(value: 'plan', child: Text('Future Plan')),
              DropdownMenuItem(value: 'project', child: Text('Project Context')),
              DropdownMenuItem(value: 'contact', child: Text('Contact')),
            ],
            onChanged: (v) {
              if (v != null) setState(() => _category = v);
            },
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _contentController,
            minLines: 2,
            maxLines: 4,
            decoration: const InputDecoration(
              labelText: 'Note or preference',
              border: OutlineInputBorder(),
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(false),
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
