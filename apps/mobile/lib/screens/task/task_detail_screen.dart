import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../models/task_event_model.dart';
import '../../models/task_model.dart';
import '../../providers/api_provider.dart';
import '../../providers/credentials_provider.dart';
import '../../providers/tasks_provider.dart';
import '../../widgets/activity_feed.dart';
import '../../widgets/diff_viewer.dart';
import '../../widgets/provider_badge.dart';
import '../../widgets/task_status_chip.dart';

class TaskDetailScreen extends ConsumerStatefulWidget {
  final String taskId;

  const TaskDetailScreen({super.key, required this.taskId});

  @override
  ConsumerState<TaskDetailScreen> createState() => _TaskDetailScreenState();
}

class _TaskDetailScreenState extends ConsumerState<TaskDetailScreen> {
  bool _isSyncing = false;
  TaskDetailData? _liveDetail;

  void _applyStreamMessage(Map<String, dynamic> message) {
    final type = message['type'] as String?;
    final rawTask = message['task'] as Map<String, dynamic>?;
    if (rawTask == null) return;

    final incomingTask = TaskModel.fromJson(rawTask);

    if (type == 'snapshot') {
      final rawEvents = message['events'] as List<dynamic>? ?? const [];
      final events = rawEvents
          .map((e) => TaskEventModel.fromJson(e as Map<String, dynamic>))
          .toList();
      if (mounted) {
        setState(() {
          _liveDetail = TaskDetailData(task: incomingTask, events: events);
        });
      }
      return;
    }

    if (type == 'task_update') {
      final base = _liveDetail ?? ref.read(taskDetailProvider(widget.taskId)).asData?.value;
      final existingEvents = base?.events ?? const <TaskEventModel>[];
      final existingIds = existingEvents.map((e) => e.id).toSet();

      final rawNewEvents = message['newEvents'] as List<dynamic>? ?? const [];
      final newEvents = rawNewEvents
          .map((e) => TaskEventModel.fromJson(e as Map<String, dynamic>))
          .where((e) => !existingIds.contains(e.id))
          .toList();

      final prevPrUrl = base?.task.prUrl;
      if (mounted) {
        setState(() {
          _liveDetail = TaskDetailData(
            task: incomingTask,
            events: [...existingEvents, ...newEvents],
          );
        });
      }

      if (incomingTask.prUrl != null && incomingTask.prUrl != prevPrUrl) {
        ref.invalidate(taskDiffProvider(widget.taskId));
      }
      ref.invalidate(tasksProvider);
    }
  }

