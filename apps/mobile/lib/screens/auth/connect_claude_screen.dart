import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../providers/credentials_provider.dart';

class ConnectClaudeScreen extends ConsumerStatefulWidget {
  const ConnectClaudeScreen({super.key});

  @override
  ConsumerState<ConnectClaudeScreen> createState() =>
      _ConnectClaudeScreenState();
}

class _ConnectClaudeScreenState extends ConsumerState<ConnectClaudeScreen> {
  final TextEditingController _apiKeyController = TextEditingController();
  final TextEditingController _routineIdController = TextEditingController();
  final TextEditingController _routineTokenController = TextEditingController();
  final GlobalKey<FormState> _formKey = GlobalKey<FormState>();
  bool _obscureSecret = true;
  bool _useRoutineWebhook = false;

  @override
  void dispose() {
    _apiKeyController.dispose();
    _routineIdController.dispose();
    _routineTokenController.dispose();
    super.dispose();
  }

  Future<void> _openAnthropicConsole() async {
    final uri = Uri.parse('https://console.anthropic.com/settings/keys');
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) {
      return;
    }

    final secret = _useRoutineWebhook
        ? jsonEncode({
            'routineId': _routineIdController.text.trim(),
            'token': _routineTokenController.text.trim(),
          })
        : _apiKeyController.text.trim();

    final ok = await ref
        .read(credentialActionsProvider.notifier)
        .saveClaudeCredential(secret);

    if (ok && mounted) {
      _apiKeyController.clear();
      _routineIdController.clear();
      _routineTokenController.clear();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Claude credential encrypted & saved.'),
        ),
      );
      context.pop();
    }
  }

  Future<void> _disconnect() async {
    final ok = await ref
        .read(credentialActionsProvider.notifier)
        .disconnectClaudeCredential();

    if (ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Disconnected Claude credential.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final formState = ref.watch(credentialActionsProvider);
    final hasClaude = ref.watch(hasClaudeCredentialProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Connect Claude Code'),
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
                      const Icon(Icons.auto_awesome, color: Color(0xFFD97706)),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text(
                          'Run Tasks with Claude Code',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                      if (hasClaude)
                        Chip(
                          label: const Text('Connected'),
                          backgroundColor: Colors.green.withValues(alpha: 0.15),
                        ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'Claude tasks execute in Anthropic Managed Agents cloud sessions billed directly to your Anthropic account, or via a Claude Code Routine API trigger. Your secret is encrypted at rest on the server.',
                    style: TextStyle(color: Colors.grey),
                  ),
                  const SizedBox(height: 12),
                  OutlinedButton.icon(
                    onPressed: _openAnthropicConsole,
                    icon: const Icon(Icons.open_in_new, size: 18),
                    label: const Text('Get Anthropic API Key'),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          SegmentedButton<bool>(
            segments: const [
              ButtonSegment<bool>(
                value: false,
                icon: Icon(Icons.vpn_key_outlined),
                label: Text('Anthropic API Key'),
              ),
              ButtonSegment<bool>(
                value: true,
                icon: Icon(Icons.webhook),
                label: Text('Routine Trigger'),
              ),
            ],
            selected: {_useRoutineWebhook},
            onSelectionChanged: formState.isSubmitting
                ? null
                : (selection) {
                    setState(() => _useRoutineWebhook = selection.first);
                  },
          ),
          const SizedBox(height: 16),
          Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (!_useRoutineWebhook)
                  TextFormField(
                    controller: _apiKeyController,
                    obscureText: _obscureSecret,
                    autocorrect: false,
                    enableSuggestions: false,
                    decoration: InputDecoration(
                      labelText: hasClaude
                          ? 'Replace Anthropic API Key'
                          : 'Anthropic API Key',
                      hintText: 'sk-ant-api03-...',
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                      suffixIcon: IconButton(
                        icon: Icon(
                          _obscureSecret
                              ? Icons.visibility
                              : Icons.visibility_off,
                        ),
                        onPressed: () =>
                            setState(() => _obscureSecret = !_obscureSecret),
                      ),
                    ),
                    validator: (value) {
                      final trimmed = value?.trim() ?? '';
                      if (trimmed.isEmpty) {
                        return 'Please paste your Anthropic API key';
                      }
                      if (trimmed.length < 16) {
                        return 'That API key looks too short';
                      }
                      return null;
                    },
                  )
                else ...[
                  TextFormField(
                    controller: _routineIdController,
                    autocorrect: false,
                    enableSuggestions: false,
                    decoration: InputDecoration(
                      labelText: 'Claude Routine Trigger ID',
                      hintText: 'trig_01...',
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                    ),
                    validator: (value) {
                      if ((value?.trim() ?? '').isEmpty) {
                        return 'Enter the routine trigger ID';
                      }
                      return null;
                    },
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _routineTokenController,
                    obscureText: _obscureSecret,
                    autocorrect: false,
                    enableSuggestions: false,
                    decoration: InputDecoration(
                      labelText: 'Routine Bearer Token',
                      hintText: 'sk-ant-oat01-...',
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                      suffixIcon: IconButton(
                        icon: Icon(
                          _obscureSecret
                              ? Icons.visibility
                              : Icons.visibility_off,
                        ),
                        onPressed: () =>
                            setState(() => _obscureSecret = !_obscureSecret),
                      ),
                    ),
                    validator: (value) {
                      if ((value?.trim() ?? '').isEmpty) {
                        return 'Enter the routine bearer token';
                      }
                      return null;
                    },
                  ),
                ],
                if (formState.errorMessage != null) ...[
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: Colors.red.withValues(alpha: 0.1),
                      borderRadius: BorderRadius.circular(8),
                      border:
                          Border.all(color: Colors.red.withValues(alpha: 0.3)),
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
                      : const Icon(Icons.lock_outline),
                  label: Text(
                    formState.isSubmitting
                        ? 'Validating & Saving...'
                        : (hasClaude
                            ? 'Update Claude Credential'
                            : 'Save & Connect Claude'),
                  ),
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(double.infinity, 48),
                  ),
                ),
                if (hasClaude) ...[
                  const SizedBox(height: 12),
                  TextButton.icon(
                    onPressed: formState.isSubmitting ? null : _disconnect,
                    icon: const Icon(Icons.link_off, color: Colors.red),
                    label: const Text(
                      'Disconnect Claude',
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
