class PrDiffFileModel {
  final String filename;
  final String status;
  final int additions;
  final int deletions;
  final int changes;
  final String? patch;
  final String? previousFilename;

  const PrDiffFileModel({
    required this.filename,
    required this.status,
    required this.additions,
    required this.deletions,
    required this.changes,
    this.patch,
    this.previousFilename,
  });

  factory PrDiffFileModel.fromJson(Map<String, dynamic> json) {
    return PrDiffFileModel(
      filename: json['filename'] as String,
      status: json['status'] as String,
      additions: (json['additions'] as num?)?.toInt() ?? 0,
      deletions: (json['deletions'] as num?)?.toInt() ?? 0,
      changes: (json['changes'] as num?)?.toInt() ?? 0,
      patch: json['patch'] as String?,
      previousFilename: json['previousFilename'] as String?,
    );
  }
}

class TaskDiffModel {
  final String taskId;
  final int prNumber;
  final String prTitle;
  final String prState;
  final bool merged;
  final String prUrl;
  final String headRef;
  final String? headSha;
  final String baseRef;
  final int totalAdditions;
  final int totalDeletions;
  final int changedFiles;
  final List<PrDiffFileModel> files;

  const TaskDiffModel({
    required this.taskId,
    required this.prNumber,
    required this.prTitle,
    required this.prState,
    required this.merged,
    required this.prUrl,
    required this.headRef,
    this.headSha,
    required this.baseRef,
    required this.totalAdditions,
    required this.totalDeletions,
    required this.changedFiles,
    required this.files,
  });

  factory TaskDiffModel.fromJson(Map<String, dynamic> json) {
    final rawFiles = json['files'] as List<dynamic>? ?? const [];
    return TaskDiffModel(
      taskId: json['taskId'] as String,
      prNumber: (json['prNumber'] as num).toInt(),
      prTitle: json['prTitle'] as String,
      prState: json['prState'] as String,
      merged: json['merged'] as bool? ?? false,
      prUrl: json['prUrl'] as String,
      headRef: json['headRef'] as String,
      headSha: json['headSha'] as String?,
      baseRef: json['baseRef'] as String,
      totalAdditions: (json['totalAdditions'] as num?)?.toInt() ?? 0,
      totalDeletions: (json['totalDeletions'] as num?)?.toInt() ?? 0,
      changedFiles: (json['changedFiles'] as num?)?.toInt() ?? rawFiles.length,
      files: rawFiles
          .map((item) => PrDiffFileModel.fromJson(item as Map<String, dynamic>))
          .toList(),
    );
  }
}
