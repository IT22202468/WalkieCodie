import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

class CapturedWhatsAppNotification {
  final String packageName;
  final String? externalId;
  final String sender;
  final String? conversationTitle;
  final String messageText;
  final String? receivedAt;
  final bool alreadyIngested;

  const CapturedWhatsAppNotification({
    required this.packageName,
    this.externalId,
    required this.sender,
    this.conversationTitle,
    required this.messageText,
    this.receivedAt,
    this.alreadyIngested = false,
  });

  factory CapturedWhatsAppNotification.fromMap(Map<Object?, Object?> map) {
    return CapturedWhatsAppNotification(
      packageName: (map['packageName'] as String?) ?? 'com.whatsapp',
      externalId: map['externalId'] as String?,
      sender: (map['sender'] as String?)?.trim() ?? 'Unknown',
      conversationTitle: map['conversationTitle'] as String?,
      messageText: (map['messageText'] as String?)?.trim() ?? '',
      receivedAt: map['receivedAt'] as String?,
      alreadyIngested: map['alreadyIngested'] == true,
    );
  }
}

class DirectReplyResult {
  final bool sent;
  final String? reason;
  final String? error;

  const DirectReplyResult({
    required this.sent,
    this.reason,
    this.error,
  });
}

class WhatsAppListenerBridge {
  static const MethodChannel _method =
      MethodChannel('com.walkiecodie.mobile/whatsapp_listener');
  static const EventChannel _events =
      EventChannel('com.walkiecodie.mobile/whatsapp_events');

  bool get isSupportedPlatform =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  Future<bool> isPermissionGranted() async {
    if (!isSupportedPlatform) return false;
    try {
      final result = await _method.invokeMethod<bool>('isPermissionGranted');
      return result ?? false;
    } catch (_) {
      return false;
    }
  }

  Future<void> syncBridgeConfig({
    String? baseUrl,
    String? authToken,
    bool? autoReplyEnabled,
  }) async {
    if (!isSupportedPlatform) return;
    try {
      await _method.invokeMethod<bool>('syncBridgeConfig', {
        'baseUrl': ?baseUrl,
        'authToken': ?authToken,
        'autoReplyEnabled': ?autoReplyEnabled,
      });
    } catch (_) {
      // Ignore if running in tests or platform channel unavailable
    }
  }

  Future<bool> openNotificationAccessSettings() async {
    if (!isSupportedPlatform) return false;
    try {
      final opened =
          await _method.invokeMethod<bool>('openNotificationAccessSettings');
      return opened ?? false;
    } catch (_) {
      return false;
    }
  }

  Future<bool> canDirectReply({String? externalId, String? sender}) async {
    if (!isSupportedPlatform) return false;
    try {
      final result = await _method.invokeMethod<bool>('canDirectReply', {
        'externalId': externalId,
        'sender': sender,
      });
      return result ?? false;
    } catch (_) {
      return false;
    }
  }

  Future<DirectReplyResult> sendDirectReply({
    String? externalId,
    String? sender,
    required String replyText,
  }) async {
    if (!isSupportedPlatform) {
      return const DirectReplyResult(sent: false, reason: 'UNSUPPORTED_PLATFORM');
    }
    try {
      final raw = await _method.invokeMethod<Map<Object?, Object?>>(
        'sendDirectReply',
        {
          'externalId': externalId,
          'sender': sender,
          'replyText': replyText,
        },
      );
      if (raw == null) {
        return const DirectReplyResult(sent: false, reason: 'NO_RESPONSE');
      }
      return DirectReplyResult(
        sent: raw['sent'] == true,
        reason: raw['reason'] as String?,
        error: raw['error'] as String?,
      );
    } catch (err) {
      return DirectReplyResult(
        sent: false,
        reason: 'EXCEPTION',
        error: err.toString(),
      );
    }
  }

  Future<List<CapturedWhatsAppNotification>> drainPendingMessages() async {
    if (!isSupportedPlatform) return const [];
    try {
      final raw =
          await _method.invokeMethod<List<Object?>>('drainPendingMessages');
      if (raw == null) return const [];
      return raw
          .whereType<Map<Object?, Object?>>()
          .map(CapturedWhatsAppNotification.fromMap)
          .where((n) => n.sender.isNotEmpty && n.messageText.isNotEmpty)
          .toList();
    } catch (_) {
      return const [];
    }
  }

  Stream<CapturedWhatsAppNotification> liveMessages() {
    if (!isSupportedPlatform) {
      return const Stream.empty();
    }
    try {
      return _events
          .receiveBroadcastStream()
          .where((event) => event is Map<Object?, Object?>)
          .map((event) =>
              CapturedWhatsAppNotification.fromMap(event as Map<Object?, Object?>))
          .where((n) => n.sender.isNotEmpty && n.messageText.isNotEmpty);
    } catch (_) {
      return const Stream.empty();
    }
  }
}
