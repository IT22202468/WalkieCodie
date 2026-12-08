import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/notifications/whatsapp_listener_bridge.dart';
import '../models/codie_models.dart';
import 'api_provider.dart';
import 'auth_provider.dart';
import 'tasks_provider.dart';

final assistantMessagesProvider = FutureProvider<List<AssistantMessageModel>>((ref) async {
  final authState = ref.watch(authStateProvider);
  if (!authState.isAuthenticated) {
    return const [];
  }
  final client = ref.watch(apiClientProvider);
  return client.getAssistantMessages();
});

final remindersProvider = FutureProvider<List<ReminderModel>>((ref) async {
  final authState = ref.watch(authStateProvider);
  if (!authState.isAuthenticated) {
    return const [];
  }
  final client = ref.watch(apiClientProvider);
  return client.getReminders();
});

final memoriesProvider = FutureProvider<List<MemoryModel>>((ref) async {
  final authState = ref.watch(authStateProvider);
  if (!authState.isAuthenticated) {
    return const [];
  }
  final client = ref.watch(apiClientProvider);
  return client.getMemories();
});

final artifactsProvider = FutureProvider<List<ArtifactModel>>((ref) async {
  final authState = ref.watch(authStateProvider);
  if (!authState.isAuthenticated) {
    return const [];
  }
  final client = ref.watch(apiClientProvider);
  return client.getArtifacts();
});

final artifactDetailProvider =
    FutureProvider.family<ArtifactModel, String>((ref, id) async {
  final client = ref.watch(apiClientProvider);
  return client.getArtifact(id);
});

final personalFilesProvider = FutureProvider<List<PersonalFileModel>>((ref) async {
  final authState = ref.watch(authStateProvider);
  if (!authState.isAuthenticated) {
    return const [];
  }
  final client = ref.watch(apiClientProvider);
  return client.getPersonalFiles();
});

final personalFileDetailProvider =
    FutureProvider.family<PersonalFileModel, String>((ref, id) async {
  final client = ref.watch(apiClientProvider);
  return client.getPersonalFile(id);
});

class ChatAiPreference {
  final String? provider; // null = Auto
  final String? model; // null/empty = Auto / saved default

  const ChatAiPreference({
    this.provider,
    this.model,
  });
}

class ChatAiPreferenceNotifier extends Notifier<ChatAiPreference> {
  @override
  ChatAiPreference build() => const ChatAiPreference();

  void setSelection({String? provider, String? model}) {
    state = ChatAiPreference(
      provider: provider != null && provider.isEmpty ? null : provider,
      model: model != null && model.isEmpty ? null : model,
    );
  }
}

final chatAiPreferenceProvider =
    NotifierProvider<ChatAiPreferenceNotifier, ChatAiPreference>(
  ChatAiPreferenceNotifier.new,
);

class AttachedChatFileNotifier extends Notifier<PersonalFileModel?> {
  @override
  PersonalFileModel? build() => null;

  void attach(PersonalFileModel file) => state = file;
  void clear() => state = null;
}

final attachedChatFileProvider =
    NotifierProvider<AttachedChatFileNotifier, PersonalFileModel?>(
  AttachedChatFileNotifier.new,
);

class CodieChatSendingNotifier extends Notifier<bool> {
  @override
  bool build() => false;

  Future<AssistantChatResponseModel> sendMessage({
    required String message,
    String? repoId,
    String? provider,
    String? model,
    String? attachedFileId,
  }) async {
    state = true;
    try {
      final client = ref.read(apiClientProvider);
      final pref = ref.read(chatAiPreferenceProvider);
      final attached = ref.read(attachedChatFileProvider);
      final resolvedAttachedId = attachedFileId ?? attached?.id;
      final result = await client.sendAssistantChat(
        message: message,
        repoId: repoId,
        provider: provider ?? pref.provider,
        model: model ?? pref.model,
        attachedFileId: resolvedAttachedId,
      );
      if (attached != null && attachedFileId == null) {
        ref.read(attachedChatFileProvider.notifier).clear();
      }
      ref.invalidate(assistantMessagesProvider);
      if (result.createdTask != null) {
        ref.invalidate(tasksProvider);
      }
      if (result.createdReminder != null) {
        ref.invalidate(remindersProvider);
      }
      if (result.createdMemory != null) {
        ref.invalidate(memoriesProvider);
      }
      if (result.createdArtifact != null) {
        ref.invalidate(artifactsProvider);
      }
      if (result.updatedFile != null) {
        ref.invalidate(personalFilesProvider);
        ref.invalidate(personalFileDetailProvider(result.updatedFile!.id));
      }
      if (result.draftedInboxItem != null) {
        ref.invalidate(inboxDigestProvider);
      }
      return result;
    } finally {
      state = false;
    }
  }

