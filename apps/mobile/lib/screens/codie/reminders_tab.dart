import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/ui/app_messenger.dart';
import '../../models/codie_models.dart';
import '../../providers/api_provider.dart';
import '../../providers/codie_provider.dart';
import '../../widgets/state_views.dart';
import 'inbox_screen.dart';

class RemindersTab extends ConsumerStatefulWidget {
  const RemindersTab({super.key});

  @override
  ConsumerState<RemindersTab> createState() => _RemindersTabState();
}

class _RemindersTabState extends ConsumerState<RemindersTab> {
  String _filter = 'active'; // 'active' | 'completed' | 'all'

  Future<void> _openCreateDialog() async {
    final created = await showDialog<bool>(
      context: context,
      builder: (_) => const _CreateReminderDialog(),
    );
    if (created == true && mounted) {
      showAppSnackBar(context, 'Plan reminder scheduled.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final remindersAsync = ref.watch(remindersProvider);
    final calendarAsync = ref.watch(calendarEventsProvider);
    final connectorAsync = ref.watch(connectorStatusProvider);
    final isCalendarConnected =
        connectorAsync.asData?.value.calendarIcsConnected ?? false;
    final colorScheme = Theme.of(context).colorScheme;

    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(remindersProvider);
        ref.invalidate(calendarEventsProvider);
        ref.invalidate(connectorStatusProvider);
      },
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            children: [
              const Expanded(
                child: Text(
                  'Plans & Reminders',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                ),
              ),
              FilledButton.icon(
                onPressed: _openCreateDialog,
                icon: const Icon(Icons.add_alarm, size: 18),
                label: const Text('New Plan'),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Card(
            margin: EdgeInsets.zero,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(
                        Icons.calendar_month_outlined,
                        size: 20,
                        color: Colors.teal,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'Google Calendar (.ics)',
                              style: TextStyle(fontWeight: FontWeight.w600),
                            ),
                            Text(
                              isCalendarConnected
                                  ? 'Private iCal feed connected'
                                  : 'Paste Secret address in iCal format',
                              style: TextStyle(
                                fontSize: 12,
                                color: colorScheme.onSurfaceVariant,
                              ),
                            ),
                          ],
                        ),
                      ),
                      if (isCalendarConnected) ...[
                        IconButton(
                          tooltip: 'Sync Calendar',
                          onPressed: () async {
                            try {
                              await ref.read(apiClientProvider).syncCalendar();
                              ref.invalidate(calendarEventsProvider);
                              if (context.mounted) {
                                showAppSnackBar(
                                  context,
                                  'Google Calendar synced.',
                                );
                              }
                            } catch (err) {
                              if (context.mounted) {
                                showAppSnackBar(
                                  context,
                                  formatApiError(err),
                                  isError: true,
                                );
                              }
                            }
                          },
                          icon: const Icon(Icons.sync, size: 18),
                        ),
                        TextButton(
                          onPressed: () async {
                            await ref
                                .read(inboxActionsProvider)
                                .disconnectCalendar();
                            if (context.mounted) {
                              showAppSnackBar(
                                context,
                                'Disconnected Google Calendar.',
                              );
                            }
                          },
                          child: const Text('Disconnect'),
                        ),
                      ] else
                        OutlinedButton(
                          onPressed: () async {
                            final ok = await showConnectCalendarIcsDialog(
                              context,
                              ref,
                            );
                            if (ok == true && context.mounted) {
                              showAppSnackBar(
                                context,
                                'Google Calendar synced.',
                              );
                            }
                          },
                          child: const Text('Connect'),
                        ),
                    ],
                  ),
                  calendarAsync.maybeWhen(
                    data: (events) {
                      if (events.isEmpty) return const SizedBox.shrink();
                      return Padding(
                        padding: const EdgeInsets.only(top: 10),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Divider(height: 16),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                const Text(
                                  'Upcoming Google Calendar',
                                  style: TextStyle(
                                    fontWeight: FontWeight.w600,
                                    fontSize: 13,
                                  ),
                                ),
                                Text(
                                  '${events.length} event(s)',
                                  style: const TextStyle(
                                    fontSize: 12,
                                    color: Colors.teal,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 6),
                            ...events.take(5).map((ev) {
                              final dt = ev.startsAt.toLocal();
                              final hh = dt.hour.toString().padLeft(2, '0');
                              final mm = dt.minute.toString().padLeft(2, '0');
                              return Padding(
                                padding: const EdgeInsets.symmetric(vertical: 3),
                                child: Row(
                                  children: [
                                    const Icon(
                                      Icons.event,
                                      size: 16,
                                      color: Colors.teal,
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        ev.title,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(fontSize: 13),
                                      ),
                                    ),
                                    Text(
                                      ev.allDay
                                          ? '${dt.month}/${dt.day} All day'
                                          : '${dt.month}/${dt.day} $hh:$mm',
                                      style: const TextStyle(
                                        fontSize: 11,
                                        color: Colors.grey,
                                      ),
                                    ),
                                  ],
                                ),
                              );
                            }),
                          ],
                        ),
                      );
                    },
                    orElse: () => const SizedBox.shrink(),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          SegmentedButton<String>(
            segments: const [
              ButtonSegment(value: 'active', label: Text('Upcoming')),
              ButtonSegment(value: 'completed', label: Text('Completed')),
              ButtonSegment(value: 'all', label: Text('All')),
            ],
            selected: {_filter},
            onSelectionChanged: (val) => setState(() => _filter = val.first),
          ),
          const SizedBox(height: 16),
          remindersAsync.when(
            data: (items) {
              final filtered = items.where((r) {
                if (_filter == 'active') return r.status != 'completed';
                if (_filter == 'completed') return r.status == 'completed';
                return true;
              }).toList();

              if (filtered.isEmpty) {
                return const EmptyStateView(
                  icon: Icons.event_available_outlined,
                  title: 'No plans in this view',
                  subtitle:
                      'Tap "New Plan" or tell Codie "Remind me tomorrow at 9am to..."',
                );
              }

              return Column(
                children: filtered
                    .map((reminder) => _ReminderCard(reminder: reminder))
                    .toList(),
              );
            },
            loading: () => const Center(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: CircularProgressIndicator(),
              ),
            ),
            error: (err, _) => ErrorStateCard(
              title: 'Unable to load reminders',
              message: formatApiError(err),
              onRetry: () => ref.invalidate(remindersProvider),
            ),
          ),
        ],
      ),
    );
  }
}

