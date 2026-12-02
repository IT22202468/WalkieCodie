import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/usage_model.dart';
import 'api_provider.dart';
import 'auth_provider.dart';

final usageProvider = FutureProvider<UsageSummaryModel?>((ref) async {
  final auth = ref.watch(authStateProvider);
  if (!auth.isAuthenticated) {
    return null;
  }
  final client = ref.watch(apiClientProvider);
  return client.getUsage();
});
