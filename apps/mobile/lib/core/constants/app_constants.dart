import 'package:flutter/foundation.dart';

class AppConstants {
  static const String appName = 'WalkieCodie';
  static const String appSubtitle = 'AI Coding Agent Control Plane';

  // Configurable via --dart-define=API_BASE_URL=https://...
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://wc-api.nipunpj.online',
  );

  static const String wsBaseUrl = String.fromEnvironment(
    'WS_BASE_URL',
    defaultValue: 'wss://wc-api.nipunpj.online',
  );

  static const String oauthCallbackScheme = 'walkiecodie';
  static const String oauthRedirectUri = 'walkiecodie://auth/callback';

  static const String jwtKey = 'walkie_codie_jwt_token';
  static const String currentUserIdKey = 'walkie_codie_user_id';

  static bool isSecureReleaseTransport() {
    if (!kReleaseMode) {
      return true;
    }
    return apiBaseUrl.startsWith('https://') && wsBaseUrl.startsWith('wss://');
  }
}
