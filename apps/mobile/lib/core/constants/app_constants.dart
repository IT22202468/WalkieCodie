class AppConstants {
  static const String appName = 'Codie';
  static const String appSubtitle = 'Personal AI Assistant & Agent Control Plane';

  // Configurable via --dart-define=API_BASE_URL=https://...
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://localhost:3000',
  );

  static const String wsBaseUrl = String.fromEnvironment(
    'WS_BASE_URL',
    defaultValue: 'ws://localhost:3000',
  );

  static const String oauthCallbackScheme = 'walkiecodie';
  static const String oauthRedirectUri = 'walkiecodie://auth/callback';

  static const String jwtKey = 'walkie_codie_jwt_token';
  static const String currentUserIdKey = 'walkie_codie_user_id';
}
