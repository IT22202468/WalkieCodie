import 'task_model.dart';

class ExecutedToolStepModel {
  final String tool;
  final String summary;

  const ExecutedToolStepModel({
    required this.tool,
    required this.summary,
  });

  factory ExecutedToolStepModel.fromJson(Map<String, dynamic> json) {
    return ExecutedToolStepModel(
      tool: (json['tool'] as String?) ?? '',
      summary: (json['summary'] as String?) ?? '',
    );
  }
}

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
  String? get linkedFileId => metadata['fileId'] as String?;
  String? get linkedInboxItemId => metadata['inboxItemId'] as String?;

  List<ExecutedToolStepModel> get executedSteps {
    final raw = metadata['executedSteps'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(ExecutedToolStepModel.fromJson)
        .toList();
  }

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

class PersonalFileModel {
  final String id;
  final String userId;
  final String name;
  final String category; // 'cv' | 'document' | 'note'
  final String mimeType;
  final String textContent;
  final int version;
  final String updatedBy;
  final DateTime createdAt;
  final DateTime updatedAt;

  const PersonalFileModel({
    required this.id,
    required this.userId,
    required this.name,
    required this.category,
    required this.mimeType,
    required this.textContent,
    required this.version,
    required this.updatedBy,
    required this.createdAt,
    required this.updatedAt,
  });

  factory PersonalFileModel.fromJson(Map<String, dynamic> json) {
    return PersonalFileModel(
      id: json['id'] as String,
      userId: json['userId'] as String,
      name: json['name'] as String,
      category: (json['category'] as String?) ?? 'document',
      mimeType: (json['mimeType'] as String?) ?? 'text/plain',
      textContent: json['textContent'] as String,
      version: (json['version'] as num?)?.toInt() ?? 1,
      updatedBy: (json['updatedBy'] as String?) ?? 'user',
      createdAt: DateTime.parse(json['createdAt'] as String),
      updatedAt: DateTime.parse(json['updatedAt'] as String),
    );
  }
}

class InboxItemModel {
  final String id;
  final String userId;
  final String channel; // 'email' | 'whatsapp'
  final String externalId;
  final String sender;
  final String? senderEmail;
  final String? subjectOrChat;
  final String? snippet;
  final String summary;
  final String priority; // 'urgent' | 'normal' | 'low'
  final String? draftSubject;
  final String? draftReply;
  final String status; // 'unread' | 'read' | 'drafted' | 'sent' | 'archived'
  final DateTime receivedAt;
  final DateTime? sentAt;
  final DateTime createdAt;
  final DateTime updatedAt;

  const InboxItemModel({
    required this.id,
    required this.userId,
    required this.channel,
    required this.externalId,
    required this.sender,
    this.senderEmail,
    this.subjectOrChat,
    this.snippet,
    required this.summary,
    required this.priority,
    this.draftSubject,
    this.draftReply,
    required this.status,
    required this.receivedAt,
    this.sentAt,
    required this.createdAt,
    required this.updatedAt,
  });

  bool get isUrgent => priority == 'urgent';
  bool get isSent => status == 'sent';
  bool get isNeedsInput => status == 'needs_input';
  bool get hasDraft => draftReply != null && draftReply!.trim().isNotEmpty;

  factory InboxItemModel.fromJson(Map<String, dynamic> json) {
    return InboxItemModel(
      id: json['id'] as String,
      userId: json['userId'] as String,
      channel: (json['channel'] as String?) ?? 'email',
      externalId: json['externalId'] as String,
      sender: json['sender'] as String,
      senderEmail: json['senderEmail'] as String?,
      subjectOrChat: json['subjectOrChat'] as String?,
      snippet: json['snippet'] as String?,
      summary: json['summary'] as String,
      priority: (json['priority'] as String?) ?? 'normal',
      draftSubject: json['draftSubject'] as String?,
      draftReply: json['draftReply'] as String?,
      status: (json['status'] as String?) ?? 'unread',
      receivedAt: DateTime.parse(json['receivedAt'] as String),
      sentAt: json['sentAt'] != null
          ? DateTime.parse(json['sentAt'] as String)
          : null,
      createdAt: DateTime.parse(json['createdAt'] as String),
      updatedAt: DateTime.parse(json['updatedAt'] as String),
    );
  }
}

class CalendarEventModel {
  final String id;
  final String userId;
  final String externalId;
  final String title;
  final String? description;
  final String? location;
  final DateTime startsAt;
  final DateTime? endsAt;
  final bool allDay;

  const CalendarEventModel({
    required this.id,
    required this.userId,
    required this.externalId,
    required this.title,
    this.description,
    this.location,
    required this.startsAt,
    this.endsAt,
    this.allDay = false,
  });

  factory CalendarEventModel.fromJson(Map<String, dynamic> json) {
    return CalendarEventModel(
      id: json['id'] as String,
      userId: json['userId'] as String,
      externalId: json['externalId'] as String,
      title: json['title'] as String,
      description: json['description'] as String?,
      location: json['location'] as String?,
      startsAt: DateTime.parse(json['startsAt'] as String),
      endsAt: json['endsAt'] != null
          ? DateTime.parse(json['endsAt'] as String)
          : null,
      allDay: (json['allDay'] as bool?) ?? false,
    );
  }
}

class ConnectorStatusModel {
  final bool gmailOauthConfigured;
  final bool gmailConnected;
  final String? gmailEmail;
  final bool calendarIcsConnected;

  const ConnectorStatusModel({
    required this.gmailOauthConfigured,
    required this.gmailConnected,
    this.gmailEmail,
    required this.calendarIcsConnected,
  });

  factory ConnectorStatusModel.fromJson(Map<String, dynamic> json) {
    return ConnectorStatusModel(
      gmailOauthConfigured: (json['gmailOauthConfigured'] as bool?) ?? false,
      gmailConnected: (json['gmailConnected'] as bool?) ?? false,
      gmailEmail: json['gmailEmail'] as String?,
      calendarIcsConnected: (json['calendarIcsConnected'] as bool?) ?? false,
    );
  }
}

class InboxDigestModel {
  final ConnectorStatusModel connectors;
  final int unreadCount;
  final int urgentCount;
  final int draftedCount;
  final List<InboxItemModel> items;
  final List<CalendarEventModel> upcomingEvents;

  const InboxDigestModel({
    required this.connectors,
    required this.unreadCount,
    required this.urgentCount,
    required this.draftedCount,
    required this.items,
    required this.upcomingEvents,
  });

  factory InboxDigestModel.fromJson(Map<String, dynamic> json) {
    final itemsRaw = json['items'] as List<dynamic>? ?? const [];
    final eventsRaw = json['upcomingEvents'] as List<dynamic>? ?? const [];
    return InboxDigestModel(
      connectors: ConnectorStatusModel.fromJson(
        (json['connectors'] as Map<String, dynamic>?) ?? const {},
      ),
      unreadCount: (json['unreadCount'] as num?)?.toInt() ?? 0,
      urgentCount: (json['urgentCount'] as num?)?.toInt() ?? 0,
      draftedCount: (json['draftedCount'] as num?)?.toInt() ?? 0,
      items: itemsRaw
          .whereType<Map<String, dynamic>>()
          .map(InboxItemModel.fromJson)
          .toList(),
      upcomingEvents: eventsRaw
          .whereType<Map<String, dynamic>>()
          .map(CalendarEventModel.fromJson)
          .toList(),
    );
  }
}

class AutomationSettingsModel {
  final bool whatsappAutoReplyEnabled;
  final List<String> allowedSenders;
  final double confidenceThreshold;
  final int cooldownMinutes;

  const AutomationSettingsModel({
    this.whatsappAutoReplyEnabled = false,
    this.allowedSenders = const [],
    this.confidenceThreshold = 0.85,
    this.cooldownMinutes = 5,
  });

  factory AutomationSettingsModel.fromJson(Map<String, dynamic> json) {
    final allowedRaw = json['allowedSenders'] as List<dynamic>? ?? const [];
    return AutomationSettingsModel(
      whatsappAutoReplyEnabled:
          (json['whatsappAutoReplyEnabled'] as bool?) ?? false,
      allowedSenders: allowedRaw.whereType<String>().toList(),
      confidenceThreshold:
          (json['confidenceThreshold'] as num?)?.toDouble() ?? 0.85,
      cooldownMinutes: (json['cooldownMinutes'] as num?)?.toInt() ?? 5,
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
  final PersonalFileModel? updatedFile;
  final InboxItemModel? draftedInboxItem;
  final List<ExecutedToolStepModel> executedSteps;

  const AssistantChatResponseModel({
    required this.userMessage,
    required this.assistantMessage,
    this.createdTask,
    this.createdReminder,
    this.createdMemory,
    this.createdArtifact,
    this.updatedFile,
    this.draftedInboxItem,
    this.executedSteps = const [],
  });

  factory AssistantChatResponseModel.fromJson(Map<String, dynamic> json) {
    final stepsRaw = json['executedSteps'];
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
      updatedFile: json['updatedFile'] != null
          ? PersonalFileModel.fromJson(json['updatedFile'] as Map<String, dynamic>)
          : null,
      draftedInboxItem: json['draftedInboxItem'] != null
          ? InboxItemModel.fromJson(json['draftedInboxItem'] as Map<String, dynamic>)
          : null,
      executedSteps: stepsRaw is List
          ? stepsRaw
              .whereType<Map<String, dynamic>>()
              .map(ExecutedToolStepModel.fromJson)
              .toList()
          : const [],
    );
  }
}
