import 'package:flutter/material.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import '../models/task_model.dart';

class TaskStatusChip extends StatelessWidget {
  final TaskStatus status;

  const TaskStatusChip({super.key, required this.status});

  @override
  Widget build(BuildContext context) {
    final (label, color, icon) = switch (status) {
      TaskStatus.queued => (
          'Queued',
          Colors.blueGrey,
          PhosphorIcons.arrowsClockwise(),
        ),
      TaskStatus.inProgress => (
          'In Progress',
          Colors.blueAccent,
          PhosphorIcons.arrowsClockwise(),
        ),
      TaskStatus.awaitingReview => (
          'Awaiting Review',
          Colors.amber[800] ?? Colors.amber,
          PhosphorIcons.chatCircle(),
        ),
      TaskStatus.completed => (
          'Completed',
          Colors.green,
          PhosphorIcons.checkCircle(),
        ),
      TaskStatus.failed => (
          'Failed',
          Colors.red,
          PhosphorIcons.warningCircle(),
        ),
      TaskStatus.timedOut => (
          'Timed Out',
          Colors.deepOrange,
          PhosphorIcons.warning(),
        ),
      TaskStatus.cancelled => (
          'Cancelled',
          Colors.grey,
          PhosphorIcons.xCircle(),
        ),
    };

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          PhosphorIcon(icon, size: 14, color: color),
          const SizedBox(width: 4),
          Text(
            label,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: color,
            ),
          ),
        ],
      ),
    );
  }
}
