import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/theme/app_theme.dart';
import '../../core/ui/app_messenger.dart';
import '../../providers/credentials_provider.dart';
import '../../widgets/provider_icon.dart';

enum _ClaudeAuthMode { routine, maxCli, apiKey }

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
        secret = jsonEncode({'mode': 'claude_cli', 'model': _selectedCliModel});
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
    final colorScheme = Theme.of(context).colorScheme;

    return Scaffold(
      appBar: AppBar(title: const Text('Connect Claude Code')),
      body: ListView(
        padding: const EdgeInsets.all(AppSpacing.base),
        children: [
          // ---- Provider identity header ----
          Center(
            child: Padding(
              padding: const EdgeInsets.only(bottom: AppSpacing.base),
              child: ProviderIcon(
                provider: claudeRoutineProviderId,
                size: 64,
              ),
            ),
          ),

          // ---- Info card ----
          Card(
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.base),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      PhosphorIcon(
                        PhosphorIcons.sparkle(),
                        color: AppColors.claudeAmber,
                      ),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(
                        child: Text(
                          'Run Tasks with Claude Code',
                          style: context.cardTitle,
                        ),
                      ),
                      if (hasClaude)
                        Chip(
                          label: const Text('Connected'),
                          backgroundColor: AppColors.success.withValues(
                            alpha: 0.15,
                          ),
                          labelStyle: TextStyle(
                            color: AppColors.success,
                            fontWeight: FontWeight.w600,
                            fontSize: 12,
                          ),
                          side: BorderSide.none,
                        ),
                    ],
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  Text(_modeDescription(_mode), style: context.bodyMuted),
                  const SizedBox(height: AppSpacing.md),
                  if (_mode == _ClaudeAuthMode.routine)
                    OutlinedButton.icon(
                      onPressed: () =>
                          _openExternal('https://claude.ai/code/routines'),
                      icon: PhosphorIcon(PhosphorIcons.arrowSquareOut(), size: 18),
                      label: const Text('Open Claude Routines (Max)'),
                    )
                  else if (_mode == _ClaudeAuthMode.apiKey)
                    OutlinedButton.icon(
                      onPressed: () => _openExternal(
                        'https://console.anthropic.com/settings/keys',
                      ),
                      icon: PhosphorIcon(PhosphorIcons.arrowSquareOut(), size: 18),
                      label: const Text('Get Anthropic API Key'),
                    )
                  else
                    Text(
                      'Terminal login check: backend verifies "claude auth status" automatically on save.',
                      style: TextStyle(
                        fontSize: 12.5,
                        color: colorScheme.onSurface.withValues(alpha: 0.5),
                      ),
                    ),
                ],
              ),
            ),
          ),
          const SizedBox(height: AppSpacing.base),

          // ---- Mode selector ----
          SegmentedButton<_ClaudeAuthMode>(
            showSelectedIcon: false,
            segments: [
              ButtonSegment<_ClaudeAuthMode>(
                value: _ClaudeAuthMode.routine,
                icon: PhosphorIcon(PhosphorIcons.webhooksLogo(), size: 16),
                label: const Text('Routine'),
              ),
              ButtonSegment<_ClaudeAuthMode>(
                value: _ClaudeAuthMode.maxCli,
                icon: PhosphorIcon(PhosphorIcons.terminal(), size: 16),
                label: const Text('Max CLI'),
              ),
              ButtonSegment<_ClaudeAuthMode>(
                value: _ClaudeAuthMode.apiKey,
                icon: PhosphorIcon(PhosphorIcons.key(), size: 16),
                label: const Text('API Key'),
              ),
            ],
            selected: {_mode},
            onSelectionChanged: formState.isSubmitting
                ? null
                : (selection) {
                    setState(() => _mode = selection.first);
                  },
          ),
          const SizedBox(height: AppSpacing.base),

          // ---- Form fields ----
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
                      suffixIcon: IconButton(
                        icon: PhosphorIcon(
                          _obscureSecret
                              ? PhosphorIcons.eye()
                              : PhosphorIcons.eyeSlash(),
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
                    decoration: const InputDecoration(
                      labelText: 'Claude Routine Trigger ID',
                      hintText: 'trig_01...',
                    ),
                    validator: (value) {
                      if ((value?.trim() ?? '').isEmpty) {
                        return 'Enter the routine trigger ID';
                      }
                      return null;
                    },
                  ),
                  const SizedBox(height: AppSpacing.md),
                  TextFormField(
                    controller: _routineTokenController,
                    obscureText: _obscureSecret,
                    autocorrect: false,
                    enableSuggestions: false,
                    decoration: InputDecoration(
                      labelText: 'Routine Bearer Token',
                      hintText: 'sk-ant-oat01-...',
                      suffixIcon: IconButton(
                        icon: PhosphorIcon(
                          _obscureSecret
                              ? PhosphorIcons.eye()
                              : PhosphorIcons.eyeSlash(),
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
                    decoration: const InputDecoration(
                      labelText: 'Claude Max CLI Model',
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

                // ---- Error ----
                if (formState.errorMessage != null) ...[
                  const SizedBox(height: AppSpacing.md),
                  Container(
                    padding: const EdgeInsets.all(AppSpacing.md),
                    decoration: BoxDecoration(
                      color: AppColors.error.withValues(alpha: 0.1),
                      borderRadius: BorderRadius.circular(AppRadius.sm),
                      border: Border.all(
                        color: AppColors.error.withValues(alpha: 0.3),
                      ),
                    ),
                    child: Text(
                      formState.errorMessage!,
                      style: TextStyle(color: AppColors.error, fontSize: 13),
                    ),
                  ),
                ],
                const SizedBox(height: AppSpacing.base),

                // ---- Submit ----
                FilledButton.icon(
                  onPressed: formState.isSubmitting ? null : _submit,
                  icon: formState.isSubmitting
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : PhosphorIcon(PhosphorIcons.lockKey()),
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

                // ---- Disconnect ----
                if (hasClaude) ...[
                  const SizedBox(height: AppSpacing.md),
                  TextButton.icon(
                    onPressed: formState.isSubmitting ? null : _disconnect,
                    icon: PhosphorIcon(PhosphorIcons.linkBreak(), color: AppColors.error),
                    label: Text(
                      'Disconnect Claude',
                      style: TextStyle(color: AppColors.error),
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
