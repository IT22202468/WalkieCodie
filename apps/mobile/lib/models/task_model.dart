enum TaskStatus {
  queued,
  inProgress,
  awaitingReview,
  completed,
  failed,
  timedOut,
  cancelled;

  static TaskStatus fromString(String status) {
    switch (status) {
      case 'queued':
        return TaskStatus.queued;
      case 'in_progress':
        return TaskStatus.inProgress;
      case 'awaiting_review':
        return TaskStatus.awaitingReview;
      case 'completed':
        return TaskStatus.completed;
      case 'failed':
        return TaskStatus.failed;
      case 'timed_out':
        return TaskStatus.timedOut;
      case 'cancelled':
        return TaskStatus.cancelled;
      default:
        return TaskStatus.queued;
    }
  }

  String toSerializedString() {
    switch (this) {
      case TaskStatus.queued:
        return 'queued';
      case TaskStatus.inProgress:
        return 'in_progress';
      case TaskStatus.awaitingReview:
        return 'awaiting_review';
      case TaskStatus.completed:
        return 'completed';
      case TaskStatus.failed:
        return 'failed';
      case TaskStatus.timedOut:
        return 'timed_out';
      case TaskStatus.cancelled:
        return 'cancelled';
    }
  }
}

class TaskModel {
  final String id;
  final String repoId;
  final String userId;
  final String provider;
  final String providerTaskId;
  final TaskStatus status;
  final String mode;
  final String effort;
  final String? model;
  final String prompt;
  final String? prUrl;
  final String? repoFullName;
  final DateTime createdAt;
  final DateTime updatedAt;

  const TaskModel({
    required this.id,
    required this.repoId,
    required this.userId,
    required this.provider,
    required this.providerTaskId,
    required this.status,
    this.mode = 'edit',
    this.effort = 'medium',
    this.model,
    required this.prompt,
    this.prUrl,
    this.repoFullName,
    required this.createdAt,
    required this.updatedAt,
  });

  factory TaskModel.fromJson(Map<String, dynamic> json) {
    return TaskModel(
      id: json['id'] as String,
      repoId: json['repoId'] as String,
      userId: json['userId'] as String,
      provider: json['provider'] as String,
      providerTaskId: json['providerTaskId'] as String,
      status: TaskStatus.fromString(json['status'] as String),
      mode: (json['mode'] as String?) ?? 'edit',
      effort: (json['effort'] as String?) ?? 'medium',
      model: json['model'] as String?,
      prompt: json['prompt'] as String,
      prUrl: json['prUrl'] as String?,
      repoFullName: json['repoFullName'] as String?,
      createdAt: DateTime.parse(json['createdAt'] as String),
      updatedAt: DateTime.parse(json['updatedAt'] as String),
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'repoId': repoId,
      'userId': userId,
      'provider': provider,
      'providerTaskId': providerTaskId,
      'status': status.toSerializedString(),
      'mode': mode,
      'effort': effort,
      if (model != null) 'model': model,
      'prompt': prompt,
      'prUrl': prUrl,
      if (repoFullName != null) 'repoFullName': repoFullName,
      'createdAt': createdAt.toIso8601String(),
      'updatedAt': updatedAt.toIso8601String(),
    };
  }
}
