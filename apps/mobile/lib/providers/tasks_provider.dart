import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/websocket/websocket_service.dart';
import '../core/widget/home_widget_updater.dart';
import '../models/deployment_model.dart';
import '../models/diff_model.dart';
import '../models/task_event_model.dart';
import '../models/task_model.dart';
import 'api_provider.dart';
import 'auth_provider.dart';

class TaskDetailData {
  final TaskModel task;
  final List<TaskEventModel> events;

  const TaskDetailData({
    required this.task,
    required this.events,
  });
}

final tasksProvider = FutureProvider<List<TaskModel>>((ref) async {
  final auth = ref.watch(authStateProvider);
  if (!auth.isAuthenticated) {
    return const [];
  }
  final client = ref.watch(apiClientProvider);
  final tasks = await client.getTasks();
  // Update Android home screen widget with latest task summary.
  HomeWidgetUpdater.update(tasks).ignore();
  return tasks;
});

final taskDetailProvider =
    FutureProvider.family<TaskDetailData, String>((ref, taskId) async {
  final client = ref.watch(apiClientProvider);
  final result = await client.getTaskDetail(taskId);
  return TaskDetailData(task: result.task, events: result.events);
});

final taskDiffProvider =
    FutureProvider.family<TaskDiffModel, String>((ref, taskId) async {
  final client = ref.watch(apiClientProvider);
  return client.getTaskDiff(taskId);
});

final taskDeploymentsProvider =
    FutureProvider.family<DeploymentViewModel, String>((ref, taskId) async {
  final client = ref.watch(apiClientProvider);
  return client.getTaskDeployments(taskId);
});

final repoDeploymentsProvider = FutureProvider.family<DeploymentViewModel,
    ({String fullName, String? ref})>((ref, args) async {
  final parts = args.fullName.split('/');
  if (parts.length != 2) {
    throw Exception('Invalid repository fullName: ${args.fullName}');
  }
  final client = ref.watch(apiClientProvider);
  return client.getRepoDeployments(parts[0], parts[1], ref: args.ref);
});

final taskWebSocketStreamProvider =
    StreamProvider.autoDispose.family<Map<String, dynamic>, String>((ref, taskId) async* {
  final storage = ref.watch(secureStorageProvider);
  final token = await storage.getToken();
  if (token == null || token.isEmpty) {
    return;
  }

  final wsService = WebSocketService();
  ref.onDispose(wsService.disconnect);

  yield* wsService.connectToTaskStream(taskId, token: token);
});

class CreateTaskState {
  final bool isSubmitting;
  final String? errorMessage;

  const CreateTaskState({
    this.isSubmitting = false,
    this.errorMessage,
  });
}

class CreateTaskNotifier extends Notifier<CreateTaskState> {
  @override
  CreateTaskState build() => const CreateTaskState();

  Future<TaskModel?> submitTask({
    required String repoId,
    required String prompt,
    String provider = 'github_copilot',
    String? baseBranch,
    String mode = 'edit',
    String effort = 'medium',
    String? model,
    String? continueTaskId,
  }) async {
    state = const CreateTaskState(isSubmitting: true);
    try {
      final client = ref.read(apiClientProvider);
      final created = await client.createTask(
        repoId: repoId,
        prompt: prompt.trim(),
        provider: provider,
        baseBranch: baseBranch,
        mode: mode,
        effort: effort,
        model: model,
        continueTaskId: continueTaskId,
      );
      ref.invalidate(tasksProvider);
      if (continueTaskId != null && continueTaskId.isNotEmpty) {
        ref.invalidate(taskDetailProvider(continueTaskId));
      }
      state = const CreateTaskState(isSubmitting: false);
      return created;
    } on DioException catch (err) {
      final data = err.response?.data;
      final serverMsg = data is Map<String, dynamic> ? data['message'] as String? : null;
      state = CreateTaskState(
        isSubmitting: false,
        errorMessage: serverMsg ?? err.message ?? 'Failed to create task',
      );
      return null;
    } catch (err) {
      state = CreateTaskState(
        isSubmitting: false,
        errorMessage: err.toString(),
      );
      return null;
    }
  }
}

final createTaskProvider = NotifierProvider<CreateTaskNotifier, CreateTaskState>(
  CreateTaskNotifier.new,
);

class TaskActionState {
  final bool isRunning;
  final String? activeAction;
  final String? errorMessage;

  const TaskActionState({
    this.isRunning = false,
    this.activeAction,
    this.errorMessage,
  });
}

class TaskActionNotifier extends Notifier<TaskActionState> {
  @override
  TaskActionState build() => const TaskActionState();

  String _extractError(Object err) {
    if (err is DioException) {
      final data = err.response?.data;
      final serverMsg = data is Map<String, dynamic> ? data['message'] as String? : null;
      return serverMsg ?? err.message ?? 'Action failed';
    }
    return err.toString();
  }

  void _invalidateTask(String taskId) {
    ref.invalidate(taskDetailProvider(taskId));
    ref.invalidate(taskDiffProvider(taskId));
    ref.invalidate(tasksProvider);
  }

  Future<bool> sendFollowup(String taskId, String prompt) async {
    state = const TaskActionState(isRunning: true, activeAction: 'followup');
    try {
      await ref.read(apiClientProvider).sendTaskFollowup(taskId, prompt.trim());
      _invalidateTask(taskId);
      state = const TaskActionState();
      return true;
    } catch (err) {
      state = TaskActionState(errorMessage: _extractError(err));
      return false;
    }
  }

  Future<bool> approve(
    String taskId, {
    String mergeMethod = 'squash',
    String? expectedHeadSha,
  }) async {
    state = const TaskActionState(isRunning: true, activeAction: 'approve');
    try {
      await ref.read(apiClientProvider).approveTask(
            taskId,
            mergeMethod: mergeMethod,
            expectedHeadSha: expectedHeadSha,
          );
      _invalidateTask(taskId);
      state = const TaskActionState();
      return true;
    } catch (err) {
      state = TaskActionState(errorMessage: _extractError(err));
      return false;
    }
  }

  Future<({bool ok, String? warning})> cancel(String taskId) async {
    state = const TaskActionState(isRunning: true, activeAction: 'cancel');
    try {
      final result = await ref.read(apiClientProvider).cancelTask(taskId);
      _invalidateTask(taskId);
      state = const TaskActionState();
      return (ok: true, warning: result.warning);
    } catch (err) {
      state = TaskActionState(errorMessage: _extractError(err));
      return (ok: false, warning: null);
    }
  }

  Future<TaskModel?> retry(String taskId) async {
    state = const TaskActionState(isRunning: true, activeAction: 'retry');
    try {
      final created = await ref.read(apiClientProvider).retryTask(taskId);
      ref.invalidate(tasksProvider);
      state = const TaskActionState();
      return created;
    } catch (err) {
      state = TaskActionState(errorMessage: _extractError(err));
      return null;
    }
  }
}

final taskActionProvider = NotifierProvider<TaskActionNotifier, TaskActionState>(
  TaskActionNotifier.new,
);
