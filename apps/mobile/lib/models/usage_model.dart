class StatusUsageCountModel {
  final String status;
  final int count;

  const StatusUsageCountModel({
    required this.status,
    required this.count,
  });

  factory StatusUsageCountModel.fromJson(Map<String, dynamic> json) {
    return StatusUsageCountModel(
      status: json['status'] as String,
      count: (json['count'] as num?)?.toInt() ?? 0,
    );
  }
}

class ProviderUsageCountModel {
  final String provider;
  final int count;
  final int inputTokens;
  final int outputTokens;
  final int cacheReadTokens;
  final int thinkingTokens;
  final int totalTokens;
  final double costUsd;

  const ProviderUsageCountModel({
    required this.provider,
    required this.count,
    this.inputTokens = 0,
    this.outputTokens = 0,
    this.cacheReadTokens = 0,
    this.thinkingTokens = 0,
    this.totalTokens = 0,
    this.costUsd = 0,
  });

  factory ProviderUsageCountModel.fromJson(Map<String, dynamic> json) {
    return ProviderUsageCountModel(
      provider: json['provider'] as String,
      count: (json['count'] as num?)?.toInt() ?? 0,
      inputTokens: (json['inputTokens'] as num?)?.toInt() ?? 0,
      outputTokens: (json['outputTokens'] as num?)?.toInt() ?? 0,
      cacheReadTokens: (json['cacheReadTokens'] as num?)?.toInt() ?? 0,
      thinkingTokens: (json['thinkingTokens'] as num?)?.toInt() ?? 0,
      totalTokens: (json['totalTokens'] as num?)?.toInt() ?? 0,
      costUsd: (json['costUsd'] as num?)?.toDouble() ?? 0,
    );
  }
}

class TokenUsageSummaryModel {
  final int inputTokens;
  final int outputTokens;
  final int cacheReadTokens;
  final int thinkingTokens;
  final int totalTokens;
  final double estimatedCostUsd;
  final int tokensThisMonth;
  final int tokensLast5Hours;

  const TokenUsageSummaryModel({
    this.inputTokens = 0,
    this.outputTokens = 0,
    this.cacheReadTokens = 0,
    this.thinkingTokens = 0,
    this.totalTokens = 0,
    this.estimatedCostUsd = 0,
    this.tokensThisMonth = 0,
    this.tokensLast5Hours = 0,
  });

  factory TokenUsageSummaryModel.fromJson(Map<String, dynamic> json) {
    return TokenUsageSummaryModel(
      inputTokens: (json['inputTokens'] as num?)?.toInt() ?? 0,
      outputTokens: (json['outputTokens'] as num?)?.toInt() ?? 0,
      cacheReadTokens: (json['cacheReadTokens'] as num?)?.toInt() ?? 0,
      thinkingTokens: (json['thinkingTokens'] as num?)?.toInt() ?? 0,
      totalTokens: (json['totalTokens'] as num?)?.toInt() ?? 0,
      estimatedCostUsd: (json['estimatedCostUsd'] as num?)?.toDouble() ?? 0,
      tokensThisMonth: (json['tokensThisMonth'] as num?)?.toInt() ?? 0,
      tokensLast5Hours: (json['tokensLast5Hours'] as num?)?.toInt() ?? 0,
    );
  }
}

class QuotaBucketModel {
  final String id;
  final String name;
  final String window;
  final double remainingPercent;
  final String? resetAt;
  final String? description;

  const QuotaBucketModel({
    required this.id,
    required this.name,
    required this.window,
    required this.remainingPercent,
    this.resetAt,
    this.description,
  });

  factory QuotaBucketModel.fromJson(Map<String, dynamic> json) {
    return QuotaBucketModel(
      id: json['id'] as String? ?? '',
      name: json['name'] as String? ?? 'Quota',
      window: json['window'] as String? ?? 'unknown',
      remainingPercent: (json['remainingPercent'] as num?)?.toDouble() ?? 0,
      resetAt: json['resetAt'] as String?,
      description: json['description'] as String?,
    );
  }
}

class GeminiQuotaStatusModel {
  final bool available;
  final String? planLabel;
  final String? description;
  final List<QuotaBucketModel> buckets;
  final String? reason;

  const GeminiQuotaStatusModel({
    this.available = false,
    this.planLabel,
    this.description,
    this.buckets = const [],
    this.reason,
  });

  factory GeminiQuotaStatusModel.fromJson(Map<String, dynamic> json) {
    final rawBuckets = json['buckets'] as List<dynamic>? ?? const [];
    return GeminiQuotaStatusModel(
      available: json['available'] as bool? ?? false,
      planLabel: json['planLabel'] as String?,
      description: json['description'] as String?,
      buckets: rawBuckets
          .map((e) => QuotaBucketModel.fromJson(e as Map<String, dynamic>))
          .toList(),
      reason: json['reason'] as String?,
    );
  }
}

