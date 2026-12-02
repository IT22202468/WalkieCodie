import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'app.dart';
import 'core/notifications/push_notification_service.dart';
import 'providers/api_provider.dart';
import 'router/app_router.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  final pushService = PushNotificationService();
  final container = ProviderContainer(
    overrides: [
      pushNotificationServiceProvider.overrideWithValue(pushService),
    ],
  );

  await pushService.initialize(
    onTaskTapped: (taskId) {
      container.read(appRouterProvider).push('/task/$taskId');
    },
  );

  runApp(
    UncontrolledProviderScope(
      container: container,
      child: const WalkieCodieApp(),
    ),
  );
}
