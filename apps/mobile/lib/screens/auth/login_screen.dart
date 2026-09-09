import 'package:flutter/material.dart';

class LoginScreen extends StatelessWidget {
  const LoginScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Sign In')),
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(24.0),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Icon(Icons.terminal, size: 64, color: Colors.blueAccent),
              const SizedBox(height: 16),
              const Text(
                'WalkieCodie',
                style: TextStyle(fontSize: 28, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 8),
              const Text(
                'Control remote AI coding agents right from your mobile phone.',
                textAlign: TextAlign.center,
                style: TextStyle(color: Colors.grey),
              ),
              const SizedBox(height: 32),
              ElevatedButton.icon(
                onPressed: () {
                  // Phase 1 GitHub OAuth trigger
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('GitHub OAuth login scheduled for Phase 1')),
                  );
                },
                icon: const Icon(Icons.login),
                label: const Text('Continue with GitHub'),
                style: ElevatedButton.styleFrom(
                  minimumSize: const Size(double.infinity, 48),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
