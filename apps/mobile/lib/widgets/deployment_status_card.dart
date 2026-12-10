import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';
import '../core/utils/url_validator.dart';
import '../models/deployment_model.dart';

class DeploymentStatusCard extends StatelessWidget {
  final AsyncValue<DeploymentViewModel> deploymentAsync;
  final VoidCallback onRefresh;
  final String title;

  const DeploymentStatusCard({
    super.key,
    required this.deploymentAsync,
    required this.onRefresh,
    this.title = 'Deployments & Preview',
  });

  Future<void> _openExternalUrl(BuildContext context, String rawUrl) async {
    final uri = parseSafeExternalHttpUri(rawUrl);
    if (uri == null || !await launchUrl(uri, mode: LaunchMode.externalApplication)) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Blocked or invalid external URL: $rawUrl')),
        );
      }
    }
  }

  (Color color, IconData icon, String label) _deploymentVisual(String state) {
    switch (state) {
      case 'success':
        return (Colors.green, Icons.check_circle_outline, 'Ready');
      case 'in_progress':
      case 'queued':
      case 'pending':
        return (Colors.blueAccent, Icons.hourglass_top, 'Building');
      case 'failure':
      case 'error':
        return (Colors.red, Icons.error_outline, 'Failed');
      case 'inactive':
        return (Colors.grey, Icons.pause_circle_outline, 'Inactive');
      default:
        return (Colors.grey, Icons.help_outline, state);
    }
  }

  (Color color, IconData icon) _checkVisual(CheckRunItemModel check) {
    if (check.status != 'completed') {
      return (Colors.blueAccent, Icons.sync);
    }
    switch (check.conclusion) {
      case 'success':
        return (Colors.green, Icons.check_circle_outline);
      case 'failure':
      case 'timed_out':
      case 'cancelled':
        return (Colors.red, Icons.cancel_outlined);
      default:
        return (Colors.grey, Icons.remove_circle_outline);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Card(
      elevation: 1,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      child: Padding(
        padding: const EdgeInsets.all(14.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(
                  Icons.rocket_launch_outlined,
                  size: 18,
                  color: Colors.blueAccent,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    title,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.refresh, size: 18),
                  tooltip: 'Reload Deployments',
                  onPressed: onRefresh,
                ),
              ],
            ),
            const SizedBox(height: 6),
            deploymentAsync.when(
              data: (view) {
                if (view.deployments.isEmpty && view.checks.isEmpty) {
                  return const Text(
                    'No preview deployments or CI checks reported on GitHub yet.',
                    style: TextStyle(fontSize: 13, color: Colors.grey),
                  );
                }

                return Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    ...view.deployments.map((dep) {
                      final (color, icon, label) = _deploymentVisual(dep.state);
                      final shortSha = dep.sha.length > 7
                          ? dep.sha.substring(0, 7)
                          : dep.sha;
                      return Container(
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: color.withValues(alpha: 0.06),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: color.withValues(alpha: 0.25)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Icon(icon, size: 16, color: color),
                                const SizedBox(width: 6),
                                Expanded(
                                  child: Text(
                                    '${dep.environment} • $label',
                                    style: TextStyle(
                                      fontWeight: FontWeight.w600,
                                      color: color,
                                    ),
                                  ),
                                ),
                                Text(
                                  shortSha,
                                  style: const TextStyle(
                                    fontSize: 11.5,
                                    color: Colors.grey,
                                  ),
                                ),
                              ],
                            ),
                            if (dep.description != null &&
                                dep.description!.isNotEmpty) ...[
                              const SizedBox(height: 4),
                              Text(
                                dep.description!,
                                style: const TextStyle(fontSize: 12.5),
                              ),
                            ],
                            if (dep.previewUrl != null || dep.logUrl != null) ...[
                              const SizedBox(height: 8),
                              Wrap(
                                spacing: 8,
                                runSpacing: 6,
                                children: [
                                  if (dep.previewUrl != null)
                                    FilledButton.tonalIcon(
                                      onPressed: () =>
                                          _openExternalUrl(context, dep.previewUrl!),
                                      icon: const Icon(Icons.open_in_new, size: 16),
                                      label: const Text('Open Preview'),
                                    ),
                                  if (dep.logUrl != null)
                                    OutlinedButton.icon(
                                      onPressed: () =>
                                          _openExternalUrl(context, dep.logUrl!),
                                      icon: const Icon(Icons.receipt_long, size: 16),
                                      label: const Text('Deploy Logs'),
                                    ),
                                ],
                              ),
                            ],
                          ],
                        ),
                      );
                    }),
                    if (view.checks.isNotEmpty) ...[
                      if (view.deployments.isNotEmpty) const SizedBox(height: 4),
                      const Text(
                        'CI Checks',
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w600,
                          color: Colors.grey,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: view.checks.map((chk) {
                          final (color, icon) = _checkVisual(chk);
                          return ActionChip(
                            avatar: Icon(icon, size: 15, color: color),
                            visualDensity: VisualDensity.compact,
                            label: Text(
                              chk.name,
                              style: const TextStyle(fontSize: 12),
                            ),
                            onPressed: chk.htmlUrl == null
                                ? null
                                : () => _openExternalUrl(context, chk.htmlUrl!),
                          );
                        }).toList(),
                      ),
                    ],
                  ],
                );
              },
              loading: () => const Padding(
                padding: EdgeInsets.symmetric(vertical: 10),
                child: Center(child: CircularProgressIndicator()),
              ),
              error: (err, _) => Row(
                children: [
                  const Icon(Icons.warning_amber, color: Colors.orange, size: 18),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Unable to load deployment status: $err',
                      style: const TextStyle(fontSize: 12.5),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
