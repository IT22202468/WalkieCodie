import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../models/usage_model.dart';
import '../../providers/api_provider.dart';
import '../../providers/usage_provider.dart';

class UsageScreen extends ConsumerWidget {
  const UsageScreen({super.key});

  String _formatLabel(String raw) {
    switch (raw) {
      case 'github_copilot':
        return 'GitHub Copilot';
      case 'claude_routine':
        return 'Claude Code';
      case 'gemini_antigravity':
        return 'Gemini (Antigravity)';
      default:
        return raw
            .split('_')
            .map((part) => part.isEmpty
                ? part
                : '${part[0].toUpperCase()}${part.substring(1)}')
            .join(' ');
    }
  }

  String _formatTokens(int count) {
    if (count >= 1000000) {
      return '${(count / 1000000).toStringAsFixed(2)}M';
    }
    if (count >= 1000) {
      return '${(count / 1000).toStringAsFixed(1)}K';
    }
    return count.toString();
  }

  String _formatResetCountdown(String? iso) {
    if (iso == null || iso.isEmpty) return '';
    final target = DateTime.tryParse(iso)?.toLocal();
    if (target == null) return iso;
    final diff = target.difference(DateTime.now());
    if (diff.isNegative) return 'Refreshing soon';
    if (diff.inDays >= 1) {
      final hrs = diff.inHours % 24;
      return 'Resets in ${diff.inDays}d ${hrs}h';
    }
    if (diff.inHours >= 1) {
      final mins = diff.inMinutes % 60;
      return 'Resets in ${diff.inHours}h ${mins}m';
    }
    return 'Resets in ${diff.inMinutes.clamp(1, 59)}m';
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final usageAsync = ref.watch(usageProvider);
    final pushConfigured = ref.watch(pushNotificationServiceProvider).isConfigured;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Usage & Alerts', overflow: TextOverflow.ellipsis),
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

          final tokens = usage.tokenUsage ?? const TokenUsageSummaryModel();
          final copilot = usage.copilotPremiumUsage;
          final gemini = usage.geminiQuota;
          final claude = usage.claudeQuota;

          return RefreshIndicator(
            onRefresh: () async => ref.refresh(usageProvider.future),
            child: ListView(
              padding: const EdgeInsets.all(16.0),
              children: [
                IntrinsicHeight(
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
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
                ),
                const SizedBox(height: 16),

                // Tokens & Cost Spent Card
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
                        SizedBox(
                          width: double.infinity,
                          child: Wrap(
                            spacing: 8,
                            runSpacing: 6,
                            alignment: WrapAlignment.spaceBetween,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              const Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(
                                    Icons.token_outlined,
                                    size: 18,
                                    color: Colors.deepPurple,
                                  ),
                                  SizedBox(width: 6),
                                  Flexible(
                                    child: Text(
                                      'Tokens Spent',
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        fontSize: 16,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              if (tokens.estimatedCostUsd > 0)
                                Chip(
                                  visualDensity: VisualDensity.compact,
                                  label: Text(
                                    '\$${tokens.estimatedCostUsd.toStringAsFixed(4)} est.',
                                  ),
                                ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          '${_formatTokens(tokens.totalTokens)} tokens',
                          style: const TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.bold,
                            color: Colors.deepPurple,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Last 5h: ${_formatTokens(tokens.tokensLast5Hours)} • This Month: ${_formatTokens(tokens.tokensThisMonth)}',
                          style: const TextStyle(fontSize: 12.5, color: Colors.grey),
                        ),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: [
                            _StatPill(
                              label: 'Input ${_formatTokens(tokens.inputTokens)}',
                            ),
                            _StatPill(
                              label: 'Output ${_formatTokens(tokens.outputTokens)}',
                            ),
                            if (tokens.cacheReadTokens > 0)
                              _StatPill(
                                label:
                                    'Cached ${_formatTokens(tokens.cacheReadTokens)}',
                              ),
                            if (tokens.thinkingTokens > 0)
                              _StatPill(
                                label:
                                    'Thinking ${_formatTokens(tokens.thinkingTokens)}',
                              ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),

                // Gemini (Antigravity) Quota Limits Card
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
                        SizedBox(
                          width: double.infinity,
                          child: Wrap(
                            spacing: 8,
                            runSpacing: 6,
                            alignment: WrapAlignment.spaceBetween,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              const Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(
                                    Icons.diamond_outlined,
                                    size: 18,
                                    color: Color(0xFF7C3AED),
                                  ),
                                  SizedBox(width: 6),
                                  Flexible(
                                    child: Text(
                                      'Gemini (Antigravity) Quota',
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        fontSize: 16,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              if (gemini?.planLabel != null)
                                Chip(
                                  visualDensity: VisualDensity.compact,
                                  label: Text(gemini!.planLabel!),
                                ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 10),
                        if (gemini != null &&
                            gemini.available &&
                            gemini.buckets.isNotEmpty) ...[
                          ...gemini.buckets.map((bucket) {
                            final fraction =
                                (bucket.remainingPercent / 100.0).clamp(0.0, 1.0);
                            final barColor = bucket.remainingPercent <= 20
                                ? Colors.red
                                : bucket.remainingPercent <= 40
                                    ? Colors.orange
                                    : const Color(0xFF7C3AED);
                            final resetText = _formatResetCountdown(bucket.resetAt);
                            return Padding(
                              padding: const EdgeInsets.only(bottom: 10),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    mainAxisAlignment:
                                        MainAxisAlignment.spaceBetween,
                                    children: [
                                      Expanded(
                                        child: Text(
                                          bucket.name,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(
                                            fontWeight: FontWeight.w600,
                                            fontSize: 13.5,
                                          ),
                                        ),
                                      ),
                                      const SizedBox(width: 8),
                                      Text(
                                        '${bucket.remainingPercent.toStringAsFixed(0)}% left',
                                        style: TextStyle(
                                          fontWeight: FontWeight.bold,
                                          fontSize: 13,
                                          color: barColor,
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 4),
                                  ClipRRect(
                                    borderRadius: BorderRadius.circular(4),
                                    child: LinearProgressIndicator(
                                      value: fraction,
                                      minHeight: 7,
                                      color: barColor,
                                      backgroundColor:
                                          barColor.withValues(alpha: 0.14),
                                    ),
                                  ),
                                  if (resetText.isNotEmpty) ...[
                                    const SizedBox(height: 3),
                                    Text(
                                      resetText,
                                      style: const TextStyle(
                                        fontSize: 11.5,
                                        color: Colors.grey,
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            );
                          }),
                        ] else ...[
                          Text(
                            gemini?.reason ??
                                'Enable Gemini (Antigravity) to view live 5-hour & weekly quotas.',
                            style: const TextStyle(color: Colors.grey),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),

                // Claude Quota & Tier Card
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
                        SizedBox(
                          width: double.infinity,
                          child: Wrap(
                            spacing: 8,
                            runSpacing: 6,
                            alignment: WrapAlignment.spaceBetween,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              const Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(
                                    Icons.auto_awesome,
                                    size: 18,
                                    color: Color(0xFFD97706),
                                  ),
                                  SizedBox(width: 6),
                                  Flexible(
                                    child: Text(
                                      'Claude Limits & Usage',
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        fontSize: 16,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              if (claude?.subscriptionType != null)
                                Chip(
                                  visualDensity: VisualDensity.compact,
                                  label: Text(
                                    _formatLabel(claude!.subscriptionType!),
                                  ),
                                ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 8),
                        if (claude != null && claude.available) ...[
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: [
                              _StatPill(
                                label:
                                    '5h Window: ${_formatTokens(claude.tokensLast5Hours)} tok',
                              ),
                              _StatPill(
                                label:
                                    '7d Window: ${_formatTokens(claude.tokensLast7Days)} tok',
                              ),
                              if (claude.costLast7DaysUsd > 0)
                                _StatPill(
                                  label:
                                      '7d Cost: \$${claude.costLast7DaysUsd.toStringAsFixed(4)}',
                                ),
                            ],
                          ),
                          if (claude.email != null || claude.reason != null) ...[
                            const SizedBox(height: 8),
                            Text(
                              [
                                if (claude.email != null) 'Account: ${claude.email}',
                                if (claude.reason != null) claude.reason!,
                              ].join('\n'),
                              style: const TextStyle(
                                fontSize: 12.5,
                                color: Colors.grey,
                              ),
                            ),
                          ],
                        ] else ...[
                          Text(
                            claude?.reason ??
                                'Connect Claude Code to view subscription tier & token usage.',
                            style: const TextStyle(color: Colors.grey),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),

                // GitHub Copilot Premium Requests Card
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
                        SizedBox(
                          width: double.infinity,
                          child: Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            alignment: WrapAlignment.spaceBetween,
                            crossAxisAlignment: WrapCrossAlignment.center,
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
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.bold,
                          ),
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
                              title: Text(
                                _formatLabel(entry.status),
                                overflow: TextOverflow.ellipsis,
                              ),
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
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const SizedBox(height: 8),
                        if (usage.byProvider.isEmpty)
                          const Text(
                            'No provider activity yet.',
                            style: TextStyle(color: Colors.grey),
                          )
                        else
                          ...usage.byProvider.map((entry) {
                            final subtitleParts = <String>[
                              if (entry.totalTokens > 0)
                                '${_formatTokens(entry.totalTokens)} tokens (${_formatTokens(entry.inputTokens)} in / ${_formatTokens(entry.outputTokens)} out)',
                              if (entry.costUsd > 0)
                                '\$${entry.costUsd.toStringAsFixed(4)}',
                            ];
                            return ListTile(
                              contentPadding: EdgeInsets.zero,
                              title: Text(
                                _formatLabel(entry.provider),
                                overflow: TextOverflow.ellipsis,
                              ),
                              subtitle: subtitleParts.isNotEmpty
                                  ? Text(
                                      subtitleParts.join(' • '),
                                      style: const TextStyle(fontSize: 12),
                                    )
                                  : null,
                              trailing: Chip(label: Text(entry.count.toString())),
                            );
                          }),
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

class _StatPill extends StatelessWidget {
  final String label;

  const _StatPill({required this.label});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(20),
      ),
      child: Text(
        label,
        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w500),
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
            FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(
                value,
                style: TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.bold,
                  color: color,
                ),
              ),
            ),
            const SizedBox(height: 2),
            Text(
              label,
              textAlign: TextAlign.center,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 11, color: Colors.grey),
            ),
          ],
        ),
      ),
    );
  }
}
