import 'package:flutter_web_auth_2/flutter_web_auth_2.dart';

abstract class OAuthLauncher {
  Future<String> authenticate({
    required Uri authorizeUrl,
    required String callbackUrlScheme,
  });
}

class FlutterWebAuthOAuthLauncher implements OAuthLauncher {
  @override
  Future<String> authenticate({
    required Uri authorizeUrl,
    required String callbackUrlScheme,
  }) async {
    return FlutterWebAuth2.authenticate(
      url: authorizeUrl.toString(),
      callbackUrlScheme: callbackUrlScheme,
    );
  }
}
