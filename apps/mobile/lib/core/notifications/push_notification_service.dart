import 'dart:async';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import '../network/api_client.dart';

class PushNotificationService {
  bool _initialized = false;
  bool _isConfigured = false;
  String? _registeredToken;
  StreamSubscription<String>? _tokenRefreshSub;
  StreamSubscription<RemoteMessage>? _openedAppSub;

  bool get isConfigured => _isConfigured;

  Future<bool> initialize({
    void Function(String taskId)? onTaskTapped,
  }) async {
    if (_initialized) {
      return _isConfigured;
    }
    _initialized = true;

    try {
      if (Firebase.apps.isEmpty) {
        await Firebase.initializeApp();
      }
      final messaging = FirebaseMessaging.instance;
      await messaging.requestPermission(
        alert: true,
        badge: true,
        sound: true,
      );

      final initialMessage = await messaging.getInitialMessage();
      final initialTaskId = initialMessage?.data['taskId'] as String?;
      if (initialTaskId != null && initialTaskId.isNotEmpty) {
        onTaskTapped?.call(initialTaskId);
      }

      _openedAppSub = FirebaseMessaging.onMessageOpenedApp.listen((message) {
        final taskId = message.data['taskId'] as String?;
        if (taskId != null && taskId.isNotEmpty) {
          onTaskTapped?.call(taskId);
        }
      });

      _isConfigured = true;
      return true;
    } catch (_) {
      // Firebase config files (google-services.json / GoogleService-Info.plist)
      // may not be present in local dev or widget tests.
      _isConfigured = false;
      return false;
    }
  }

  String _currentPlatform() {
    return defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android';
  }

  Future<void> syncDeviceToken(ApiClient apiClient) async {
    if (!_isConfigured) {
      return;
    }

    try {
      final messaging = FirebaseMessaging.instance;
      _tokenRefreshSub ??= messaging.onRegistered.listen((newToken) async {
        if (newToken.isEmpty) return;
        _registeredToken = newToken;
        try {
          await apiClient.registerPushToken(
            token: newToken,
            platform: _currentPlatform(),
          );
        } catch (_) {
          // Best-effort sync
        }
      });
      await messaging.register();
    } catch (_) {
      // Best-effort registration
    }
  }

  Future<void> unregisterDeviceToken(ApiClient apiClient) async {
    final token = _registeredToken;
    if (token == null || token.isEmpty) {
      return;
    }
    _registeredToken = null;
    try {
      await apiClient.deletePushToken(token);
    } catch (_) {
      // Best-effort cleanup on sign-out
    }
  }

  void dispose() {
    _tokenRefreshSub?.cancel();
    _openedAppSub?.cancel();
  }
}
