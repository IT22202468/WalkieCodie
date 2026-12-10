import 'dart:convert';
import 'package:web_socket_channel/web_socket_channel.dart';

WebSocketChannel connectWebSocketChannel(Uri uri, {String? token}) {
  final channel = WebSocketChannel.connect(uri);
  if (token != null && token.isNotEmpty) {
    channel.sink.add(jsonEncode({'type': 'auth', 'token': token}));
  }
  return channel;
}
