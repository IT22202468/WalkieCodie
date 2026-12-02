import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../providers/credentials_provider.dart';

class ConnectCopilotScreen extends ConsumerStatefulWidget {
  const ConnectCopilotScreen({super.key});

  @override
  ConsumerState<ConnectCopilotScreen> createState() => _ConnectCopilotScreenState();
}

class _ConnectCopilotScreenState extends ConsumerState<ConnectCopilotScreen> {
  final TextEditingController _patController = TextEditingController();
  final GlobalKey<FormState> _formKey = GlobalKey<FormState>();
  bool _obscurePat = true;

  @override
  void dispose() {
    _patController.dispose();
    super.dispose();
  }

  Future<void> _openGitHubPatPage() async {
    final uri = Uri.parse('https://github.com/settings/personal-access-tokens/new');
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  Future<void> _submitPat() async {
    if (!(_formKey.currentState?.validate() ?? false)) {
      return;
    }

    final ok = await ref
        .read(credentialActionsProvider.notifier)
        .saveCopilotPat(_patController.text);

    if (ok && mounted) {
      _patController.clear();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('GitHub Copilot PAT encrypted & saved.'),
        ),
      );
      context.pop();
    }
  }

  Future<void> _disconnect() async {
    final ok = await ref
        .read(credentialActionsProvider.notifier)
        .disconnectCopilotPat();

    if (ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Disconnected GitHub Copilot PAT.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final formState = ref.watch(credentialActionsProvider);
    final hasCopilot = ref.watch(hasCopilotCredentialProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Connect GitHub Copilot'),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16.0),
        children: [
          Card(
            elevation: 1,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            child: Padding(
              padding: const EdgeInsets.all(16.0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(Icons.security, color: Colors.blueAccent),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text(
                          'Why a Fine-Grained PAT Is Needed',
                          style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                        ),
                      ),
                      if (hasCopilot)
                        Chip(
                          label: const Text('Connected'),
                          backgroundColor: Colors.green.withValues(alpha: 0.15),
                        ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'GitHub Copilot coding agent tasks bill against your individual GitHub Copilot seat and require a user-scoped fine-grained Personal Access Token. Your token is encrypted at rest on the server and never sent back to the app.',
                    style: TextStyle(color: Colors.grey),
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'Required Repository Permissions:',
                    style: TextStyle(fontWeight: FontWeight.w600),
                  ),
                  const SizedBox(height: 6),
                  const Text('• Agent tasks — Read and write'),
                  const Text('• Contents — Read and write'),
                  const Text('• Pull requests — Read and write'),
                  const Text('• Issues & Actions — Read and write'),
                  const Text('• Metadata — Read'),
                  const SizedBox(height: 12),
                  OutlinedButton.icon(
                    onPressed: _openGitHubPatPage,
                    icon: const Icon(Icons.open_in_new, size: 18),
                    label: const Text('Create Fine-Grained PAT on GitHub'),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextFormField(
                  controller: _patController,
                  obscureText: _obscurePat,
                  autocorrect: false,
                  enableSuggestions: false,
                  decoration: InputDecoration(
                    labelText: hasCopilot
                        ? 'Replace Fine-Grained PAT'
                        : 'Fine-Grained Personal Access Token',
                    hintText: 'github_pat_...',
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                    suffixIcon: IconButton(
                      icon: Icon(
                        _obscurePat ? Icons.visibility : Icons.visibility_off,
                      ),
                      onPressed: () => setState(() => _obscurePat = !_obscurePat),
                    ),
                  ),
                  validator: (value) {
                    final trimmed = value?.trim() ?? '';
                    if (trimmed.isEmpty) {
                      return 'Please paste your GitHub fine-grained PAT';
                    }
                    if (trimmed.length < 20) {
                      return 'That token looks too short';
                    }
                    return null;
                  },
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
                  onPressed: formState.isSubmitting ? null : _submitPat,
                  icon: formState.isSubmitting
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.lock_outline),
                  label: Text(
                    formState.isSubmitting
                        ? 'Validating & Saving...'
                        : (hasCopilot ? 'Update Copilot PAT' : 'Save & Connect Copilot'),
                  ),
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(double.infinity, 48),
                  ),
                ),
                if (hasCopilot) ...[
                  const SizedBox(height: 12),
                  TextButton.icon(
                    onPressed: formState.isSubmitting ? null : _disconnect,
                    icon: const Icon(Icons.link_off, color: Colors.red),
                    label: const Text(
                      'Disconnect Copilot PAT',
                      style: TextStyle(color: Colors.red),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
