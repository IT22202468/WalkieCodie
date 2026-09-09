import 'package:flutter/material.dart';

class TaskDetailScreen extends StatelessWidget {
  final String taskId;

  const TaskDetailScreen({super.key, required this.taskId});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text('Task #$taskId'),
      ),
      body: Center(
        child: Text('Task Detail Screen for task: $taskId (Phases 3-5)'),
      ),
    );
  }
}