  Future<void> clearChat() async {
    final client = ref.read(apiClientProvider);
    await client.clearAssistantMessages();
    ref.invalidate(assistantMessagesProvider);
  }
}

final codieChatSendingProvider =
    NotifierProvider<CodieChatSendingNotifier, bool>(CodieChatSendingNotifier.new);

class ReminderActions {
  final Ref _ref;
  ReminderActions(this._ref);

  Future<ReminderModel> create({
    required String title,
    String? notes,
    required DateTime dueAt,
    String? recurrenceRule,
  }) async {
    final client = _ref.read(apiClientProvider);
    final created = await client.createReminder(
      title: title,
      notes: notes,
      dueAt: dueAt,
      recurrenceRule: recurrenceRule,
    );
    _ref.invalidate(remindersProvider);
    return created;
  }

  Future<ReminderModel> markCompleted(String id) async {
    final client = _ref.read(apiClientProvider);
    final updated = await client.updateReminder(id, status: 'completed');
    _ref.invalidate(remindersProvider);
    return updated;
  }

  Future<ReminderModel> snooze(String id, int minutes) async {
    final client = _ref.read(apiClientProvider);
    final updated = await client.updateReminder(id, snoozeMinutes: minutes);
    _ref.invalidate(remindersProvider);
    return updated;
  }

  Future<void> delete(String id) async {
    final client = _ref.read(apiClientProvider);
    await client.deleteReminder(id);
    _ref.invalidate(remindersProvider);
  }
}

final reminderActionsProvider = Provider<ReminderActions>((ref) => ReminderActions(ref));

class MemoryActions {
  final Ref _ref;
  MemoryActions(this._ref);

  Future<MemoryModel> create({
    required String category,
    required String content,
  }) async {
    final client = _ref.read(apiClientProvider);
    final created = await client.createMemory(category: category, content: content);
    _ref.invalidate(memoriesProvider);
    return created;
  }

  Future<void> delete(String id) async {
    final client = _ref.read(apiClientProvider);
    await client.deleteMemory(id);
    _ref.invalidate(memoriesProvider);
  }
}

final memoryActionsProvider = Provider<MemoryActions>((ref) => MemoryActions(ref));

class ArtifactActions {
  final Ref _ref;
  ArtifactActions(this._ref);

  Future<ArtifactModel> generate({
    required String prompt,
    String kind = 'auto',
    String? title,
    String? repoId,
    String? provider,
    String? model,
  }) async {
    final client = _ref.read(apiClientProvider);
    final created = await client.generateArtifact(
      prompt: prompt,
      kind: kind,
      title: title,
      repoId: repoId,
      provider: provider,
      model: model,
    );
    _ref.invalidate(artifactsProvider);
    return created;
  }

  Future<ArtifactModel> commitToRepo(
    String id, {
    required String repoId,
    String? filePath,
    String? branch,
    String? commitMessage,
    bool includeRenderedSvg = false,
  }) async {
    final client = _ref.read(apiClientProvider);
    final updated = await client.commitArtifactToRepo(
      id,
      repoId: repoId,
      filePath: filePath,
      branch: branch,
      commitMessage: commitMessage,
      includeRenderedSvg: includeRenderedSvg,
    );
    _ref.invalidate(artifactsProvider);
    _ref.invalidate(artifactDetailProvider(id));
    return updated;
  }

  Future<void> delete(String id) async {
    final client = _ref.read(apiClientProvider);
    await client.deleteArtifact(id);
    _ref.invalidate(artifactsProvider);
  }
}

final artifactActionsProvider = Provider<ArtifactActions>((ref) => ArtifactActions(ref));

class PersonalFileActions {
  final Ref _ref;
  PersonalFileActions(this._ref);

  Future<PersonalFileModel> upload({
    required String name,
    String? category,
    String? mimeType,
    String? textContent,
    String? contentBase64,
  }) async {
    final client = _ref.read(apiClientProvider);
    final saved = await client.uploadPersonalFile(
      name: name,
      category: category,
      mimeType: mimeType,
      textContent: textContent,
      contentBase64: contentBase64,
    );
    _ref.invalidate(personalFilesProvider);
    return saved;
  }

  Future<PersonalFileModel> update(
    String id, {
    String? name,
    String? category,
    String? textContent,
  }) async {
    final client = _ref.read(apiClientProvider);
    final updated = await client.updatePersonalFile(
      id,
      name: name,
      category: category,
      textContent: textContent,
    );
    _ref.invalidate(personalFilesProvider);
    _ref.invalidate(personalFileDetailProvider(id));
    return updated;
  }

