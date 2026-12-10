import 'package:dio/dio.dart';
import '../../models/credential_model.dart';
import '../../models/deployment_model.dart';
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
        connectTimeout: const Duration(seconds: 10),
        receiveTimeout: const Duration(seconds: 15),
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
    String mode = 'edit',
    String effort = 'medium',
    String? model,
    String? continueTaskId,
  }) async {
    final response = await dio.post(
      '/tasks',
      data: {
        'repoId': repoId,
        'prompt': prompt,
        'provider': provider,
        if (baseBranch != null && baseBranch.isNotEmpty) 'baseBranch': baseBranch,
        'mode': mode,
        'effort': effort,
        if (model != null && model.isNotEmpty) 'model': model,
        if (continueTaskId != null && continueTaskId.isNotEmpty)
          'continueTaskId': continueTaskId,
      },
    );
    return TaskModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<TaskDiffModel> getTaskDiff(String taskId) async {
    final response = await dio.get('/tasks/$taskId/diff');
    return TaskDiffModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<DeploymentViewModel> getTaskDeployments(String taskId) async {
    final response = await dio.get('/tasks/$taskId/deployments');
    return DeploymentViewModel.fromJson(response.data as Map<String, dynamic>);
  }

  Future<DeploymentViewModel> getRepoDeployments(
    String owner,
    String repo, {
    String? ref,
  }) async {
    final response = await dio.get(
      '/repos/$owner/$repo/deployments',
      queryParameters: {
        if (ref != null && ref.isNotEmpty) 'ref': ref,
      },
    );
    return DeploymentViewModel.fromJson(response.data as Map<String, dynamic>);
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
    String? expectedHeadSha,
  }) async {
    final response = await dio.post(
      '/tasks/$taskId/approve',
      data: {
        'mergeMethod': mergeMethod,
        if (expectedHeadSha != null && expectedHeadSha.isNotEmpty)
          'expectedHeadSha': expectedHeadSha,
      },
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
}
