class TaskEventModel {
  final String id;
  final String taskId;
  final String type;
  final Map<String, dynamic> payload;
  final DateTime createdAt;

  const TaskEventModel({
    required this.id,
    required this.taskId,
    required this.type,
    required this.payload,
    required this.createdAt,
  });

  factory TaskEventModel.fromJson(Map<String, dynamic> json) {
    return TaskEventModel(
      id: json['id'] as String,
      taskId: json['taskId'] as String,
      type: json['type'] as String,
      payload: (json['payload'] as Map<String, dynamic>?) ?? {},
      createdAt: DateTime.parse(json['createdAt'] as String),
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'taskId': taskId,
      'type': type,
      'payload': payload,
      'createdAt': createdAt.toIso8601String(),
    };
  }
}