class _ReminderCard extends ConsumerWidget {
  final ReminderModel reminder;

  const _ReminderCard({required this.reminder});

  String _formatDateTime(DateTime dt) {
    final local = dt.toLocal();
    final hh = local.hour.toString().padLeft(2, '0');
    final mm = local.minute.toString().padLeft(2, '0');
    return '${local.year}-${local.month.toString().padLeft(2, '0')}-${local.day.toString().padLeft(2, '0')} $hh:$mm';
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final actions = ref.read(reminderActionsProvider);
    final isCompleted = reminder.isCompleted;
    final isDue = !isCompleted && reminder.dueAt.isBefore(DateTime.now());

    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  isCompleted
                      ? Icons.check_circle
                      : isDue
                          ? Icons.notifications_active
                          : Icons.schedule,
                  color: isCompleted
                      ? Colors.green
                      : isDue
                          ? Colors.orange
                          : Colors.blueAccent,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    reminder.title,
                    style: TextStyle(
                      fontWeight: FontWeight.w600,
                      fontSize: 15,
                      decoration: isCompleted ? TextDecoration.lineThrough : null,
                    ),
                  ),
                ),
                PopupMenuButton<String>(
                  onSelected: (value) async {
                    try {
                      if (value == 'complete') {
                        await actions.markCompleted(reminder.id);
                      } else if (value == 'snooze_15') {
                        await actions.snooze(reminder.id, 15);
                      } else if (value == 'snooze_60') {
                        await actions.snooze(reminder.id, 60);
                      } else if (value == 'delete') {
                        await actions.delete(reminder.id);
                      }
                    } catch (err) {
                      if (context.mounted) {
                        showAppSnackBar(context, 'Action failed: $err', isError: true);
                      }
                    }
                  },
                  itemBuilder: (_) => [
                    if (!isCompleted) ...[
                      const PopupMenuItem(value: 'complete', child: Text('Mark Completed')),
                      const PopupMenuItem(value: 'snooze_15', child: Text('Snooze 15 min')),
                      const PopupMenuItem(value: 'snooze_60', child: Text('Snooze 1 hour')),
                    ],
                    const PopupMenuItem(value: 'delete', child: Text('Delete')),
                  ],
                ),
              ],
            ),
            if (reminder.notes != null && reminder.notes!.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(reminder.notes!, style: const TextStyle(color: Colors.grey)),
            ],
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 4,
              children: [
                Chip(
                  visualDensity: VisualDensity.compact,
                  label: Text(
                    _formatDateTime(reminder.dueAt),
                    style: const TextStyle(fontSize: 11),
                  ),
                ),
                if (reminder.recurrenceRule != null)
                  Chip(
                    visualDensity: VisualDensity.compact,
                    label: Text(
                      reminder.recurrenceRule!,
                      style: const TextStyle(fontSize: 11),
                    ),
                  ),
                Chip(
                  visualDensity: VisualDensity.compact,
                  label: Text(
                    reminder.status.toUpperCase(),
                    style: const TextStyle(fontSize: 10),
                  ),
                ),
              ],
            ),
            if (!isCompleted) ...[
              const SizedBox(height: 8),
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  TextButton(
                    onPressed: () => actions.snooze(reminder.id, 60),
                    child: const Text('Snooze 1h'),
                  ),
                  const SizedBox(width: 8),
                  FilledButton.tonalIcon(
                    onPressed: () => actions.markCompleted(reminder.id),
                    icon: const Icon(Icons.check, size: 16),
                    label: const Text('Done'),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _CreateReminderDialog extends ConsumerStatefulWidget {
  const _CreateReminderDialog();

  @override
  ConsumerState<_CreateReminderDialog> createState() => _CreateReminderDialogState();
}

class _CreateReminderDialogState extends ConsumerState<_CreateReminderDialog> {
  final TextEditingController _titleController = TextEditingController();
  final TextEditingController _notesController = TextEditingController();
  int _delayHours = 1;
  String? _recurrence;
  bool _saving = false;

  @override
  void dispose() {
    _titleController.dispose();
    _notesController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final title = _titleController.text.trim();
    if (title.isEmpty) return;

    setState(() => _saving = true);
    try {
      await ref.read(reminderActionsProvider).create(
            title: title,
            notes: _notesController.text.trim(),
            dueAt: DateTime.now().add(Duration(hours: _delayHours)),
            recurrenceRule: _recurrence,
          );
      if (mounted) Navigator.of(context).pop(true);
    } catch (err) {
      if (mounted) {
        setState(() => _saving = false);
        showAppSnackBar(context, 'Failed creating reminder: $err', isError: true);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('New Plan / Reminder'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: _titleController,
              decoration: const InputDecoration(
                labelText: 'What should Codie remind you?',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _notesController,
              minLines: 2,
              maxLines: 3,
              decoration: const InputDecoration(
                labelText: 'Notes (optional)',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<int>(
              initialValue: _delayHours,
              decoration: const InputDecoration(
                labelText: 'When',
                border: OutlineInputBorder(),
              ),
              items: const [
                DropdownMenuItem(value: 1, child: Text('In 1 hour')),
                DropdownMenuItem(value: 3, child: Text('In 3 hours')),
                DropdownMenuItem(value: 24, child: Text('Tomorrow (same time)')),
                DropdownMenuItem(value: 72, child: Text('In 3 days')),
              ],
              onChanged: (v) {
                if (v != null) setState(() => _delayHours = v);
              },
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String?>(
              initialValue: _recurrence,
              decoration: const InputDecoration(
                labelText: 'Repeat',
                border: OutlineInputBorder(),
              ),
              items: const [
                DropdownMenuItem(value: null, child: Text('One-time')),
                DropdownMenuItem(value: 'daily', child: Text('Daily')),
                DropdownMenuItem(value: 'weekly', child: Text('Weekly')),
              ],
              onChanged: (v) => setState(() => _recurrence = v),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _saving ? null : _submit,
          child: Text(_saving ? 'Saving...' : 'Schedule'),
        ),
      ],
    );
  }
}