  Future<void> delete(String id) async {
    final client = _ref.read(apiClientProvider);
    await client.deletePersonalFile(id);
    _ref.invalidate(personalFilesProvider);
  }
}

final personalFileActionsProvider =
    Provider<PersonalFileActions>((ref) => PersonalFileActions(ref));

final connectorStatusProvider =
    FutureProvider.autoDispose<ConnectorStatusModel>((ref) async {
  final client = ref.watch(apiClientProvider);
  return client.getConnectorStatus();
});

final inboxDigestProvider =
    FutureProvider.autoDispose<InboxDigestModel>((ref) async {
  final client = ref.watch(apiClientProvider);
  return client.getInboxDigest();
});

final calendarEventsProvider =
    FutureProvider.autoDispose<List<CalendarEventModel>>((ref) async {
  final client = ref.watch(apiClientProvider);
  return client.getCalendarEvents();
});

class InboxActions {
  final Ref _ref;
  InboxActions(this._ref);

  Future<String> getGoogleConnectUrl() async {
    final client = _ref.read(apiClientProvider);
    return client.getGoogleInboxConnectUrl();
  }

  Future<void> disconnectGoogle() async {
    final client = _ref.read(apiClientProvider);
    await client.disconnectGoogleInbox();
    _ref.invalidate(connectorStatusProvider);
    _ref.invalidate(inboxDigestProvider);
  }

  Future<Map<String, dynamic>> connectCalendarIcs(String icsUrl) async {
    final client = _ref.read(apiClientProvider);
    final res = await client.connectCalendarIcs(icsUrl);
    _ref.invalidate(connectorStatusProvider);
    _ref.invalidate(inboxDigestProvider);
    _ref.invalidate(calendarEventsProvider);
    return res;
  }

  Future<void> disconnectCalendar() async {
    final client = _ref.read(apiClientProvider);
    await client.disconnectCalendarIcs();
    _ref.invalidate(connectorStatusProvider);
    _ref.invalidate(inboxDigestProvider);
    _ref.invalidate(calendarEventsProvider);
  }

  Future<Map<String, dynamic>> syncAll() async {
    final client = _ref.read(apiClientProvider);
    final pref = _ref.read(chatAiPreferenceProvider);
    final res = await client.syncInbox(
      provider: pref.provider,
      model: pref.model,
    );
    _ref.invalidate(connectorStatusProvider);
    _ref.invalidate(inboxDigestProvider);
    _ref.invalidate(calendarEventsProvider);
    return res;
  }

  Future<InboxItemModel> draftEmail({
    required String recipientEmail,
    String? recipientName,
    required String subject,
    String? instruction,
    String? bodyText,
  }) async {
    final client = _ref.read(apiClientProvider);
    final pref = _ref.read(chatAiPreferenceProvider);
    final item = await client.draftEmail(
      recipientEmail: recipientEmail,
      recipientName: recipientName,
      subject: subject,
      instruction: instruction,
      bodyText: bodyText,
      provider: pref.provider,
      model: pref.model,
    );
    _ref.invalidate(inboxDigestProvider);
    return item;
  }

  Future<InboxItemModel> updateDraft(
    String id, {
    String? draftSubject,
    String? draftReply,
    String? instruction,
  }) async {
    final client = _ref.read(apiClientProvider);
    final pref = _ref.read(chatAiPreferenceProvider);
    final updated = await client.updateInboxDraft(
      id,
      draftSubject: draftSubject,
      draftReply: draftReply,
      instruction: instruction,
      provider: pref.provider,
      model: pref.model,
    );
    _ref.invalidate(inboxDigestProvider);
    return updated;
  }

  Future<InboxItemModel> approveAndSend(
    String id, {
    String? draftSubject,
    String? draftReply,
  }) async {
    final client = _ref.read(apiClientProvider);
    final sent = await client.approveAndSendInboxReply(
      id,
      draftSubject: draftSubject,
      draftReply: draftReply,
    );
    _ref.invalidate(inboxDigestProvider);
    return sent;
  }

  Future<void> markRead(String id) async {
    final client = _ref.read(apiClientProvider);
    await client.markInboxItemRead(id);
    _ref.invalidate(inboxDigestProvider);
  }
}

final inboxActionsProvider = Provider<InboxActions>((ref) => InboxActions(ref));

final whatsappBridgeProvider = Provider<WhatsAppListenerBridge>((ref) {
  return WhatsAppListenerBridge();
});

