import 'package:dio/dio.dart';
import '../../models/codie_models.dart';
import '../../models/credential_model.dart';
import '../../models/diff_model.dart';
import '../../models/github_repo_model.dart';
import '../../models/repo_model.dart';
import '../../models/task_event_model.dart';
import '../../models/task_model.dart';
import '../../models/usage_model.dart';
import '../../models/user_model.dart';
import '../constants/app_constants.dart';
import '../storage/secure_storage_service.dart';

class ApiClient {
  late final Dio dio;
  final SecureStorageService _storage;
  final void Function()? onUnauthorized;

  ApiClient({
    SecureStorageService? storage,
    String? baseUrl,
    this.onUnauthorized,
  }) : _storage = storage ?? SecureStorageService() {
    dio = Dio(
      BaseOptions(
        baseUrl: baseUrl ?? AppConstants.apiBaseUrl,
        connectTimeout: const Duration(seconds: 15),
        receiveTimeout: const Duration(seconds: 90),
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
      ),
    );

    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final token = await _storage.getToken();
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          }
          return handler.next(options);
        },
        onError: (DioException error, handler) async {
          if (error.response?.statusCode == 401) {
            await _storage.clearAll();
            onUnauthorized?.call();
          }
          return handler.next(error);
        },
      ),
    );
  }

  Uri buildGitHubLoginUri() {
    return Uri.parse('${dio.options.baseUrl}/auth/github/login').replace(
      queryParameters: {
        'redirect_uri': AppConstants.oauthRedirectUri,
      },
    );
  }

  Future<Map<String, dynamic>> checkHealth() async {
    final response = await dio.get('/health');
    return response.data as Map<String, dynamic>;
  }

  Future<UserModel> getMe() async {
    final response = await dio.get('/me');
    return UserModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<List<GitHubRepoSummaryModel>> getGitHubRepos({String? query}) async {
    final response = await dio.get(
      '/repos',
      queryParameters: query != null && query.trim().isNotEmpty ? {'q': query.trim()} : null,
    );
    final payload = response.data as Map<String, dynamic>;
    final list = payload['repos'] as List<dynamic>? ?? const [];
    return list
        .map((item) => GitHubRepoSummaryModel.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  Future<List<GitHubBranchModel>> getRepoBranches(String owner, String repo) async {
    final response = await dio.get('/repos/$owner/$repo/branches');
    final payload = response.data as Map<String, dynamic>;
    final list = payload['branches'] as List<dynamic>? ?? const [];
    return list
        .map((item) => GitHubBranchModel.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  Future<List<RepoModel>> getConnectedRepos() async {
    final response = await dio.get('/repos/connected');
    final payload = response.data as Map<String, dynamic>;
    final list = payload['repos'] as List<dynamic>? ?? const [];
    return list
        .map((item) => RepoModel.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  Future<RepoModel> connectRepo({
    required String githubRepoId,
    required String fullName,
    required String defaultBranch,
  }) async {
    final response = await dio.post(
      '/repos',
      data: {
        'githubRepoId': githubRepoId,
        'fullName': fullName,
        'defaultBranch': defaultBranch,
      },
    );
    return RepoModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<List<CredentialSummaryModel>> getCredentials() async {
    final response = await dio.get('/credentials');
    final payload = response.data as Map<String, dynamic>;
    final list = payload['credentials'] as List<dynamic>? ?? const [];
    return list
        .map((item) => CredentialSummaryModel.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  Future<CredentialSummaryModel> storeCredential({
    required String provider,
    required String secret,
  }) async {
    final response = await dio.post(
      '/credentials/$provider',
      data: {'secret': secret},
    );
    return CredentialSummaryModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<void> deleteCredential(String provider) async {
    await dio.delete('/credentials/$provider');
  }

  Future<List<TaskModel>> getTasks() async {
    final response = await dio.get('/tasks');
    final payload = response.data as Map<String, dynamic>;
    final list = payload['tasks'] as List<dynamic>? ?? const [];
    return list
        .map((item) => TaskModel.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  Future<({TaskModel task, List<TaskEventModel> events})> getTaskDetail(
    String taskId,
  ) async {
    final response = await dio.get('/tasks/$taskId');
    final payload = response.data as Map<String, dynamic>;
    final task = TaskModel.fromJson(payload['task'] as Map<String, dynamic>);
    final eventList = (payload['events'] as List<dynamic>? ?? const [])
        .map((item) => TaskEventModel.fromJson(item as Map<String, dynamic>))
        .toList();
    return (task: task, events: eventList);
  }

  Future<({TaskModel task, List<TaskEventModel> events})> syncTask(
    String taskId,
  ) async {
    final response = await dio.post('/tasks/$taskId/sync', data: const {});
    final payload = response.data as Map<String, dynamic>;
    final task = TaskModel.fromJson(payload['task'] as Map<String, dynamic>);
    final eventList = (payload['events'] as List<dynamic>? ?? const [])
        .map((item) => TaskEventModel.fromJson(item as Map<String, dynamic>))
        .toList();
    return (task: task, events: eventList);
  }

  Future<TaskModel> createTask({
    required String repoId,
    required String prompt,
    String provider = 'github_copilot',
    String? baseBranch,
    String? model,
  }) async {
    final response = await dio.post(
      '/tasks',
      data: {
        'repoId': repoId,
        'prompt': prompt,
        'provider': provider,
        if (baseBranch != null && baseBranch.isNotEmpty) 'baseBranch': baseBranch,
        if (model != null && model.isNotEmpty) 'model': model,
      },
    );
    return TaskModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<TaskDiffModel> getTaskDiff(String taskId) async {
    final response = await dio.get('/tasks/$taskId/diff');
    return TaskDiffModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<({TaskModel task, List<TaskEventModel> events})> sendTaskFollowup(
    String taskId,
    String prompt,
  ) async {
    final response = await dio.post(
      '/tasks/$taskId/followup',
      data: {'prompt': prompt},
    );
    final payload = response.data as Map<String, dynamic>;
    final task = TaskModel.fromJson(payload['task'] as Map<String, dynamic>);
    final eventList = (payload['events'] as List<dynamic>? ?? const [])
        .map((item) => TaskEventModel.fromJson(item as Map<String, dynamic>))
        .toList();
    return (task: task, events: eventList);
  }

  Future<({TaskModel task, List<TaskEventModel> events})> approveTask(
    String taskId, {
    String mergeMethod = 'squash',
  }) async {
    final response = await dio.post(
      '/tasks/$taskId/approve',
      data: {'mergeMethod': mergeMethod},
    );
    final payload = response.data as Map<String, dynamic>;
    final task = TaskModel.fromJson(payload['task'] as Map<String, dynamic>);
    final eventList = (payload['events'] as List<dynamic>? ?? const [])
        .map((item) => TaskEventModel.fromJson(item as Map<String, dynamic>))
        .toList();
    return (task: task, events: eventList);
  }

  Future<({TaskModel task, List<TaskEventModel> events, String? warning})> cancelTask(
    String taskId,
  ) async {
    final response = await dio.post('/tasks/$taskId/cancel', data: const {});
    final payload = response.data as Map<String, dynamic>;
    final task = TaskModel.fromJson(payload['task'] as Map<String, dynamic>);
    final eventList = (payload['events'] as List<dynamic>? ?? const [])
        .map((item) => TaskEventModel.fromJson(item as Map<String, dynamic>))
        .toList();
    final warning = payload['warning'] as String?;
    return (task: task, events: eventList, warning: warning);
  }

  Future<TaskModel> retryTask(String taskId) async {
    final response = await dio.post('/tasks/$taskId/retry', data: const {});
    return TaskModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<void> registerPushToken({
    required String token,
    required String platform,
  }) async {
    await dio.post(
      '/devices/push-token',
      data: {'token': token, 'platform': platform},
    );
  }

  Future<void> deletePushToken(String token) async {
    await dio.delete(
      '/devices/push-token',
      data: {'token': token},
    );
  }

  Future<UsageSummaryModel> getUsage() async {
    final response = await dio.get('/usage');
    return UsageSummaryModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<List<AssistantMessageModel>> getAssistantMessages({int limit = 50}) async {
    final response = await dio.get(
      '/assistant/messages',
      queryParameters: {'limit': limit},
    );
    final payload = response.data as Map<String, dynamic>;
    final list = payload['messages'] as List<dynamic>? ?? const [];
    return list
        .map((item) => AssistantMessageModel.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  Future<AssistantChatResponseModel> sendAssistantChat({
    required String message,
    String? repoId,
    String? provider,
    String? model,
    String? attachedFileId,
  }) async {
    final response = await dio.post(
      '/assistant/chat',
      data: {
        'message': message,
        if (repoId != null && repoId.isNotEmpty) 'repoId': repoId,
        if (provider != null && provider.isNotEmpty) 'provider': provider,
        if (model != null && model.isNotEmpty) 'model': model,
        if (attachedFileId != null && attachedFileId.isNotEmpty)
          'attachedFileId': attachedFileId,
      },
    );
    return AssistantChatResponseModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<void> clearAssistantMessages() async {
    await dio.delete('/assistant/messages');
  }

  Future<List<ReminderModel>> getReminders({String? status}) async {
    final response = await dio.get(
      '/reminders',
      queryParameters: status != null && status.isNotEmpty ? {'status': status} : null,
    );
    final payload = response.data as Map<String, dynamic>;
    final list = payload['reminders'] as List<dynamic>? ?? const [];
    return list
        .map((item) => ReminderModel.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  Future<ReminderModel> createReminder({
    required String title,
    String? notes,
    required DateTime dueAt,
    String? recurrenceRule,
  }) async {
    final response = await dio.post(
      '/reminders',
      data: {
        'title': title,
        if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
        'dueAt': dueAt.toUtc().toIso8601String(),
        if (recurrenceRule != null && recurrenceRule.isNotEmpty)
          'recurrenceRule': recurrenceRule,
      },
    );
    return ReminderModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<ReminderModel> updateReminder(
    String id, {
    String? title,
    String? status,
    DateTime? dueAt,
    int? snoozeMinutes,
  }) async {
    final response = await dio.patch(
      '/reminders/$id',
      data: {
        'title': ?title,
        'status': ?status,
        if (dueAt != null) 'dueAt': dueAt.toUtc().toIso8601String(),
        'snoozeMinutes': ?snoozeMinutes,
      },
    );
    return ReminderModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<void> deleteReminder(String id) async {
    await dio.delete('/reminders/$id');
  }

  Future<List<MemoryModel>> getMemories() async {
    final response = await dio.get('/memories');
    final payload = response.data as Map<String, dynamic>;
    final list = payload['memories'] as List<dynamic>? ?? const [];
    return list
        .map((item) => MemoryModel.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  Future<MemoryModel> createMemory({
    required String category,
    required String content,
  }) async {
    final response = await dio.post(
      '/memories',
      data: {'category': category, 'content': content},
    );
    return MemoryModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<void> deleteMemory(String id) async {
    await dio.delete('/memories/$id');
  }

  Future<List<ArtifactModel>> getArtifacts({String? kind}) async {
    final response = await dio.get(
      '/artifacts',
      queryParameters: kind != null && kind.isNotEmpty ? {'kind': kind} : null,
    );
    final payload = response.data as Map<String, dynamic>;
    final list = payload['artifacts'] as List<dynamic>? ?? const [];
    return list
        .map((item) => ArtifactModel.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  Future<ArtifactModel> getArtifact(String id) async {
    final response = await dio.get('/artifacts/$id');
    return ArtifactModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<ArtifactModel> generateArtifact({
    required String prompt,
    String kind = 'auto',
    String? title,
    String? repoId,
    String? provider,
    String? model,
  }) async {
    final response = await dio.post(
      '/artifacts/generate',
      data: {
        'prompt': prompt,
        'kind': kind,
        if (title != null && title.trim().isNotEmpty) 'title': title.trim(),
        if (repoId != null && repoId.isNotEmpty) 'repoId': repoId,
        if (provider != null && provider.isNotEmpty) 'provider': provider,
        if (model != null && model.isNotEmpty) 'model': model,
      },
    );
    return ArtifactModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<ArtifactModel> commitArtifactToRepo(
    String id, {
    required String repoId,
    String? filePath,
    String? branch,
    String? commitMessage,
    bool includeRenderedSvg = false,
  }) async {
    final response = await dio.post(
      '/artifacts/$id/commit',
      data: {
        'repoId': repoId,
        if (filePath != null && filePath.trim().isNotEmpty)
          'filePath': filePath.trim(),
        if (branch != null && branch.trim().isNotEmpty) 'branch': branch.trim(),
        if (commitMessage != null && commitMessage.trim().isNotEmpty)
          'commitMessage': commitMessage.trim(),
        'includeRenderedSvg': includeRenderedSvg,
      },
    );
    final payload = response.data as Map<String, dynamic>;
    return ArtifactModel.fromJson(payload['artifact'] as Map<String, dynamic>);
  }

  Future<void> deleteArtifact(String id) async {
    await dio.delete('/artifacts/$id');
  }

  Future<List<PersonalFileModel>> getPersonalFiles({String? category}) async {
    final response = await dio.get(
      '/files',
      queryParameters:
          category != null && category.isNotEmpty ? {'category': category} : null,
    );
    final payload = response.data as Map<String, dynamic>;
    final list = payload['files'] as List<dynamic>? ?? const [];
    return list
        .map((item) => PersonalFileModel.fromJson(item as Map<String, dynamic>))
        .toList();
  }

  Future<PersonalFileModel> getPersonalFile(String id) async {
    final response = await dio.get('/files/$id');
    return PersonalFileModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<PersonalFileModel> uploadPersonalFile({
    required String name,
    String? category,
    String? mimeType,
    String? textContent,
    String? contentBase64,
  }) async {
    final response = await dio.post(
      '/files',
      data: {
        'name': name,
        'category': ?category,
        'mimeType': ?mimeType,
        'textContent': ?textContent,
        'contentBase64': ?contentBase64,
      },
    );
    return PersonalFileModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<PersonalFileModel> updatePersonalFile(
    String id, {
    String? name,
    String? category,
    String? textContent,
  }) async {
    final response = await dio.patch(
      '/files/$id',
      data: {
        'name': ?name,
        'category': ?category,
        'textContent': ?textContent,
      },
    );
    return PersonalFileModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<void> deletePersonalFile(String id) async {
    await dio.delete('/files/$id');
  }

  // Phase 13: Email & Calendar Connectors
  Future<ConnectorStatusModel> getConnectorStatus() async {
    final response = await dio.get('/inbox/connectors/status');
    return ConnectorStatusModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<String> getGoogleInboxConnectUrl({
    String redirectUri = 'walkiecodie://inbox/callback',
  }) async {
    final response = await dio.get(
      '/inbox/google/connect',
      queryParameters: {'redirect_uri': redirectUri},
    );
    return (response.data as Map<String, dynamic>)['authorizeUrl'] as String;
  }

  Future<void> disconnectGoogleInbox() async {
    await dio.delete('/inbox/google/disconnect');
  }

  Future<Map<String, dynamic>> connectCalendarIcs(String icsUrl) async {
    final response = await dio.post(
      '/calendar/ics/connect',
      data: {'icsUrl': icsUrl},
    );
    return response.data as Map<String, dynamic>;
  }

  Future<void> disconnectCalendarIcs() async {
    await dio.delete('/calendar/ics/disconnect');
  }

  Future<Map<String, dynamic>> syncCalendar() async {
    final response = await dio.post('/calendar/sync');
    return response.data as Map<String, dynamic>;
  }

  Future<List<CalendarEventModel>> getCalendarEvents() async {
    final response = await dio.get('/calendar/events');
    final list = (response.data as Map<String, dynamic>)['events'] as List<dynamic>? ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(CalendarEventModel.fromJson)
        .toList();
  }

  Future<Map<String, dynamic>> syncInbox({
    bool includeEmail = true,
    bool includeCalendar = true,
    String? provider,
    String? model,
  }) async {
    final response = await dio.post(
      '/inbox/sync',
      data: {
        'includeEmail': includeEmail,
        'includeCalendar': includeCalendar,
        if (provider != null && provider.isNotEmpty) 'provider': provider,
        if (model != null && model.isNotEmpty) 'model': model,
      },
    );
    return response.data as Map<String, dynamic>;
  }

  Future<InboxDigestModel> getInboxDigest({String? channel}) async {
    final response = await dio.get(
      '/inbox/digest',
      queryParameters:
          channel != null && channel.isNotEmpty ? {'channel': channel} : null,
    );
    return InboxDigestModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<InboxItemModel?> ingestWhatsAppNotification({
    String packageName = 'com.whatsapp',
    String? externalId,
    required String sender,
    String? conversationTitle,
    required String messageText,
    String? receivedAt,
    String? provider,
    String? model,
  }) async {
    final response = await dio.post(
      '/inbox/ingest/notification',
      data: {
        'packageName': packageName,
        if (externalId != null && externalId.isNotEmpty) 'externalId': externalId,
        'sender': sender,
        if (conversationTitle != null && conversationTitle.trim().isNotEmpty)
          'conversationTitle': conversationTitle.trim(),
        'messageText': messageText,
        if (receivedAt != null && receivedAt.isNotEmpty) 'receivedAt': receivedAt,
        if (provider != null && provider.isNotEmpty) 'provider': provider,
        if (model != null && model.isNotEmpty) 'model': model,
      },
    );
    final payload = response.data as Map<String, dynamic>;
    if (payload['ignored'] == true) {
      return null;
    }
    return InboxItemModel.fromJson(payload);
  }

  Future<InboxItemModel> draftEmail({
    required String recipientEmail,
    String? recipientName,
    required String subject,
    String? instruction,
    String? bodyText,
    String? provider,
    String? model,
  }) async {
    final response = await dio.post(
      '/inbox/draft',
      data: {
        'recipientEmail': recipientEmail,
        if (recipientName != null && recipientName.trim().isNotEmpty)
          'recipientName': recipientName.trim(),
        'subject': subject,
        if (instruction != null && instruction.trim().isNotEmpty)
          'instruction': instruction.trim(),
        if (bodyText != null && bodyText.trim().isNotEmpty)
          'bodyText': bodyText.trim(),
        if (provider != null && provider.isNotEmpty) 'provider': provider,
        if (model != null && model.isNotEmpty) 'model': model,
      },
    );
    return InboxItemModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<InboxItemModel> updateInboxDraft(
    String id, {
    String? draftSubject,
    String? draftReply,
    String? instruction,
    String? provider,
    String? model,
  }) async {
    final response = await dio.post(
      '/inbox/$id/draft',
      data: {
        if (draftSubject != null && draftSubject.trim().isNotEmpty)
          'draftSubject': draftSubject.trim(),
        if (draftReply != null && draftReply.trim().isNotEmpty)
          'draftReply': draftReply.trim(),
        if (instruction != null && instruction.trim().isNotEmpty)
          'instruction': instruction.trim(),
        if (provider != null && provider.isNotEmpty) 'provider': provider,
        if (model != null && model.isNotEmpty) 'model': model,
      },
    );
    return InboxItemModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<InboxItemModel> approveAndSendInboxReply(
    String id, {
    String? draftSubject,
    String? draftReply,
  }) async {
    final response = await dio.post(
      '/inbox/$id/approve-reply',
      data: {
        if (draftSubject != null && draftSubject.trim().isNotEmpty)
          'draftSubject': draftSubject.trim(),
        if (draftReply != null && draftReply.trim().isNotEmpty)
          'draftReply': draftReply.trim(),
        'confirmed': true,
      },
    );
    return InboxItemModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<InboxItemModel> markInboxItemRead(String id) async {
    final response = await dio.post('/inbox/$id/mark-read');
    return InboxItemModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<InboxItemModel> markInboxWhatsAppSent(
    String id, {
    String? draftReply,
  }) async {
    final response = await dio.post(
      '/inbox/$id/mark-sent',
      data: {
        if (draftReply != null && draftReply.trim().isNotEmpty)
          'draftReply': draftReply.trim(),
        'confirmed': true,
      },
    );
    return InboxItemModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<AutomationSettingsModel> getAutomationSettings() async {
    final response = await dio.get('/inbox/automation/settings');
    return AutomationSettingsModel.fromJson(
      response.data as Map<String, dynamic>,
    );
  }

  Future<AutomationSettingsModel> updateAutomationSettings({
    bool? whatsappAutoReplyEnabled,
    List<String>? allowedSenders,
    double? confidenceThreshold,
    int? cooldownMinutes,
  }) async {
    final response = await dio.put(
      '/inbox/automation/settings',
      data: {
        'whatsappAutoReplyEnabled': ?whatsappAutoReplyEnabled,
        'allowedSenders': ?allowedSenders,
        'confidenceThreshold': ?confidenceThreshold,
        'cooldownMinutes': ?cooldownMinutes,
      },
    );
    return AutomationSettingsModel.fromJson(
      response.data as Map<String, dynamic>,
    );
  }
}
