import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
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

class CodieChatSendingNotifier extends Notifier<bool> {
  @override
  bool build() => false;

  Future<AssistantChatResponseModel> sendMessage({
    required String message,
    String? repoId,
    String? provider,
    String? model,
  }) async {
    state = true;
    try {
      final client = ref.read(apiClientProvider);
      final pref = ref.read(chatAiPreferenceProvider);
      final result = await client.sendAssistantChat(
        message: message,
        repoId: repoId,
        provider: provider ?? pref.provider,
        model: model ?? pref.model,
      );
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
