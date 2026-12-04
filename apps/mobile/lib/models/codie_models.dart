import 'task_model.dart';

class AssistantMessageModel {
  final String id;
  final String userId;
  final String role;
  final String intent;
  final String content;
  final Map<String, dynamic> metadata;
  final DateTime createdAt;

  const AssistantMessageModel({
    required this.id,
    required this.userId,
    required this.role,
    required this.intent,
    required this.content,
    required this.metadata,
    required this.createdAt,
  });

  bool get isUser => role == 'user';
  String? get provider => metadata['provider'] as String?;
  String? get model => metadata['model'] as String?;
  String? get linkedTaskId => metadata['taskId'] as String?;
  String? get linkedReminderId => metadata['reminderId'] as String?;
  String? get linkedMemoryId => metadata['memoryId'] as String?;
  String? get linkedArtifactId => metadata['artifactId'] as String?;

  factory AssistantMessageModel.fromJson(Map<String, dynamic> json) {
    return AssistantMessageModel(
      id: json['id'] as String,
      userId: json['userId'] as String,
      role: json['role'] as String,
      intent: (json['intent'] as String?) ?? 'chat',
      content: json['content'] as String,
      metadata: (json['metadata'] as Map<String, dynamic>?) ?? const {},
      createdAt: DateTime.parse(json['createdAt'] as String),
    );
  }
}

class ReminderModel {
  final String id;
  final String userId;
  final String title;
  final String? notes;
  final DateTime dueAt;
  final String? recurrenceRule;
  final String status;
  final String source;
  final DateTime? notifiedAt;
  final DateTime createdAt;
  final DateTime updatedAt;

  const ReminderModel({
    required this.id,
    required this.userId,
    required this.title,
    this.notes,
    required this.dueAt,
    this.recurrenceRule,
    required this.status,
    required this.source,
    this.notifiedAt,
    required this.createdAt,
    required this.updatedAt,
  });

  bool get isCompleted => status == 'completed';

  factory ReminderModel.fromJson(Map<String, dynamic> json) {
    return ReminderModel(
      id: json['id'] as String,
      userId: json['userId'] as String,
      title: json['title'] as String,
      notes: json['notes'] as String?,
      dueAt: DateTime.parse(json['dueAt'] as String),
      recurrenceRule: json['recurrenceRule'] as String?,
      status: (json['status'] as String?) ?? 'pending',
      source: (json['source'] as String?) ?? 'manual',
      notifiedAt: json['notifiedAt'] != null
          ? DateTime.parse(json['notifiedAt'] as String)
          : null,
      createdAt: DateTime.parse(json['createdAt'] as String),
      updatedAt: DateTime.parse(json['updatedAt'] as String),
    );
  }
}

class MemoryModel {
  final String id;
  final String userId;
  final String category;
  final String content;
  final DateTime createdAt;

  const MemoryModel({
    required this.id,
    required this.userId,
    required this.category,
    required this.content,
    required this.createdAt,
  });

  factory MemoryModel.fromJson(Map<String, dynamic> json) {
    return MemoryModel(
      id: json['id'] as String,
      userId: json['userId'] as String,
      category: (json['category'] as String?) ?? 'preference',
      content: json['content'] as String,
      createdAt: DateTime.parse(json['createdAt'] as String),
    );
  }
}

class ArtifactModel {
  final String id;
  final String userId;
  final String kind; // 'markdown_doc' | 'mermaid_diagram'
  final String title;
  final String prompt;
  final String sourceContent;
  final String? renderedSvg;
  final String? provider;
  final String? model;
  final String? linkedRepoId;
  final String? exportedPath;
  final String? exportedCommitUrl;
  final DateTime createdAt;
  final DateTime updatedAt;

  const ArtifactModel({
    required this.id,
    required this.userId,
    required this.kind,
    required this.title,
    required this.prompt,
    required this.sourceContent,
    this.renderedSvg,
    this.provider,
    this.model,
    this.linkedRepoId,
    this.exportedPath,
    this.exportedCommitUrl,
    required this.createdAt,
    required this.updatedAt,
  });

  bool get isDiagram => kind == 'mermaid_diagram';

  factory ArtifactModel.fromJson(Map<String, dynamic> json) {
    return ArtifactModel(
      id: json['id'] as String,
      userId: json['userId'] as String,
      kind: json['kind'] as String,
      title: json['title'] as String,
      prompt: json['prompt'] as String,
      sourceContent: json['sourceContent'] as String,
      renderedSvg: json['renderedSvg'] as String?,
      provider: json['provider'] as String?,
      model: json['model'] as String?,
      linkedRepoId: json['linkedRepoId'] as String?,
      exportedPath: json['exportedPath'] as String?,
      exportedCommitUrl: json['exportedCommitUrl'] as String?,
      createdAt: DateTime.parse(json['createdAt'] as String),
      updatedAt: DateTime.parse(json['updatedAt'] as String),
    );
  }
}

class AssistantChatResponseModel {
  final AssistantMessageModel userMessage;
  final AssistantMessageModel assistantMessage;
  final TaskModel? createdTask;
  final ReminderModel? createdReminder;
  final MemoryModel? createdMemory;
  final ArtifactModel? createdArtifact;

  const AssistantChatResponseModel({
    required this.userMessage,
    required this.assistantMessage,
    this.createdTask,
    this.createdReminder,
    this.createdMemory,
    this.createdArtifact,
  });

  factory AssistantChatResponseModel.fromJson(Map<String, dynamic> json) {
    return AssistantChatResponseModel(
      userMessage: AssistantMessageModel.fromJson(
        json['userMessage'] as Map<String, dynamic>,
      ),
      assistantMessage: AssistantMessageModel.fromJson(
        json['assistantMessage'] as Map<String, dynamic>,
      ),
      createdTask: json['createdTask'] != null
          ? TaskModel.fromJson(json['createdTask'] as Map<String, dynamic>)
          : null,
      createdReminder: json['createdReminder'] != null
          ? ReminderModel.fromJson(json['createdReminder'] as Map<String, dynamic>)
          : null,
      createdMemory: json['createdMemory'] != null
          ? MemoryModel.fromJson(json['createdMemory'] as Map<String, dynamic>)
          : null,
      createdArtifact: json['createdArtifact'] != null
          ? ArtifactModel.fromJson(json['createdArtifact'] as Map<String, dynamic>)
          : null,
    );
  }
}
