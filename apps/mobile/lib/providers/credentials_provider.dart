import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/credential_model.dart';
import 'api_provider.dart';
import 'auth_provider.dart';

const String githubCopilotProviderId = 'github_copilot';

final credentialsProvider = FutureProvider<List<CredentialSummaryModel>>((ref) async {
  final auth = ref.watch(authStateProvider);
  if (!auth.isAuthenticated) {
    return const [];
  }
  final client = ref.watch(apiClientProvider);
  return client.getCredentials();
});

final hasCopilotCredentialProvider = Provider<bool>((ref) {
  final credsAsync = ref.watch(credentialsProvider);
  return credsAsync.maybeWhen(
    data: (creds) => creds.any((c) => c.provider == githubCopilotProviderId),
    orElse: () => false,
  );
});

class CredentialFormState {
  final bool isSubmitting;
  final String? errorMessage;

  const CredentialFormState({
    this.isSubmitting = false,
    this.errorMessage,
  });
}

class CredentialActionsNotifier extends Notifier<CredentialFormState> {
  @override
  CredentialFormState build() => const CredentialFormState();

  Future<bool> saveCopilotPat(String pat) async {
    state = const CredentialFormState(isSubmitting: true);
    try {
      final client = ref.read(apiClientProvider);
      await client.storeCredential(
        provider: githubCopilotProviderId,
        secret: pat.trim(),
      );
      ref.invalidate(credentialsProvider);
      state = const CredentialFormState(isSubmitting: false);
      return true;
    } on DioException catch (err) {
      final data = err.response?.data;
      final serverMsg = data is Map<String, dynamic> ? data['message'] as String? : null;
      state = CredentialFormState(
        isSubmitting: false,
        errorMessage: serverMsg ?? err.message ?? 'Failed to save PAT',
      );
      return false;
    } catch (err) {
      state = CredentialFormState(
        isSubmitting: false,
        errorMessage: err.toString(),
      );
      return false;
    }
  }

  Future<bool> disconnectCopilotPat() async {
    state = const CredentialFormState(isSubmitting: true);
    try {
      final client = ref.read(apiClientProvider);
      await client.deleteCredential(githubCopilotProviderId);
      ref.invalidate(credentialsProvider);
      state = const CredentialFormState(isSubmitting: false);
      return true;
    } catch (err) {
      state = CredentialFormState(
        isSubmitting: false,
        errorMessage: err.toString(),
      );
      return false;
    }
  }
}

final credentialActionsProvider =
    NotifierProvider<CredentialActionsNotifier, CredentialFormState>(
  CredentialActionsNotifier.new,
);
