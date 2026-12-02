import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/constants/app_constants.dart';
import '../models/user_model.dart';
import 'api_provider.dart';

enum AuthStatus {
  initial,
  loading,
  authenticated,
  unauthenticated,
}

class AuthState {
  final AuthStatus status;
  final UserModel? user;
  final String? errorMessage;

  const AuthState({
    required this.status,
    this.user,
    this.errorMessage,
  });

  const AuthState.initial()
      : status = AuthStatus.initial,
        user = null,
        errorMessage = null;

  bool get isAuthenticated => status == AuthStatus.authenticated && user != null;
  bool get isLoading => status == AuthStatus.loading || status == AuthStatus.initial;

  AuthState copyWith({
    AuthStatus? status,
    UserModel? user,
    bool clearUser = false,
    String? errorMessage,
    bool clearError = false,
  }) {
    return AuthState(
      status: status ?? this.status,
      user: clearUser ? null : (user ?? this.user),
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

class AuthNotifier extends Notifier<AuthState> {
  bool _initialized = false;

  @override
  AuthState build() {
    if (!_initialized) {
      _initialized = true;
      Future.microtask(restoreSession);
    }
    return const AuthState.initial();
  }

  Future<void> restoreSession() async {
    final storage = ref.read(secureStorageProvider);
    final token = await storage.getToken();
    if (token == null || token.isEmpty) {
      state = const AuthState(status: AuthStatus.unauthenticated);
      return;
    }

    state = state.copyWith(status: AuthStatus.loading, clearError: true);
    try {
      final apiClient = ref.read(apiClientProvider);
      final user = await apiClient.getMe();
      await storage.saveUserId(user.id);
      await ref.read(pushNotificationServiceProvider).syncDeviceToken(apiClient);
      state = AuthState(status: AuthStatus.authenticated, user: user);
    } catch (err) {
      await storage.clearAll();
      state = const AuthState(status: AuthStatus.unauthenticated);
    }
  }

  Future<void> signInWithGitHub() async {
    state = state.copyWith(status: AuthStatus.loading, clearError: true);

    final apiClient = ref.read(apiClientProvider);
    final storage = ref.read(secureStorageProvider);
    final oauthLauncher = ref.read(oauthLauncherProvider);

    try {
      final callbackUrl = await oauthLauncher.authenticate(
        authorizeUrl: apiClient.buildGitHubLoginUri(),
        callbackUrlScheme: AppConstants.oauthCallbackScheme,
      );

      final uri = Uri.parse(callbackUrl);
      final error = uri.queryParameters['error'];
      if (error != null && error.isNotEmpty) {
        state = AuthState(
          status: AuthStatus.unauthenticated,
          errorMessage: error,
        );
        return;
      }

      final token = uri.queryParameters['token'];
      if (token == null || token.isEmpty) {
        state = const AuthState(
          status: AuthStatus.unauthenticated,
          errorMessage: 'No session token returned from GitHub login.',
        );
        return;
      }

      await storage.saveToken(token);
      final user = await apiClient.getMe();
      await storage.saveUserId(user.id);
      await ref.read(pushNotificationServiceProvider).syncDeviceToken(apiClient);

      state = AuthState(
        status: AuthStatus.authenticated,
        user: user,
      );
    } catch (err) {
      state = AuthState(
        status: AuthStatus.unauthenticated,
        errorMessage: 'GitHub sign-in cancelled or failed: $err',
      );
    }
  }

  Future<void> signOut() async {
    final apiClient = ref.read(apiClientProvider);
    await ref.read(pushNotificationServiceProvider).unregisterDeviceToken(apiClient);
    final storage = ref.read(secureStorageProvider);
    await storage.clearAll();
    state = const AuthState(status: AuthStatus.unauthenticated);
  }
}

final authStateProvider = NotifierProvider<AuthNotifier, AuthState>(
  AuthNotifier.new,
);