class ClaudeQuotaStatusModel {
  final bool available;
  final String? authMethod;
  final String? subscriptionType;
  final String? email;
  final String? orgName;
  final int tokensLast5Hours;
  final int tokensLast7Days;
  final double costLast7DaysUsd;
  final String? reason;

  const ClaudeQuotaStatusModel({
    this.available = false,
    this.authMethod,
    this.subscriptionType,
    this.email,
    this.orgName,
    this.tokensLast5Hours = 0,
    this.tokensLast7Days = 0,
    this.costLast7DaysUsd = 0,
    this.reason,
  });

  factory ClaudeQuotaStatusModel.fromJson(Map<String, dynamic> json) {
    return ClaudeQuotaStatusModel(
      available: json['available'] as bool? ?? false,
      authMethod: json['authMethod'] as String?,
      subscriptionType: json['subscriptionType'] as String?,
      email: json['email'] as String?,
      orgName: json['orgName'] as String?,
      tokensLast5Hours: (json['tokensLast5Hours'] as num?)?.toInt() ?? 0,
      tokensLast7Days: (json['tokensLast7Days'] as num?)?.toInt() ?? 0,
      costLast7DaysUsd: (json['costLast7DaysUsd'] as num?)?.toDouble() ?? 0,
      reason: json['reason'] as String?,
    );
  }
}

class CopilotPremiumUsageModel {
  final bool available;
  final double? totalRequests;
  final double? billedAmount;
  final String? periodLabel;
  final String? reason;

  const CopilotPremiumUsageModel({
    required this.available,
    this.totalRequests,
    this.billedAmount,
    this.periodLabel,
    this.reason,
  });

  factory CopilotPremiumUsageModel.fromJson(Map<String, dynamic> json) {
    return CopilotPremiumUsageModel(
      available: json['available'] as bool? ?? false,
      totalRequests: (json['totalRequests'] as num?)?.toDouble(),
      billedAmount: (json['billedAmount'] as num?)?.toDouble(),
      periodLabel: json['periodLabel'] as String?,
      reason: json['reason'] as String?,
    );
  }
}

class UsageSummaryModel {
  final int totalTasks;
  final int tasksThisMonth;
  final int tasksLast30Days;
  final List<StatusUsageCountModel> byStatus;
  final List<ProviderUsageCountModel> byProvider;
  final TokenUsageSummaryModel? tokenUsage;
  final CopilotPremiumUsageModel copilotPremiumUsage;
  final GeminiQuotaStatusModel? geminiQuota;
  final ClaudeQuotaStatusModel? claudeQuota;

  const UsageSummaryModel({
    required this.totalTasks,
    required this.tasksThisMonth,
    required this.tasksLast30Days,
    required this.byStatus,
    required this.byProvider,
    this.tokenUsage,
    required this.copilotPremiumUsage,
    this.geminiQuota,
    this.claudeQuota,
  });

  factory UsageSummaryModel.fromJson(Map<String, dynamic> json) {
    final rawStatus = json['byStatus'] as List<dynamic>? ?? const [];
    final rawProviders = json['byProvider'] as List<dynamic>? ?? const [];
    return UsageSummaryModel(
      totalTasks: (json['totalTasks'] as num?)?.toInt() ?? 0,
      tasksThisMonth: (json['tasksThisMonth'] as num?)?.toInt() ?? 0,
      tasksLast30Days: (json['tasksLast30Days'] as num?)?.toInt() ?? 0,
      byStatus: rawStatus
          .map((e) => StatusUsageCountModel.fromJson(e as Map<String, dynamic>))
          .toList(),
      byProvider: rawProviders
          .map((e) => ProviderUsageCountModel.fromJson(e as Map<String, dynamic>))
          .toList(),
      tokenUsage: json['tokenUsage'] is Map<String, dynamic>
          ? TokenUsageSummaryModel.fromJson(
              json['tokenUsage'] as Map<String, dynamic>,
            )
          : null,
      copilotPremiumUsage: CopilotPremiumUsageModel.fromJson(
        (json['copilotPremiumUsage'] as Map<String, dynamic>?) ?? const {},
      ),
      geminiQuota: json['geminiQuota'] is Map<String, dynamic>
          ? GeminiQuotaStatusModel.fromJson(
              json['geminiQuota'] as Map<String, dynamic>,
            )
          : null,
      claudeQuota: json['claudeQuota'] is Map<String, dynamic>
          ? ClaudeQuotaStatusModel.fromJson(
              json['claudeQuota'] as Map<String, dynamic>,
            )
          : null,
    );
  }
}
