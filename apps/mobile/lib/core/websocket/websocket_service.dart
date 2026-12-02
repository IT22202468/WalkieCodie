import 'dart:convert';
import 'package:web_socket_channel/web_socket_channel.dart';
import '../constants/app_constants.dart';

class WebSocketService {
  WebSocketChannel? _channel;

  Stream<Map<String, dynamic>> connectToTaskStream(String taskId, {String? token}) {
    disconnect();

    final uri = Uri.parse('${AppConstants.wsBaseUrl}/tasks/$taskId/stream').replace(
      queryParameters: token != null && token.isNotEmpty ? {'token': token} : null,
    );

    _channel = WebSocketChannel.connect(uri);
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
