import 'dart:convert';
import 'package:web_socket_channel/web_socket_channel.dart';
import '../constants/app_constants.dart';

class WebSocketService {
  WebSocketChannel? _channel;

  Stream<dynamic> connectToTaskStream(String taskId, {String? token}) {
    final uri = Uri.parse('${AppConstants.wsBaseUrl}/tasks/$taskId/stream').replace(
      queryParameters: token != null ? {'token': token} : null,
    );

    _channel = WebSocketChannel.connect(uri);
    return _channel!.stream.map((event) {
      if (event is String) {
        return jsonDecode(event);
      }
      return event;
    });
  }

  void disconnect() {
    _channel?.sink.close();
    _channel = null;
  }
}
