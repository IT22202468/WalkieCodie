import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/github_repo_model.dart';
import '../models/repo_model.dart';
import 'api_provider.dart';
import 'auth_provider.dart';

class SearchQueryNotifier extends Notifier<String> {
  @override
  String build() => '';

  void setQuery(String value) {
    state = value;
  }
}

final repoSearchQueryProvider = NotifierProvider<SearchQueryNotifier, String>(
  SearchQueryNotifier.new,
);

final githubReposProvider = FutureProvider<List<GitHubRepoSummaryModel>>((ref) async {
  final auth = ref.watch(authStateProvider);
  if (!auth.isAuthenticated) {
    return const [];
  }
  final client = ref.watch(apiClientProvider);
  final query = ref.watch(repoSearchQueryProvider);
  return client.getGitHubRepos(query: query);
});

final connectedReposProvider = FutureProvider<List<RepoModel>>((ref) async {
  final auth = ref.watch(authStateProvider);
  if (!auth.isAuthenticated) {
    return const [];
  }
  final client = ref.watch(apiClientProvider);
  return client.getConnectedRepos();
});

class SelectedRepoNotifier extends Notifier<RepoModel?> {
  @override
  RepoModel? build() => null;

  void select(RepoModel repo) {
    state = repo;
  }

  void clear() {
    state = null;
  }
}

final selectedRepoProvider = NotifierProvider<SelectedRepoNotifier, RepoModel?>(
  SelectedRepoNotifier.new,
);