  Future<void> _syncNow() async {
    setState(() => _isSyncing = true);
    try {
      final synced = await ref.read(apiClientProvider).syncTask(widget.taskId);
      if (mounted) {
        setState(() {
          _liveDetail = TaskDetailData(task: synced.task, events: synced.events);
        });
      }
      ref.invalidate(taskDetailProvider(widget.taskId));
      ref.invalidate(taskDiffProvider(widget.taskId));
      ref.invalidate(tasksProvider);
    } catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Sync failed: $err')),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _isSyncing = false);
      }
    }
  }

  Future<void> _openPrUrl(String prUrl) async {
    final uri = Uri.tryParse(prUrl);
    if (uri != null) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  bool _isTerminal(TaskStatus status) {
    return status == TaskStatus.completed ||
        status == TaskStatus.failed ||
        status == TaskStatus.timedOut ||
        status == TaskStatus.cancelled;
  }

  bool _isRetryable(TaskStatus status) {
    return status == TaskStatus.failed ||
        status == TaskStatus.timedOut ||
        status == TaskStatus.cancelled;
  }

  String? _extractFailureMessage(List<TaskEventModel> events) {
    for (final event in events.reversed) {
      if (event.type == 'error') {
        final msg = event.payload['message']?.toString().trim();
        if (msg != null && msg.isNotEmpty) return msg;
      }
      if (event.type == 'status_change' && event.payload['to'] == 'failed') {
        final direct =
            (event.payload['message'] ?? event.payload['note'])?.toString().trim();
        if (direct != null && direct.isNotEmpty) return direct;
        final log = event.payload['activityLog'];
        if (log is List) {
          for (final entry in log.reversed) {
            if (entry is Map && entry['type'] == 'error') {
              final msg = entry['message']?.toString().trim();
              if (msg != null && msg.isNotEmpty) return msg;
            }
          }
        }
      }
    }
    return null;
  }

  Future<void> _handleRetry(TaskModel task) async {
    final retried = await ref.read(taskActionProvider.notifier).retry(task.id);
    if (retried != null && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Task retried — launching new run...')),
      );
      context.pushReplacement('/task/${retried.id}');
    }
  }

  Future<void> _handleApprove(TaskModel task) async {
    var selectedMethod = 'squash';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text(task.prUrl != null ? 'Approve & Merge PR' : 'Mark Completed'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                task.prUrl != null
                    ? 'Confirm merging this pull request on GitHub and marking the task completed.'
                    : 'Mark this task as approved and completed?',
              ),
              if (task.prUrl != null) ...[
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: selectedMethod,
                  decoration: const InputDecoration(
                    labelText: 'Merge method',
                    border: OutlineInputBorder(),
                  ),
                  items: const [
                    DropdownMenuItem(value: 'squash', child: Text('Squash and merge')),
                    DropdownMenuItem(value: 'merge', child: Text('Create a merge commit')),
                    DropdownMenuItem(value: 'rebase', child: Text('Rebase and merge')),
                  ],
                  onChanged: (value) {
                    if (value != null) {
                      setDialogState(() => selectedMethod = value);
                    }
                  },
                ),
              ],
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(context).pop(false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(context).pop(true),
              child: const Text('Approve'),
            ),
          ],
        ),
      ),
    );

    if (confirmed != true || !mounted) return;

    final ok = await ref
        .read(taskActionProvider.notifier)
        .approve(task.id, mergeMethod: selectedMethod);

    if (ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            task.prUrl != null ? 'PR merged and task approved!' : 'Task marked completed.',
          ),
        ),
      );
    }
  }

  Future<void> _handleFollowup(TaskModel task) async {
    final controller = TextEditingController();
    final prompt = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      builder: (context) => Padding(
        padding: EdgeInsets.fromLTRB(
          16,
          16,
          16,
          MediaQuery.of(context).viewInsets.bottom + 16,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              'Request Changes (Follow-up)',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 6),
            const Text(
              'Posts an @copilot comment on the pull request to request another iteration.',
              style: TextStyle(color: Colors.grey, fontSize: 13),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: controller,
              minLines: 3,
              maxLines: 6,
              autofocus: true,
              decoration: InputDecoration(
                hintText: 'e.g., Add unit tests for the edge case...',
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
              ),
            ),
            const SizedBox(height: 12),
            FilledButton.icon(
              onPressed: () => Navigator.of(context).pop(controller.text.trim()),
              icon: const Icon(Icons.send),
              label: const Text('Send Follow-up'),
            ),
          ],
        ),
      ),
    );
    controller.dispose();

    if (prompt == null || prompt.isEmpty || !mounted) return;

    final ok = await ref.read(taskActionProvider.notifier).sendFollowup(task.id, prompt);
    if (ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Follow-up posted to PR.')),
      );
    }
  }

  Future<void> _handleCancel(TaskModel task) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Cancel Task'),
        content: const Text(
          'Cancel this task? Polling will stop and the task will be marked cancelled.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Keep Running'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Colors.red),
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('Cancel Task'),
          ),
        ],
      ),
    );

    if (confirmed != true || !mounted) return;

    final result = await ref.read(taskActionProvider.notifier).cancel(task.id);
    if (result.ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(result.warning ?? 'Task cancelled.'),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<AsyncValue<Map<String, dynamic>>>(
      taskWebSocketStreamProvider(widget.taskId),
      (_, next) {
        next.whenData(_applyStreamMessage);
      },
    );

    final streamAsync = ref.watch(taskWebSocketStreamProvider(widget.taskId));
    final detailAsync = ref.watch(taskDetailProvider(widget.taskId));
    final resolvedDetailAsync = _liveDetail != null
        ? AsyncValue.data(_liveDetail!)
        : detailAsync;

    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            const Text('Task Detail'),
            if (streamAsync.hasValue) ...[
              const SizedBox(width: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                decoration: BoxDecoration(
                  color: Colors.green.withValues(alpha: 0.15),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: const Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.circle, size: 8, color: Colors.green),
                    SizedBox(width: 4),
                    Text(
                      'Live',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        color: Colors.green,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
        actions: [
          IconButton(
            icon: _isSyncing
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.sync),
            tooltip: 'Sync Status',
            onPressed: _isSyncing ? null : _syncNow,
          ),
        ],
      ),
      body: resolvedDetailAsync.when(
        data: (detail) {
          final task = detail.task;
          final actionState = ref.watch(taskActionProvider);
          final isTerminal = _isTerminal(task.status);
          final isRetryable = _isRetryable(task.status);
          final failureMessage =
              isRetryable ? _extractFailureMessage(detail.events) : null;
          return RefreshIndicator(
            onRefresh: _syncNow,
            child: ListView(
              padding: const EdgeInsets.all(16.0),
              children: [
                Card(
                  elevation: 2,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.all(16.0),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            TaskStatusChip(status: task.status),
                            ProviderBadge(provider: task.provider),
                          ],
                        ),
                        const SizedBox(height: 12),
                        if (task.repoFullName != null) ...[
                          Row(
                            children: [
                              const Icon(Icons.book_outlined, size: 16),
                              const SizedBox(width: 6),
                              Text(
                                task.repoFullName!,
                                style: const TextStyle(fontWeight: FontWeight.w600),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                        ],
                        Text(
                          task.prompt,
                          style: const TextStyle(fontSize: 16),
                        ),
                        const SizedBox(height: 12),
                        Text(
                          'Provider Task ID: ${task.providerTaskId}',
                          style: const TextStyle(fontSize: 12, color: Colors.grey),
                        ),
                      ],
                    ),
                  ),
                ),
                if (!isTerminal) ...[
                  const SizedBox(height: 12),
                  Card(
                    elevation: 1,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.all(14.0),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const Text(
                            'Actions',
                            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                          ),
                          if (actionState.errorMessage != null) ...[
                            const SizedBox(height: 8),
                            Container(
                              padding: const EdgeInsets.all(10),
                              decoration: BoxDecoration(
                                color: Colors.red.withValues(alpha: 0.1),
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(
                                  color: Colors.red.withValues(alpha: 0.3),
                                ),
                              ),
                              child: Text(
                                actionState.errorMessage!,
                                style: const TextStyle(color: Colors.red, fontSize: 13),
                              ),
                            ),
                          ],
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              FilledButton.icon(
                                onPressed: actionState.isRunning
                                    ? null
                                    : () => _handleApprove(task),
                                icon: const Icon(Icons.check_circle_outline, size: 18),
                                label: Text(
                                  task.prUrl != null ? 'Approve & Merge' : 'Approve',
                                ),
                              ),
                              if (task.prUrl != null ||
                                  task.provider == claudeRoutineProviderId ||
                                  task.provider == geminiAntigravityProviderId)
                                FilledButton.tonalIcon(
                                  onPressed: actionState.isRunning
                                      ? null
                                      : () => _handleFollowup(task),
                                  icon: const Icon(Icons.reply_outlined, size: 18),
                                  label: const Text('Follow-up'),
                                ),
                              OutlinedButton.icon(
                                onPressed: actionState.isRunning
                                    ? null
                                    : () => _handleCancel(task),
                                icon: const Icon(
                                  Icons.cancel_outlined,
                                  size: 18,
                                  color: Colors.red,
                                ),
                                label: const Text(
                                  'Cancel Task',
                                  style: TextStyle(color: Colors.red),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
                if (isRetryable) ...[
                  const SizedBox(height: 12),
                  Card(
                    elevation: 1,
                    color: Colors.red.withValues(alpha: 0.06),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                      side: BorderSide(color: Colors.red.withValues(alpha: 0.25)),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.all(14.0),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          if (failureMessage != null) ...[
                            Text(
                              failureMessage,
                              style: const TextStyle(
                                color: Colors.red,
                                fontSize: 13,
                              ),
                            ),
                            const SizedBox(height: 10),
                          ],
                          if (actionState.errorMessage != null) ...[
                            Text(
                              actionState.errorMessage!,
                              style: const TextStyle(
                                color: Colors.red,
                                fontSize: 13,
                              ),
                            ),
                            const SizedBox(height: 10),
                          ],
                          FilledButton.icon(
                            onPressed: actionState.isRunning
                                ? null
                                : () => _handleRetry(task),
                            icon: actionState.isRunning &&
                                    actionState.activeAction == 'retry'
                                ? const SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                    ),
                                  )
                                : const Icon(Icons.replay),
                            label: Text(
                              actionState.isRunning &&
                                      actionState.activeAction == 'retry'
                                  ? 'Retrying Task...'
                                  : 'Retry Task',
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
                if (task.prUrl != null) ...[
                  const SizedBox(height: 12),
                  Card(
                    elevation: 1,
                    color: Colors.green.withValues(alpha: 0.08),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                      side: BorderSide(color: Colors.green.withValues(alpha: 0.3)),
                    ),
                    child: ListTile(
                      leading: const Icon(Icons.merge_type, color: Colors.green),
                      title: const Text(
                        'Pull Request Ready',
                        style: TextStyle(fontWeight: FontWeight.bold),
                      ),
                      subtitle: Text(
                        task.prUrl!,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      trailing: const Icon(Icons.open_in_new),
                      onTap: () => _openPrUrl(task.prUrl!),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text(
                        'Changes (PR Diff)',
                        style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                      ),
                      IconButton(
                        icon: const Icon(Icons.refresh, size: 18),
                        tooltip: 'Reload Diff',
                        onPressed: () => ref.invalidate(taskDiffProvider(widget.taskId)),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  ref.watch(taskDiffProvider(widget.taskId)).when(
                        data: (diff) => DiffViewer(diff: diff),
                        loading: () => const Card(
                          child: Padding(
                            padding: EdgeInsets.all(20.0),
                            child: Center(child: CircularProgressIndicator()),
                          ),
                        ),
                        error: (err, _) => Card(
                          child: Padding(
                            padding: const EdgeInsets.all(14.0),
                            child: Row(
                              children: [
                                const Icon(Icons.warning_amber, color: Colors.orange),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Text(
                                    'Unable to load PR diff: $err',
                                    style: const TextStyle(fontSize: 13),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                ],
                const SizedBox(height: 16),
                const Text(
                  'Activity Timeline',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 8),
                Card(
                  elevation: 1,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                    child: ActivityFeed(events: detail.events),
                  ),
                ),
              ],
            ),
          );
        },
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, _) => Center(
          child: Padding(
            padding: const EdgeInsets.all(24.0),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.error_outline, size: 48, color: Colors.red),
                const SizedBox(height: 12),
                Text('Failed to load task:\n$err', textAlign: TextAlign.center),
                const SizedBox(height: 12),
                ElevatedButton(
                  onPressed: () => ref.invalidate(taskDetailProvider(widget.taskId)),
                  child: const Text('Retry'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
