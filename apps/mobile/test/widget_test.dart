import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:mobile/app.dart';
import 'package:mobile/providers/api_provider.dart';

void main() {
  testWidgets('WalkieCodie app smoke test', (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          backendHealthProvider.overrideWith((ref) async {
            return {
              'status': 'ok',
              'service': 'walkie-codie-backend',
              'timestamp': '2026-09-03T12:00:00.000Z',
            };
          }),
        ],
        child: const WalkieCodieApp(),
      ),
    );

    // Let any async providers resolve and UI settle
    await tester.pumpAndSettle();

    // Verify app title and control plane text are present
    expect(find.text('WalkieCodie'), findsOneWidget);
    expect(find.text('AI Agent Control Plane'), findsOneWidget);
    expect(find.text('Status: OK'), findsOneWidget);
    expect(find.text('Service: walkie-codie-backend'), findsOneWidget);
  });
}
