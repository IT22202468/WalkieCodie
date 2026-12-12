import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import '../../core/theme/app_theme.dart';
import '../../models/usage_model.dart';
import '../../providers/api_provider.dart';
import '../../providers/usage_provider.dart';
import '../../widgets/codie_bot.dart';
import '../../widgets/state_views.dart';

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
            .map(
              (part) => part.isEmpty
                  ? part
                  : '${part[0].toUpperCase()}${part.substring(1)}',
            )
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
    final pushConfigured = ref
        .watch(pushNotificationServiceProvider)
        .isConfigured;
    final colorScheme = Theme.of(context).colorScheme;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Usage & Alerts', overflow: TextOverflow.ellipsis),
        actions: [
          IconButton(
            icon: PhosphorIcon(PhosphorIcons.arrowsClockwise()),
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
              padding: const EdgeInsets.all(AppSpacing.base),
              children: [
                // ---- Top metric tiles ----
                IntrinsicHeight(
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Expanded(
                        child: _MetricTile(
                          label: 'Total Tasks',
                          value: usage.totalTasks.toString(),
                          icon: PhosphorIcons.squaresFour(),
                          color: colorScheme.primary,
                        ),
                      ),
                      const SizedBox(width: AppSpacing.sm + 2),
                      Expanded(
                        child: _MetricTile(
                          label: 'This Month',
                          value: usage.tasksThisMonth.toString(),
                          icon: PhosphorIcons.calendarBlank(),
                          color: colorScheme.secondary,
                        ),
                      ),
                      const SizedBox(width: AppSpacing.sm + 2),
                      Expanded(
                        child: _MetricTile(
                          label: 'Last 30 Days',
                          value: usage.tasksLast30Days.toString(),
                          icon: PhosphorIcons.trendUp(),
                          color: AppColors.tealDark,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.base),

                // ---- Tokens & Cost Spent ----
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(AppSpacing.base),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        SizedBox(
                          width: double.infinity,
                          child: Wrap(
                            spacing: AppSpacing.sm,
                            runSpacing: 6,
                            alignment: WrapAlignment.spaceBetween,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  PhosphorIcon(
                                    PhosphorIcons.coin(),
                                    size: 18,
                                    color: colorScheme.primary,
                                  ),
                                  const SizedBox(width: 6),
                                  const Flexible(
                                    child: Text(
                                      'Tokens Spent',
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        fontSize: 15,
                                        fontWeight: FontWeight.w600,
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
                                  side: BorderSide.none,
                                  backgroundColor: colorScheme.primaryContainer,
                                ),
                            ],
                          ),
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        Text(
                          '${_formatTokens(tokens.totalTokens)} tokens',
                          style: TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.w700,
                            color: colorScheme.primary,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Last 5h: ${_formatTokens(tokens.tokensLast5Hours)} • This Month: ${_formatTokens(tokens.tokensThisMonth)}',
                          style: TextStyle(
                            fontSize: 12.5,
                            color: colorScheme.onSurface.withValues(alpha: 0.5),
                          ),
                        ),
                        const SizedBox(height: AppSpacing.sm + 2),
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: [
                            _StatPill(
                              label:
                                  'Input ${_formatTokens(tokens.inputTokens)}',
                            ),
                            _StatPill(
                              label:
                                  'Output ${_formatTokens(tokens.outputTokens)}',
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
                const SizedBox(height: AppSpacing.base),

                // ---- Gemini Quota ----
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(AppSpacing.base),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        SizedBox(
                          width: double.infinity,
                          child: Wrap(
                            spacing: AppSpacing.sm,
                            runSpacing: 6,
                            alignment: WrapAlignment.spaceBetween,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  PhosphorIcon(
                                    PhosphorIcons.diamond(),
                                    size: 18,
                                    color: AppColors.geminiPurple,
                                  ),
                                  const SizedBox(width: 6),
                                  const Flexible(
                                    child: Text(
                                      'Gemini (Antigravity) Quota',
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        fontSize: 15,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              if (gemini?.planLabel != null)
                                Chip(
                                  visualDensity: VisualDensity.compact,
                                  label: Text(gemini!.planLabel!),
                                  side: BorderSide.none,
                                  backgroundColor: AppColors.geminiPurple
                                      .withValues(alpha: 0.1),
                                ),
                            ],
                          ),
                        ),
                        const SizedBox(height: AppSpacing.sm + 2),
                        if (gemini != null &&
                            gemini.available &&
                            gemini.buckets.isNotEmpty) ...[
                          ...gemini.buckets.map((bucket) {
                            final fraction = (bucket.remainingPercent / 100.0)
                                .clamp(0.0, 1.0);
                            final barColor = bucket.remainingPercent <= 20
                                ? AppColors.error
                                : bucket.remainingPercent <= 40
                                ? AppColors.warning
                                : AppColors.geminiPurple;
                            final resetText = _formatResetCountdown(
                              bucket.resetAt,
                            );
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
                                      const SizedBox(width: AppSpacing.sm),
                                      Text(
                                        '${bucket.remainingPercent.toStringAsFixed(0)}% left',
                                        style: TextStyle(
                                          fontWeight: FontWeight.w700,
                                          fontSize: 13,
                                          color: barColor,
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 4),
                                  ClipRRect(
                                    borderRadius: BorderRadius.circular(
                                      AppRadius.sm / 2,
                                    ),
                                    child: LinearProgressIndicator(
                                      value: fraction,
                                      minHeight: 7,
                                      color: barColor,
                                      backgroundColor: barColor.withValues(
                                        alpha: 0.14,
                                      ),
                                    ),
                                  ),
                                  if (resetText.isNotEmpty) ...[
                                    const SizedBox(height: 3),
                                    Text(
                                      resetText,
                                      style: TextStyle(
                                        fontSize: 11.5,
                                        color: colorScheme.onSurface.withValues(
                                          alpha: 0.5,
                                        ),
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
                            style: TextStyle(
                              color: colorScheme.onSurface.withValues(
                                alpha: 0.5,
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: AppSpacing.base),

                // ---- Claude Quota ----
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(AppSpacing.base),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        SizedBox(
                          width: double.infinity,
                          child: Wrap(
                            spacing: AppSpacing.sm,
                            runSpacing: 6,
                            alignment: WrapAlignment.spaceBetween,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  PhosphorIcon(
                                    PhosphorIcons.sparkle(),
                                    size: 18,
                                    color: AppColors.claudeAmber,
                                  ),
                                  const SizedBox(width: 6),
                                  const Flexible(
                                    child: Text(
                                      'Claude Limits & Usage',
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        fontSize: 15,
                                        fontWeight: FontWeight.w600,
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
                                  side: BorderSide.none,
                                  backgroundColor: AppColors.claudeAmber
                                      .withValues(alpha: 0.12),
                                ),
                            ],
                          ),
                        ),
                        const SizedBox(height: AppSpacing.sm),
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
                          if (claude.email != null ||
                              claude.reason != null) ...[
                            const SizedBox(height: AppSpacing.sm),
                            Text(
                              [
                                if (claude.email != null)
                                  'Account: ${claude.email}',
                                if (claude.reason != null) claude.reason!,
                              ].join('\n'),
                              style: TextStyle(
                                fontSize: 12.5,
                                color: colorScheme.onSurface.withValues(
                                  alpha: 0.5,
                                ),
                              ),
                            ),
                          ],
                        ] else ...[
                          Text(
                            claude?.reason ??
                                'Connect Claude Code to view subscription tier & token usage.',
                            style: TextStyle(
                              color: colorScheme.onSurface.withValues(
                                alpha: 0.5,
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: AppSpacing.base),

                // ---- Copilot Premium Requests ----
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(AppSpacing.base),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        SizedBox(
                          width: double.infinity,
                          child: Wrap(
                            spacing: AppSpacing.sm,
                            runSpacing: AppSpacing.sm,
                            alignment: WrapAlignment.spaceBetween,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              const Text(
                                'Copilot Premium Requests',
                                style: TextStyle(
                                  fontSize: 15,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              if (copilot.periodLabel != null)
                                Chip(
                                  label: Text(copilot.periodLabel!),
                                  side: BorderSide.none,
                                ),
                            ],
                          ),
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        if (copilot.available) ...[
                          Text(
                            '${(copilot.totalRequests ?? 0).toStringAsFixed(0)} requests used',
                            style: TextStyle(
                              fontSize: 22,
                              fontWeight: FontWeight.w700,
                              color: colorScheme.primary,
                            ),
                          ),
                          if (copilot.billedAmount != null)
                            Padding(
                              padding: const EdgeInsets.only(top: 4),
                              child: Text(
                                'Net billed overage: \$${copilot.billedAmount!.toStringAsFixed(2)}',
                                style: TextStyle(
                                  color: colorScheme.onSurface.withValues(
                                    alpha: 0.5,
                                  ),
                                ),
                              ),
                            ),
                        ] else ...[
                          Text(
                            copilot.reason ??
                                'Using local WalkieCodie task counts as a usage proxy.',
                            style: TextStyle(
                              color: colorScheme.onSurface.withValues(
                                alpha: 0.5,
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: AppSpacing.base),

                // ---- Tasks by Status ----
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(AppSpacing.base),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Tasks by Status',
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        if (usage.byStatus.isEmpty)
                          Text(
                            'No tasks recorded yet.',
                            style: TextStyle(
                              color: colorScheme.onSurface.withValues(
                                alpha: 0.5,
                              ),
                            ),
                          )
                        else
                          ...usage.byStatus.map(
                            (entry) => ListTile(
                              contentPadding: EdgeInsets.zero,
                              title: Text(
                                _formatLabel(entry.status),
                                overflow: TextOverflow.ellipsis,
                              ),
                              trailing: Chip(
                                label: Text(entry.count.toString()),
                                side: BorderSide.none,
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: AppSpacing.base),

                // ---- Tasks by Provider ----
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(AppSpacing.base),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Tasks by Provider',
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        if (usage.byProvider.isEmpty)
                          Text(
                            'No provider activity yet.',
                            style: TextStyle(
                              color: colorScheme.onSurface.withValues(
                                alpha: 0.5,
                              ),
                            ),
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
                              trailing: Chip(
                                label: Text(entry.count.toString()),
                                side: BorderSide.none,
                              ),
                            );
                          }),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: AppSpacing.base),

                // ---- Push Notifications status ----
                Card(
                  child: ListTile(
                    leading: PhosphorIcon(
                      pushConfigured ? PhosphorIcons.bell() : PhosphorIcons.bellSlash(),
                      color: pushConfigured ? AppColors.success : AppColors.warning,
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
        loading: () => const Center(
          child: CodieBot(state: CodieState.inProgress, size: 72),
        ),
        error: (err, _) => Center(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.xl),
            child: ErrorStateCard(
              title: 'Failed to load usage',
              message: err.toString(),
              onRetry: () => ref.invalidate(usageProvider),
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
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.sm + 2,
        vertical: 5,
      ),
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(AppRadius.pill),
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
  final PhosphorIconData icon;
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
      child: Padding(
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.sm + 2,
          vertical: AppSpacing.base - 2,
        ),
        child: Column(
          children: [
            PhosphorIcon(icon, color: color, size: 22),
            const SizedBox(height: 6),
            FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(
                value,
                style: TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w700,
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
              style: TextStyle(
                fontSize: 11,
                color: Theme.of(
                  context,
                ).colorScheme.onSurface.withValues(alpha: 0.5),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
