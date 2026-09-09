class RepoModel {
  final String id;
  final String userId;
  final String githubRepoId;
  final String fullName;
  final String defaultBranch;
  final DateTime createdAt;

  const RepoModel({
    required this.id,
    required this.userId,
    required this.githubRepoId,
    required this.fullName,
    required this.defaultBranch,
    required this.createdAt,
  });

  factory RepoModel.fromJson(Map<String, dynamic> json) {
    return RepoModel(
      id: json['id'] as String,
      userId: json['userId'] as String,
      githubRepoId: json['githubRepoId'].toString(),
      fullName: json['fullName'] as String,
      defaultBranch: json['defaultBranch'] as String,
      createdAt: DateTime.parse(json['createdAt'] as String),
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'userId': userId,
      'githubRepoId': githubRepoId,
      'fullName': fullName,
      'defaultBranch': defaultBranch,
      'createdAt': createdAt.toIso8601String(),
    };
  }
}
