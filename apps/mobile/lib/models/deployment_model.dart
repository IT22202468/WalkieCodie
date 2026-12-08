class DeploymentItemModel {
  final String id;
  final String environment;
  final String ref;
  final String sha;
  final String state;
  final String? description;
  final String? previewUrl;
  final String? logUrl;
  final String? creator;
  final DateTime createdAt;
  final DateTime updatedAt;

  const DeploymentItemModel({
    required this.id,
    required this.environment,
    required this.ref,
    required this.sha,
    required this.state,
    this.description,
    this.previewUrl,
    this.logUrl,
    this.creator,
    required this.createdAt,
    required this.updatedAt,
  });

  factory DeploymentItemModel.fromJson(Map<String, dynamic> json) {
    return DeploymentItemModel(
      id: json['id'] as String,
      environment: json['environment'] as String,
      ref: json['ref'] as String,
      sha: json['sha'] as String,
      state: json['state'] as String,
      description: json['description'] as String?,
      previewUrl: json['previewUrl'] as String?,
      logUrl: json['logUrl'] as String?,
      creator: json['creator'] as String?,
      createdAt: DateTime.parse(json['createdAt'] as String),
      updatedAt: DateTime.parse(json['updatedAt'] as String),
    );
  }
}

class CheckRunItemModel {
  final String id;
  final String name;
  final String status;
  final String? conclusion;
  final String? htmlUrl;
  final DateTime? startedAt;
  final DateTime? completedAt;

  const CheckRunItemModel({
    required this.id,
    required this.name,
    required this.status,
    this.conclusion,
    this.htmlUrl,
    this.startedAt,
    this.completedAt,
  });

  factory CheckRunItemModel.fromJson(Map<String, dynamic> json) {
    return CheckRunItemModel(
      id: json['id'] as String,
      name: json['name'] as String,
      status: json['status'] as String,
      conclusion: json['conclusion'] as String?,
      htmlUrl: json['htmlUrl'] as String?,
      startedAt: json['startedAt'] != null
          ? DateTime.tryParse(json['startedAt'] as String)
          : null,
      completedAt: json['completedAt'] != null
          ? DateTime.tryParse(json['completedAt'] as String)
          : null,
    );
  }
}

class DeploymentViewModel {
  final String repoFullName;
  final String? ref;
  final int? prNumber;
  final List<DeploymentItemModel> deployments;
  final List<CheckRunItemModel> checks;

  const DeploymentViewModel({
    required this.repoFullName,
    this.ref,
    this.prNumber,
    required this.deployments,
    required this.checks,
  });

  factory DeploymentViewModel.fromJson(Map<String, dynamic> json) {
    final rawDeps = json['deployments'] as List<dynamic>? ?? const [];
    final rawChecks = json['checks'] as List<dynamic>? ?? const [];
    return DeploymentViewModel(
      repoFullName: json['repoFullName'] as String,
      ref: json['ref'] as String?,
      prNumber: (json['prNumber'] as num?)?.toInt(),
      deployments: rawDeps
          .map((e) => DeploymentItemModel.fromJson(e as Map<String, dynamic>))
          .toList(),
      checks: rawChecks
          .map((e) => CheckRunItemModel.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}
