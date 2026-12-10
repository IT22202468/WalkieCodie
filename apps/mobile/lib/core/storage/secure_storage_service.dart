import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../constants/app_constants.dart';

class SecureStorageService {
  final FlutterSecureStorage _storage;

  SecureStorageService([FlutterSecureStorage? storage])
      : _storage = storage ??
            const FlutterSecureStorage(
              aOptions: AndroidOptions(resetOnError: true),
              iOptions: IOSOptions(
                accessibility: KeychainAccessibility.first_unlock_this_device,
              ),
            );

  Future<void> saveToken(String token) async {
    await _storage.write(key: AppConstants.jwtKey, value: token);
  }

  Future<String?> getToken() async {
    return await _storage.read(key: AppConstants.jwtKey);
  }

  Future<void> clearToken() async {
    await _storage.delete(key: AppConstants.jwtKey);
  }

  Future<void> saveUserId(String userId) async {
    await _storage.write(key: AppConstants.currentUserIdKey, value: userId);
  }

  Future<String?> getUserId() async {
    return await _storage.read(key: AppConstants.currentUserIdKey);
  }

  Future<void> clearAll() async {
    await _storage.deleteAll();
  }
}
