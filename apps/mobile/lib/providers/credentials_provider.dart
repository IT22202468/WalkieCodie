import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/credential_model.dart';
import 'api_provider.dart';
import 'auth_provider.dart';

const String githubCopilotProviderId = 'github_copilot';
const String claudeRoutineProviderId = 'claude_routine';
const String geminiAntigravityProviderId = 'gemini_antigravity';

final credentialsProvider = FutureProvider<List<CredentialSummaryModel>>((ref) async {
  final auth = ref.watch(authStateProvider);
  if (!auth.isAuthenticated) {
    return const [];
  }
  final client = ref.watch(apiClientProvider);
  return client.getCredentials();
});

bool _hasProviderCredential(
  AsyncValue<List<CredentialSummaryModel>> credsAsync,
  String providerId,
) {
  return credsAsync.maybeWhen(
    data: (creds) => creds.any((c) => c.provider == providerId),
    orElse: () => false,
  );
}

final hasCopilotCredentialProvider = Provider<bool>((ref) {
  return _hasProviderCredential(
    ref.watch(credentialsProvider),
    githubCopilotProviderId,
  );
});

final hasClaudeCredentialProvider = Provider<bool>((ref) {
  return _hasProviderCredential(
    ref.watch(credentialsProvider),
    claudeRoutineProviderId,
  );
});

final hasGeminiCredentialProvider = Provider<bool>((ref) {
  return _hasProviderCredential(
    ref.watch(credentialsProvider),
    geminiAntigravityProviderId,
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

  Future<bool> saveCredential({
    required String provider,
    required String secret,
    String fallbackError = 'Failed to save credential',
  }) async {
    state = const CredentialFormState(isSubmitting: true);
    try {
      final client = ref.read(apiClientProvider);
      await client.storeCredential(
        provider: provider,
        secret: secret.trim(),
      );
      ref.invalidate(credentialsProvider);
      state = const CredentialFormState(isSubmitting: false);
      return true;
    } on DioException catch (err) {
      final data = err.response?.data;
      final serverMsg =
          data is Map<String, dynamic> ? data['message'] as String? : null;
      state = CredentialFormState(
        isSubmitting: false,
        errorMessage: serverMsg ?? err.message ?? fallbackError,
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

  Future<bool> disconnectCredential(String provider) async {
    state = const CredentialFormState(isSubmitting: true);
    try {
      final client = ref.read(apiClientProvider);
      await client.deleteCredential(provider);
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

  Future<bool> saveCopilotPat(String pat) => saveCredential(
        provider: githubCopilotProviderId,
        secret: pat,
        fallbackError: 'Failed to save PAT',
      );

  Future<bool> disconnectCopilotPat() =>
      disconnectCredential(githubCopilotProviderId);

  Future<bool> saveClaudeCredential(String secret) => saveCredential(
        provider: claudeRoutineProviderId,
        secret: secret,
        fallbackError: 'Failed to save Claude credential',
      );

  Future<bool> disconnectClaudeCredential() =>
      disconnectCredential(claudeRoutineProviderId);

  Future<bool> saveGeminiConfig(String configJsonOrKey) => saveCredential(
        provider: geminiAntigravityProviderId,
        secret: configJsonOrKey,
        fallbackError: 'Failed to enable Gemini Antigravity runner',
      );

  Future<bool> disconnectGemini() =>
      disconnectCredential(geminiAntigravityProviderId);
}

final credentialActionsProvider =
    NotifierProvider<CredentialActionsNotifier, CredentialFormState>(
  CredentialActionsNotifier.new,
);
