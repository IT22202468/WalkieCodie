import 'package:flutter/material.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import '../models/task_event_model.dart';

class ActivityFeed extends StatelessWidget {
  final List<TaskEventModel> events;

  const ActivityFeed({super.key, required this.events});

  String? _extractStatusSubtitle(Map<String, dynamic> p) {
    final parts = <String>[];
    if (p['prUrl'] != null) {
      parts.add('PR: ${p['prUrl']}');
    }

    final directMessage =
        (p['message'] ?? p['note'])?.toString().trim() ?? '';
    if (directMessage.isNotEmpty) {
      parts.add(directMessage);
    } else if (p['activityLog'] is List) {
      final log = (p['activityLog'] as List).whereType<Map>();
      String? best;
      for (final entry in log) {
        final msg = entry['message']?.toString().trim() ?? '';
        if (msg.isEmpty) continue;
        if (entry['type'] == 'error') {
          best = msg;
        } else {
          best ??= msg;
        }
      }
      if (best != null) {
        parts.add(best);
      }
    }

    return parts.isEmpty ? null : parts.join('\n');
  }

  (String title, String? subtitle, PhosphorIconData icon, Color color)
      _describe(TaskEventModel event) {
    final p = event.payload;
    switch (event.type) {
      case 'prompt_submitted':
        return (
          'Prompt submitted',
          'Branch: ${p['baseBranch'] ?? 'default'} • Provider: ${p['provider'] ?? 'github_copilot'}',
          PhosphorIcons.paperPlaneRight(),
          Colors.blueAccent,
        );
      case 'status_change':
        final toStatus = p['to']?.toString();
        final isFailed = toStatus == 'failed';
        return (
          'Status: ${p['from'] ?? '?'} → ${toStatus ?? '?'}',
          _extractStatusSubtitle(p),
          isFailed
              ? PhosphorIcons.warningCircle()
              : PhosphorIcons.arrowsClockwise(),
          isFailed ? Colors.red : Colors.indigo,
        );
      case 'pr_opened':
        return (
          'Pull Request opened',
          p['prUrl']?.toString(),
          PhosphorIcons.gitMerge(),
          Colors.green,
        );
      case 'followup':
        return (
          'Follow-up submitted',
          p['prompt']?.toString(),
          PhosphorIcons.arrowBendUpLeft(),
          Colors.teal,
        );
      case 'answer':
        return (
          'Repository Answer',
          (p['answer'] ?? p['message'])?.toString(),
          PhosphorIcons.chatCircle(),
          Colors.teal,
        );
      case 'error':
        return (
          'Error',
          p['message']?.toString() ?? 'Task error occurred',
          PhosphorIcons.warningCircle(),
          Colors.red,
        );
      default:
        return (
          event.type,
          p['message']?.toString(),
          PhosphorIcons.arrowsClockwise(),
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
            child: PhosphorIcon(icon, size: 16, color: color),
          ),
          title:
              Text(title, style: const TextStyle(fontWeight: FontWeight.w600)),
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
