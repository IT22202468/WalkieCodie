import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/ui/app_messenger.dart';
import '../../providers/credentials_provider.dart';

class ConnectGeminiScreen extends ConsumerStatefulWidget {
  const ConnectGeminiScreen({super.key});

  @override
  ConsumerState<ConnectGeminiScreen> createState() =>
      _ConnectGeminiScreenState();
}

class _ConnectGeminiScreenState extends ConsumerState<ConnectGeminiScreen> {
  static const List<({String id, String label})> _models = [
    (id: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen (Medium)'),
    (id: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)'),
    (id: 'gemini-4-hydrogen-xhigh', label: 'Gemini 4 Hydrogen (XHigh)'),
    (id: 'gemini-4-hydrogen-low', label: 'Gemini 4 Hydrogen (Low)'),
  ];

  String _selectedModel = 'gemini-4-hydrogen-medium';

  Future<void> _submit() async {
    final config = jsonEncode({
      'model': _selectedModel,
    });

    final ok = await ref
        .read(credentialActionsProvider.notifier)
        .saveGeminiConfig(config);

    if (ok && mounted) {
      showAppSnackBar(
        context,
        'Gemini (Google AI Pro via Antigravity CLI) enabled.',
      );
      context.pop();
    }
  }

  Future<void> _disconnect() async {
    final ok = await ref
        .read(credentialActionsProvider.notifier)
        .disconnectGemini();

    if (ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Disabled Gemini (Antigravity CLI).')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final formState = ref.watch(credentialActionsProvider);
    final hasGemini = ref.watch(hasGeminiCredentialProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Connect Gemini (AI Pro)'),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16.0),
        children: [
          Card(
            elevation: 1,
            shape:
                RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            child: Padding(
              padding: const EdgeInsets.all(16.0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(Icons.diamond_outlined,
                          color: Color(0xFF7C3AED)),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text(
                          'Uses Your Google AI Pro Account',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                      if (hasGemini)
                        Chip(
                          label: const Text('Connected'),
                          backgroundColor: Colors.green.withValues(alpha: 0.15),
                        ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'WalkieCodie runs coding tasks via the Antigravity CLI (agy) on your backend machine using your Google AI Pro quota — no extra Gemini API billing required.',
                    style: TextStyle(color: Colors.grey),
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'How it works:',
                    style: TextStyle(fontWeight: FontWeight.w600),
                  ),
                  const SizedBox(height: 6),
                  const Text('• Clones your selected GitHub repo cleanly'),
                  const Text('• Runs agy non-interactively with your AI Pro plan'),
                  const Text('• Pushes commits & opens a GitHub PR for review'),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          Card(
            elevation: 1,
            shape:
                RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            child: Padding(
              padding: const EdgeInsets.all(16.0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  DropdownButtonFormField<String>(
                    initialValue: _selectedModel,
                    isExpanded: true,
                    decoration: InputDecoration(
                      labelText: 'Antigravity Gemini Model',
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                    ),
                    items: _models
                        .map(
                          (m) => DropdownMenuItem<String>(
                            value: m.id,
                            child: Text(
                              m.label,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        )
                        .toList(),
                    onChanged: formState.isSubmitting
                        ? null
                        : (val) {
                            if (val != null) {
                              setState(() => _selectedModel = val);
                            }
                          },
                  ),
                ],
              ),
            ),
          ),
          if (formState.errorMessage != null) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: Colors.red.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: Colors.red.withValues(alpha: 0.3)),
              ),
              child: Text(
                formState.errorMessage!,
                style: const TextStyle(color: Colors.red, fontSize: 13),
              ),
            ),
          ],
          const SizedBox(height: 16),
          FilledButton.icon(
            onPressed: formState.isSubmitting ? null : _submit,
            icon: formState.isSubmitting
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.bolt),
            label: Text(
              formState.isSubmitting
                  ? 'Checking Antigravity CLI...'
                  : (hasGemini
                      ? 'Update Gemini Settings'
                      : 'Enable Gemini (Google AI Pro)'),
            ),
            style: FilledButton.styleFrom(
              minimumSize: const Size(double.infinity, 48),
            ),
          ),
          if (hasGemini) ...[
            const SizedBox(height: 12),
            TextButton.icon(
              onPressed: formState.isSubmitting ? null : _disconnect,
              icon: const Icon(Icons.link_off, color: Colors.red),
              label: const Text(
                'Disable Gemini (Antigravity)',
                style: TextStyle(color: Colors.red),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
