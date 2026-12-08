import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/ui/app_messenger.dart';
import '../../providers/credentials_provider.dart';

enum _ClaudeAuthMode {
  routine,
  maxCli,
  apiKey,
}

class ConnectClaudeScreen extends ConsumerStatefulWidget {
  const ConnectClaudeScreen({super.key});

  @override
  ConsumerState<ConnectClaudeScreen> createState() =>
      _ConnectClaudeScreenState();
}

class _ConnectClaudeScreenState extends ConsumerState<ConnectClaudeScreen> {
  static const List<({String id, String label})> _cliModels = [
    (id: 'sonnet', label: 'Claude Sonnet (Latest)'),
    (id: 'opus', label: 'Claude Opus (Latest)'),
    (id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6'),
    (id: 'claude-opus-4-6', label: 'Claude Opus 4.6'),
  ];

  final TextEditingController _apiKeyController = TextEditingController();
  final TextEditingController _routineIdController = TextEditingController();
  final TextEditingController _routineTokenController = TextEditingController();
  final GlobalKey<FormState> _formKey = GlobalKey<FormState>();
  bool _obscureSecret = true;
  _ClaudeAuthMode _mode = _ClaudeAuthMode.routine;
  String _selectedCliModel = 'sonnet';

  @override
  void dispose() {
    _apiKeyController.dispose();
    _routineIdController.dispose();
    _routineTokenController.dispose();
    super.dispose();
  }

  Future<void> _openExternal(String url) async {
    final uri = Uri.parse(url);
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  Future<void> _submit() async {
    if (_mode != _ClaudeAuthMode.maxCli &&
        !(_formKey.currentState?.validate() ?? false)) {
      return;
    }

    final String secret;
    switch (_mode) {
      case _ClaudeAuthMode.routine:
        secret = jsonEncode({
          'routineId': _routineIdController.text.trim(),
          'token': _routineTokenController.text.trim(),
        });
      case _ClaudeAuthMode.maxCli:
        secret = jsonEncode({
          'mode': 'claude_cli',
          'model': _selectedCliModel,
        });
      case _ClaudeAuthMode.apiKey:
        secret = _apiKeyController.text.trim();
    }

    final ok = await ref
        .read(credentialActionsProvider.notifier)
        .saveClaudeCredential(secret);

    if (ok && mounted) {
      _apiKeyController.clear();
      _routineIdController.clear();
      _routineTokenController.clear();
      showAppSnackBar(
        context,
        _mode == _ClaudeAuthMode.maxCli
            ? 'Claude Max (CLI) enabled.'
            : 'Claude credential encrypted & saved.',
      );
      context.pop();
    }
  }

  Future<void> _disconnect() async {
    final ok = await ref
        .read(credentialActionsProvider.notifier)
        .disconnectClaudeCredential();

    if (ok && mounted) {
      showAppSnackBar(context, 'Disconnected Claude credential.');
    }
  }

  String _modeDescription(_ClaudeAuthMode mode) {
    switch (mode) {
      case _ClaudeAuthMode.routine:
        return 'Uses your Claude Max quota via a Claude Code Routine webhook (claude.ai/code/routines). Note: webhook routines are bound to a single repo config.';
      case _ClaudeAuthMode.maxCli:
        return 'Uses your Claude Max quota via local Claude Code CLI on your backend Mac — works on any repo, opens GitHub PRs, and supports multi-turn follow-ups. Requires running "claude auth login" once in terminal.';
      case _ClaudeAuthMode.apiKey:
        return 'Uses Anthropic Console Managed Agents pay-per-token API credits for cloud sandbox sessions across any repository.';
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
                  Text(
                    _modeDescription(_mode),
                    style: const TextStyle(color: Colors.grey),
                  ),
                  const SizedBox(height: 12),
                  if (_mode == _ClaudeAuthMode.routine)
                    OutlinedButton.icon(
                      onPressed: () =>
                          _openExternal('https://claude.ai/code/routines'),
                      icon: const Icon(Icons.open_in_new, size: 18),
                      label: const Text('Open Claude Routines (Max)'),
                    )
                  else if (_mode == _ClaudeAuthMode.apiKey)
                    OutlinedButton.icon(
                      onPressed: () =>
                          _openExternal('https://console.anthropic.com/settings/keys'),
                      icon: const Icon(Icons.open_in_new, size: 18),
                      label: const Text('Get Anthropic API Key'),
                    )
                  else
                    const Text(
                      'Terminal login check: backend verifies "claude auth status" automatically on save.',
                      style: TextStyle(fontSize: 12.5, color: Colors.grey),
                    ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          SegmentedButton<_ClaudeAuthMode>(
            showSelectedIcon: false,
            segments: const [
              ButtonSegment<_ClaudeAuthMode>(
                value: _ClaudeAuthMode.routine,
                icon: Icon(Icons.webhook, size: 16),
                label: Text('Routine'),
              ),
              ButtonSegment<_ClaudeAuthMode>(
                value: _ClaudeAuthMode.maxCli,
                icon: Icon(Icons.terminal, size: 16),
                label: Text('Max CLI'),
              ),
              ButtonSegment<_ClaudeAuthMode>(
                value: _ClaudeAuthMode.apiKey,
                icon: Icon(Icons.vpn_key_outlined, size: 16),
                label: Text('API Key'),
              ),
            ],
            selected: {_mode},
            onSelectionChanged: formState.isSubmitting
                ? null
                : (selection) {
                    setState(() => _mode = selection.first);
                  },
          ),
          const SizedBox(height: 16),
          Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (_mode == _ClaudeAuthMode.apiKey)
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
                else if (_mode == _ClaudeAuthMode.routine) ...[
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
                ] else
                  DropdownButtonFormField<String>(
                    initialValue: _selectedCliModel,
                    isExpanded: true,
                    decoration: InputDecoration(
                      labelText: 'Claude Max CLI Model',
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                    ),
                    items: _cliModels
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
                              setState(() => _selectedCliModel = val);
                            }
                          },
                  ),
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
                        : (_mode == _ClaudeAuthMode.maxCli
                            ? 'Enable Claude Max (CLI)'
                            : (hasClaude
                                ? 'Update Claude Credential'
                                : 'Save & Connect Claude')),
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
