import 'dart:convert';
import 'package:web_socket_channel/web_socket_channel.dart';
import '../constants/app_constants.dart';
import 'ws_channel_stub.dart'
    if (dart.library.io) 'ws_channel_io.dart';

class WebSocketService {
  WebSocketChannel? _channel;

  static Uri buildTaskStreamUri(String taskId) {
    return Uri.parse('${AppConstants.wsBaseUrl}/tasks/$taskId/stream');
  }

  Stream<Map<String, dynamic>> connectToTaskStream(String taskId, {String? token}) {
    disconnect();

    final uri = buildTaskStreamUri(taskId);
    _channel = connectWebSocketChannel(uri, token: token);
    return _channel!.stream
        .map((event) {
          if (event is String) {
            final decoded = jsonDecode(event);
            if (decoded is Map<String, dynamic>) {
              return decoded;
            }
          } else if (event is Map<String, dynamic>) {
            return event;
          }
          return null;
        })
        .where((event) => event != null)
        .cast<Map<String, dynamic>>();
  }

  void disconnect() {
    _channel?.sink.close();
    _channel = null;
  }
}
