import 'package:flutter/material.dart';
import '../models/task_model.dart';

class TaskStatusChip extends StatelessWidget {
  final TaskStatus status;

  const TaskStatusChip({super.key, required this.status});

  @override
  Widget build(BuildContext context) {
    final (label, color, icon) = switch (status) {
      TaskStatus.queued => ('Queued', Colors.blueGrey, Icons.schedule),
      TaskStatus.inProgress => ('In Progress', Colors.blueAccent, Icons.autorenew),
      TaskStatus.awaitingReview => (
          'Awaiting Review',
          Colors.amber[800] ?? Colors.amber,
          Icons.rate_review_outlined,
        ),
      TaskStatus.completed => ('Completed', Colors.green, Icons.check_circle_outline),
      TaskStatus.failed => ('Failed', Colors.red, Icons.error_outline),
      TaskStatus.timedOut => ('Timed Out', Colors.deepOrange, Icons.timer_off_outlined),
      TaskStatus.cancelled => ('Cancelled', Colors.grey, Icons.cancel_outlined),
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
          Icon(icon, size: 14, color: color),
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
