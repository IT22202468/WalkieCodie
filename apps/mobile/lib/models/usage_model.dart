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

  const ProviderUsageCountModel({
    required this.provider,
    required this.count,
  });

  factory ProviderUsageCountModel.fromJson(Map<String, dynamic> json) {
    return ProviderUsageCountModel(
      provider: json['provider'] as String,
      count: (json['count'] as num?)?.toInt() ?? 0,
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
  final CopilotPremiumUsageModel copilotPremiumUsage;

  const UsageSummaryModel({
    required this.totalTasks,
    required this.tasksThisMonth,
    required this.tasksLast30Days,
    required this.byStatus,
    required this.byProvider,
    required this.copilotPremiumUsage,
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
      copilotPremiumUsage: CopilotPremiumUsageModel.fromJson(
        (json['copilotPremiumUsage'] as Map<String, dynamic>?) ?? const {},
      ),
    );
  }
}
