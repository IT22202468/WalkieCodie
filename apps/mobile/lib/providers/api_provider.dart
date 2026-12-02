import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/auth/oauth_launcher.dart';
import '../core/network/api_client.dart';
import '../core/notifications/push_notification_service.dart';
import '../core/storage/secure_storage_service.dart';

final secureStorageProvider = Provider<SecureStorageService>((ref) {
  return SecureStorageService();
});

final oauthLauncherProvider = Provider<OAuthLauncher>((ref) {
  return FlutterWebAuthOAuthLauncher();
});

final pushNotificationServiceProvider = Provider<PushNotificationService>((ref) {
  final service = PushNotificationService();
  ref.onDispose(service.dispose);
  return service;
});

final apiClientProvider = Provider<ApiClient>((ref) {
  final storage = ref.watch(secureStorageProvider);
  return ApiClient(storage: storage);
});

// Health check provider to verify backend connection
final backendHealthProvider = FutureProvider<Map<String, dynamic>>((ref) async {
  final client = ref.watch(apiClientProvider);
  return await client.checkHealth();
});