final whatsappAccessGrantedProvider = FutureProvider.autoDispose<bool>((ref) async {
  final bridge = ref.watch(whatsappBridgeProvider);
  return bridge.isPermissionGranted();
});

final automationSettingsProvider =
    FutureProvider.autoDispose<AutomationSettingsModel>((ref) async {
  final client = ref.watch(apiClientProvider);
  final settings = await client.getAutomationSettings();
  final storage = ref.read(secureStorageProvider);
  final token = await storage.getToken();
  await ref.read(whatsappBridgeProvider).syncBridgeConfig(
        baseUrl: client.dio.options.baseUrl,
        authToken: token,
        autoReplyEnabled: settings.whatsappAutoReplyEnabled,
      );
  return settings;
});

class WhatsAppActions {
  final Ref _ref;
  WhatsAppActions(this._ref);

  Future<bool> openSettings() async {
    final bridge = _ref.read(whatsappBridgeProvider);
    return bridge.openNotificationAccessSettings();
  }

  Future<void> syncNativeBridgeConfig({bool? autoReplyEnabled}) async {
    final client = _ref.read(apiClientProvider);
    final storage = _ref.read(secureStorageProvider);
    final token = await storage.getToken();
    await _ref.read(whatsappBridgeProvider).syncBridgeConfig(
          baseUrl: client.dio.options.baseUrl,
          authToken: token,
          autoReplyEnabled: autoReplyEnabled,
        );
  }

  Future<AutomationSettingsModel> saveAutomationSettings({
    bool? whatsappAutoReplyEnabled,
    List<String>? allowedSenders,
    double? confidenceThreshold,
    int? cooldownMinutes,
  }) async {
    final client = _ref.read(apiClientProvider);
    final updated = await client.updateAutomationSettings(
      whatsappAutoReplyEnabled: whatsappAutoReplyEnabled,
      allowedSenders: allowedSenders,
      confidenceThreshold: confidenceThreshold,
      cooldownMinutes: cooldownMinutes,
    );
    await syncNativeBridgeConfig(
      autoReplyEnabled: updated.whatsappAutoReplyEnabled,
    );
    _ref.invalidate(automationSettingsProvider);
    return updated;
  }

  Future<int> syncPendingAndroidNotifications() async {
    final bridge = _ref.read(whatsappBridgeProvider);
    final pending = await bridge.drainPendingMessages();
    if (pending.isEmpty) return 0;

    final client = _ref.read(apiClientProvider);
    final pref = _ref.read(chatAiPreferenceProvider);
    var ingested = 0;
    for (final msg in pending) {
      final created = await client.ingestWhatsAppNotification(
        packageName: msg.packageName,
        externalId: msg.externalId,
        sender: msg.sender,
        conversationTitle: msg.conversationTitle,
        messageText: msg.messageText,
        receivedAt: msg.receivedAt,
        provider: pref.provider,
        model: pref.model,
      );
      if (created != null) ingested += 1;
    }
    _ref.invalidate(inboxDigestProvider);
    return ingested;
  }

  Future<InboxItemModel?> ingestNotification(
    CapturedWhatsAppNotification notification,
  ) async {
    final client = _ref.read(apiClientProvider);
    final pref = _ref.read(chatAiPreferenceProvider);
    final created = await client.ingestWhatsAppNotification(
      packageName: notification.packageName,
      externalId: notification.externalId,
      sender: notification.sender,
      conversationTitle: notification.conversationTitle,
      messageText: notification.messageText,
      receivedAt: notification.receivedAt,
      provider: pref.provider,
      model: pref.model,
    );
    _ref.invalidate(inboxDigestProvider);
    return created;
  }

  Future<({bool sentDirect, InboxItemModel? item, String? reason})>
      approveAndSendWhatsAppReply(
    InboxItemModel item, {
    required String replyText,
  }) async {
    final cleanReply = replyText.trim();
    final bridge = _ref.read(whatsappBridgeProvider);
    final result = await bridge.sendDirectReply(
      externalId: item.externalId,
      sender: item.sender,
      replyText: cleanReply,
    );

    if (result.sent) {
      final client = _ref.read(apiClientProvider);
      final updated = await client.markInboxWhatsAppSent(
        item.id,
        draftReply: cleanReply,
      );
      _ref.invalidate(inboxDigestProvider);
      return (sentDirect: true, item: updated, reason: null);
    }

    return (
      sentDirect: false,
      item: null,
      reason: result.reason ?? 'NO_ACTIVE_NOTIFICATION',
    );
  }
}

final whatsappActionsProvider =
    Provider<WhatsAppActions>((ref) => WhatsAppActions(ref));
