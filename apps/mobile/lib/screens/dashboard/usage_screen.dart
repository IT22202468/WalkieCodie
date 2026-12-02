import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../providers/api_provider.dart';
import '../../providers/usage_provider.dart';

class UsageScreen extends ConsumerWidget {
  const UsageScreen({super.key});

  String _formatLabel(String raw) {
    return raw
        .split('_')
        .map((part) => part.isEmpty
            ? part
            : '${part[0].toUpperCase()}${part.substring(1)}')
        .join(' ');
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final usageAsync = ref.watch(usageProvider);
    final pushConfigured = ref.watch(pushNotificationServiceProvider).isConfigured;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Usage & Alerts'),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            tooltip: 'Refresh Usage',
            onPressed: () => ref.invalidate(usageProvider),
          ),
        ],
      ),
      body: usageAsync.when(
        data: (usage) {
          if (usage == null) {
            return const Center(
              child: Text('Sign in to view task usage metrics.'),
            );
          }

          final copilot = usage.copilotPremiumUsage;

          return RefreshIndicator(
            onRefresh: () async => ref.refresh(usageProvider.future),
            child: ListView(
              padding: const EdgeInsets.all(16.0),
              children: [
                Row(
                  children: [
                    Expanded(
                      child: _MetricTile(
                        label: 'Total Tasks',
                        value: usage.totalTasks.toString(),
                        icon: Icons.workspaces_outline,
                        color: Colors.blueAccent,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: _MetricTile(
                        label: 'This Month',
                        value: usage.tasksThisMonth.toString(),
                        icon: Icons.calendar_today_outlined,
                        color: Colors.indigo,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: _MetricTile(
                        label: 'Last 30 Days',
                        value: usage.tasksLast30Days.toString(),
                        icon: Icons.timeline,
                        color: Colors.teal,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 16),
                Card(
                  elevation: 1,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.all(16.0),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            const Text(
                              'Copilot Premium Requests',
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                            if (copilot.periodLabel != null)
                              Chip(label: Text(copilot.periodLabel!)),
                          ],
                        ),
                        const SizedBox(height: 8),
                        if (copilot.available) ...[
                          Text(
                            '${(copilot.totalRequests ?? 0).toStringAsFixed(0)} requests used',
                            style: const TextStyle(
                              fontSize: 22,
                              fontWeight: FontWeight.bold,
                              color: Colors.blueAccent,
                            ),
                          ),
                          if (copilot.billedAmount != null)
                            Padding(
                              padding: const EdgeInsets.only(top: 4),
                              child: Text(
                                'Net billed overage: \$${copilot.billedAmount!.toStringAsFixed(2)}',
                                style: const TextStyle(color: Colors.grey),
                              ),
                            ),
                        ] else ...[
                          Text(
                            copilot.reason ??
                                'Using local WalkieCodie task counts as a usage proxy.',
                            style: const TextStyle(color: Colors.grey),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                Card(
                  elevation: 1,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.all(16.0),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Tasks by Status',
                          style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                        ),
                        const SizedBox(height: 8),
                        if (usage.byStatus.isEmpty)
                          const Text(
                            'No tasks recorded yet.',
                            style: TextStyle(color: Colors.grey),
                          )
                        else
                          ...usage.byStatus.map(
                            (entry) => ListTile(
                              contentPadding: EdgeInsets.zero,
                              title: Text(_formatLabel(entry.status)),
                              trailing: Chip(label: Text(entry.count.toString())),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                Card(
                  elevation: 1,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.all(16.0),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Tasks by Provider',
                          style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                        ),
                        const SizedBox(height: 8),
                        if (usage.byProvider.isEmpty)
                          const Text(
                            'No provider activity yet.',
                            style: TextStyle(color: Colors.grey),
                          )
                        else
                          ...usage.byProvider.map(
                            (entry) => ListTile(
                              contentPadding: EdgeInsets.zero,
                              title: Text(_formatLabel(entry.provider)),
                              trailing: Chip(label: Text(entry.count.toString())),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                Card(
                  elevation: 1,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: ListTile(
                    leading: Icon(
                      pushConfigured
                          ? Icons.notifications_active
                          : Icons.notifications_off_outlined,
                      color: pushConfigured ? Colors.green : Colors.orange,
                    ),
                    title: const Text('Push Notifications (FCM / APNs)'),
                    subtitle: Text(
                      pushConfigured
                          ? 'Active for awaiting review, completed, and failed tasks.'
                          : 'Waiting for Firebase mobile config (google-services.json / GoogleService-Info.plist).',
                    ),
                  ),
                ),
              ],
            ),
          );
        },
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, _) => Center(
          child: Padding(
            padding: const EdgeInsets.all(24.0),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.error_outline, size: 48, color: Colors.red),
                const SizedBox(height: 12),
                Text('Failed to load usage:\n$err', textAlign: TextAlign.center),
                const SizedBox(height: 12),
                ElevatedButton(
                  onPressed: () => ref.invalidate(usageProvider),
                  child: const Text('Retry'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _MetricTile extends StatelessWidget {
  final String label;
  final String value;
  final IconData icon;
  final Color color;

  const _MetricTile({
    required this.label,
    required this.value,
    required this.icon,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      elevation: 1,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 14),
        child: Column(
          children: [
            Icon(icon, color: color, size: 22),
            const SizedBox(height: 6),
            Text(
              value,
              style: TextStyle(
                fontSize: 20,
                fontWeight: FontWeight.bold,
                color: color,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              label,
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 11, color: Colors.grey),
            ),
          ],
        ),
      ),
    );
  }
}
