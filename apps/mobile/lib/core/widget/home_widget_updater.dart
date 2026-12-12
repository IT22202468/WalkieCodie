import 'package:home_widget/home_widget.dart';
import '../../models/task_model.dart';

class HomeWidgetUpdater {
  static const _qualifiedAndroidName = 'WalkieCodieWidget';

  static Future<void> update(List<TaskModel> tasks) async {
    final queued =
        tasks.where((t) => t.status == TaskStatus.queued).length;
    final running =
        tasks.where((t) => t.status == TaskStatus.inProgress).length;
    final done =
        tasks.where((t) => t.status == TaskStatus.completed).length;

    String dominant = 'idle';
    if (running > 0) {
      dominant = 'in_progress';
    } else if (tasks.any((t) => t.status == TaskStatus.awaitingReview)) {
      dominant = 'awaiting_review';
    } else if (tasks.any((t) =>
        t.status == TaskStatus.timedOut ||
        t.status == TaskStatus.cancelled)) {
      dominant = 'stopped';
    } else if (tasks.any((t) => t.status == TaskStatus.failed)) {
      dominant = 'failed';
    } else if (done > 0) {
      dominant = 'completed';
    }

    await HomeWidget.saveWidgetData<int>('queued_count', queued);
    await HomeWidget.saveWidgetData<int>('running_count', running);
    await HomeWidget.saveWidgetData<int>('done_count', done);
    await HomeWidget.saveWidgetData<String>('dominant_state', dominant);
    await HomeWidget.updateWidget(
      androidName: _qualifiedAndroidName,
    );
  }

  /// Updates only the dominant_state from a single task received via WebSocket.
  /// Counts are preserved from the last full REST fetch.
  static Future<void> updateFromSingle(TaskModel task) async {
    final dominant = switch (task.status) {
      TaskStatus.inProgress => 'in_progress',
      TaskStatus.awaitingReview => 'awaiting_review',
      TaskStatus.completed => 'completed',
      TaskStatus.failed => 'failed',
      TaskStatus.timedOut || TaskStatus.cancelled => 'stopped',
      _ => 'idle',
    };
    await HomeWidget.saveWidgetData<String>('dominant_state', dominant);
    await HomeWidget.updateWidget(androidName: _qualifiedAndroidName);
  }
}
