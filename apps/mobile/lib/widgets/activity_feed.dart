import 'package:flutter/material.dart';
import '../models/task_event_model.dart';

class ActivityFeed extends StatelessWidget {
  final List<TaskEventModel> events;

  const ActivityFeed({super.key, required this.events});

  (String title, String? subtitle, IconData icon, Color color) _describe(
    TaskEventModel event,
  ) {
    final p = event.payload;
    switch (event.type) {
      case 'prompt_submitted':
        return (
          'Prompt submitted',
          'Branch: ${p['baseBranch'] ?? 'default'} • Provider: ${p['provider'] ?? 'github_copilot'}',
          Icons.send_outlined,
          Colors.blueAccent,
        );
      case 'status_change':
        return (
          'Status: ${p['from'] ?? '?'} → ${p['to'] ?? '?'}',
          p['prUrl'] != null ? 'PR: ${p['prUrl']}' : null,
          Icons.sync_alt,
          Colors.indigo,
        );
      case 'pr_opened':
        return (
          'Pull Request opened',
          p['prUrl']?.toString(),
          Icons.merge_type,
          Colors.green,
        );
      case 'followup':
        return (
          'Follow-up submitted',
          p['prompt']?.toString(),
          Icons.reply_outlined,
          Colors.teal,
        );
      case 'error':
        return (
          'Error',
          p['message']?.toString() ?? 'Task error occurred',
          Icons.error_outline,
          Colors.red,
        );
      default:
        return (
          event.type,
          p['message']?.toString(),
          Icons.bolt,
          Colors.grey,
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    if (events.isEmpty) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 16.0),
        child: Text(
          'No activity events recorded yet.',
          style: TextStyle(color: Colors.grey),
        ),
      );
    }

    return Column(
      children: events.map((event) {
        final (title, subtitle, icon, color) = _describe(event);
        final timeStr = event.createdAt.toLocal().toString().split('.').first;
        return ListTile(
          contentPadding: EdgeInsets.zero,
          leading: CircleAvatar(
            radius: 16,
            backgroundColor: color.withValues(alpha: 0.14),
            child: Icon(icon, size: 16, color: color),
          ),
          title: Text(title, style: const TextStyle(fontWeight: FontWeight.w600)),
          subtitle: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (subtitle != null && subtitle.isNotEmpty) Text(subtitle),
              Text(
                timeStr,
                style: const TextStyle(fontSize: 11, color: Colors.grey),
              ),
            ],
          ),
        );
      }).toList(),
    );
  }
}
