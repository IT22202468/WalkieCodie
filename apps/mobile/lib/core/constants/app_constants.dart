class AppConstants {
  static const String appName = 'WalkieCodie';
  static const String appSubtitle = 'AI Coding Agent Control Plane';

  // Configurable via --dart-define=API_BASE_URL=https://...
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://10.0.2.2:3000', // Default Android emulator localhost (or http://localhost:3000 for iOS)
  );

  static const String wsBaseUrl = String.fromEnvironment(
    'WS_BASE_URL',
    defaultValue: 'ws://10.0.2.2:3000',
  );

  static const String jwtKey = 'walkie_codie_jwt_token';
  static const String currentUserIdKey = 'walkie_codie_user_id';
}
