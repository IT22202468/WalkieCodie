class GitHubRepoSummaryModel {
  final String githubRepoId;
  final String name;
  final String owner;
  final String fullName;
  final String defaultBranch;
  final bool isPrivate;
  final String? description;
  final String htmlUrl;
  final String? updatedAt;

  const GitHubRepoSummaryModel({
    required this.githubRepoId,
    required this.name,
    required this.owner,
    required this.fullName,
    required this.defaultBranch,
    required this.isPrivate,
    this.description,
    required this.htmlUrl,
    this.updatedAt,
  });

  factory GitHubRepoSummaryModel.fromJson(Map<String, dynamic> json) {
    return GitHubRepoSummaryModel(
      githubRepoId: json['githubRepoId'].toString(),
      name: json['name'] as String,
      owner: json['owner'] as String,
      fullName: json['fullName'] as String,
      defaultBranch: json['defaultBranch'] as String,
      isPrivate: json['isPrivate'] as bool? ?? false,
      description: json['description'] as String?,
      htmlUrl: json['htmlUrl'] as String,
      updatedAt: json['updatedAt'] as String?,
    );
  }
}

class GitHubBranchModel {
  final String name;
  final bool isProtected;

  const GitHubBranchModel({
    required this.name,
    required this.isProtected,
  });

  factory GitHubBranchModel.fromJson(Map<String, dynamic> json) {
    return GitHubBranchModel(
      name: json['name'] as String,
      isProtected: json['isProtected'] as bool? ?? false,
    );
  }
}
