import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import '../../core/theme/app_theme.dart';
import '../../core/ui/app_messenger.dart';
import '../../providers/credentials_provider.dart';
import '../../widgets/provider_icon.dart';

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
    final config = jsonEncode({'model': _selectedModel});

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
      showAppSnackBar(context, 'Disabled Gemini (Antigravity CLI).');
    }
  }

  @override
  Widget build(BuildContext context) {
    final formState = ref.watch(credentialActionsProvider);
    final hasGemini = ref.watch(hasGeminiCredentialProvider);
    final colorScheme = Theme.of(context).colorScheme;

    return Scaffold(
      appBar: AppBar(title: const Text('Connect Gemini (AI Pro)')),
      body: ListView(
        padding: const EdgeInsets.all(AppSpacing.base),
        children: [
          // ---- Provider identity header ----
          Center(
            child: Padding(
              padding: const EdgeInsets.only(bottom: AppSpacing.base),
              child: ProviderIcon(
                provider: geminiAntigravityProviderId,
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
                        PhosphorIcons.diamond(),
                        color: AppColors.geminiPurple,
                      ),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(
                        child: Text(
                          'Uses Your Google AI Pro Account',
                          style: context.cardTitle,
                        ),
                      ),
                      if (hasGemini)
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
                  Text(
                    'WalkieCodie runs coding tasks via the Antigravity CLI (agy) on your backend machine using your Google AI Pro quota — no extra Gemini API billing required.',
                    style: context.bodyMuted,
                  ),
                  const SizedBox(height: AppSpacing.md),
                  Text(
                    'How it works:',
                    style: TextStyle(
                      fontWeight: FontWeight.w600,
                      color: colorScheme.onSurface,
                    ),
                  ),
                  const SizedBox(height: 6),
                  ...const [
                    'Clones your selected GitHub repo cleanly',
                    'Runs agy non-interactively with your AI Pro plan',
                    'Pushes commits & opens a GitHub PR for review',
                  ].map(
                    (s) => Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '• ',
                            style: TextStyle(color: AppColors.geminiPurple),
                          ),
                          Expanded(child: Text(s)),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: AppSpacing.base),

          // ---- Model picker ----
          Card(
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.base),
              child: DropdownButtonFormField<String>(
                initialValue: _selectedModel,
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'Antigravity Gemini Model',
                ),
                items: _models
                    .map(
                      (m) => DropdownMenuItem<String>(
                        value: m.id,
                        child: Text(m.label, overflow: TextOverflow.ellipsis),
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
            ),
          ),

          // ---- Error banner ----
          if (formState.errorMessage != null) ...[
            const SizedBox(height: AppSpacing.md),
            _ErrorBanner(message: formState.errorMessage!),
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
                : PhosphorIcon(PhosphorIcons.lightning()),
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

          // ---- Disconnect ----
          if (hasGemini) ...[
            const SizedBox(height: AppSpacing.md),
            TextButton.icon(
              onPressed: formState.isSubmitting ? null : _disconnect,
              icon: PhosphorIcon(PhosphorIcons.linkBreak(), color: AppColors.error),
              label: Text(
                'Disable Gemini (Antigravity)',
                style: TextStyle(color: AppColors.error),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _ErrorBanner extends StatelessWidget {
  final String message;

  const _ErrorBanner({required this.message});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: AppColors.error.withValues(alpha: 0.1),
        borderRadius: BorderRadius.circular(AppRadius.sm),
        border: Border.all(color: AppColors.error.withValues(alpha: 0.3)),
      ),
      child: Text(
        message,
        style: TextStyle(color: AppColors.error, fontSize: 13),
      ),
    );
  }
}
