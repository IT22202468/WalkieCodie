import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/theme/app_theme.dart';
import '../../core/ui/app_messenger.dart';
import '../../providers/credentials_provider.dart';
import '../../widgets/provider_icon.dart';

class ConnectCopilotScreen extends ConsumerStatefulWidget {
  const ConnectCopilotScreen({super.key});

  @override
  ConsumerState<ConnectCopilotScreen> createState() =>
      _ConnectCopilotScreenState();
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
    final uri = Uri.parse(
      'https://github.com/settings/personal-access-tokens/new',
    );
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
      showAppSnackBar(context, 'GitHub Copilot PAT encrypted & saved.');
      context.pop();
    }
  }

  Future<void> _disconnect() async {
    final ok = await ref
        .read(credentialActionsProvider.notifier)
        .disconnectCopilotPat();

    if (ok && mounted) {
      showAppSnackBar(context, 'Disconnected GitHub Copilot PAT.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final formState = ref.watch(credentialActionsProvider);
    final hasCopilot = ref.watch(hasCopilotCredentialProvider);
    final colorScheme = Theme.of(context).colorScheme;

    return Scaffold(
      appBar: AppBar(title: const Text('Connect GitHub Copilot')),
      body: ListView(
        padding: const EdgeInsets.all(AppSpacing.base),
        children: [
          // ---- Provider identity header ----
          Center(
            child: Padding(
              padding: const EdgeInsets.only(bottom: AppSpacing.base),
              child: ProviderIcon(
                provider: githubCopilotProviderId,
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
                      PhosphorIcon(PhosphorIcons.shieldCheck(), color: colorScheme.primary),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(
                        child: Text(
                          'Why a Fine-Grained PAT Is Needed',
                          style: context.cardTitle,
                        ),
                      ),
                      if (hasCopilot)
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
                    'GitHub Copilot coding agent tasks bill against your individual GitHub Copilot seat and require a user-scoped fine-grained Personal Access Token. Your token is encrypted at rest on the server and never sent back to the app.',
                    style: context.bodyMuted,
                  ),
                  const SizedBox(height: AppSpacing.md),
                  Text(
                    'Required Repository Permissions:',
                    style: TextStyle(
                      fontWeight: FontWeight.w600,
                      color: colorScheme.onSurface,
                    ),
                  ),
                  const SizedBox(height: 6),
                  ...const [
                    'Agent tasks — Read and write',
                    'Contents — Read and write',
                    'Pull requests — Read and write',
                    'Issues & Actions — Read and write',
                    'Metadata — Read',
                  ].map(
                    (s) => Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Container(
                            width: 6,
                            height: 6,
                            margin: const EdgeInsets.only(top: 6),
                            decoration: BoxDecoration(
                              color: colorScheme.primary,
                              shape: BoxShape.circle,
                            ),
                          ),
                          const SizedBox(width: 6),
                          Expanded(child: Text(s)),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  OutlinedButton.icon(
                    onPressed: _openGitHubPatPage,
                    icon: PhosphorIcon(PhosphorIcons.arrowSquareOut(), size: 18),
                    label: const Text('Create Fine-Grained PAT on GitHub'),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: AppSpacing.base),

          // ---- PAT form ----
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
                    suffixIcon: IconButton(
                      icon: PhosphorIcon(
                        _obscurePat
                            ? PhosphorIcons.eye()
                            : PhosphorIcons.eyeSlash(),
                      ),
                      onPressed: () =>
                          setState(() => _obscurePat = !_obscurePat),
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
                  onPressed: formState.isSubmitting ? null : _submitPat,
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
                        : (hasCopilot
                              ? 'Update Copilot PAT'
                              : 'Save & Connect Copilot'),
                  ),
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(double.infinity, 48),
                  ),
                ),

                // ---- Disconnect ----
                if (hasCopilot) ...[
                  const SizedBox(height: AppSpacing.md),
                  TextButton.icon(
                    onPressed: formState.isSubmitting ? null : _disconnect,
                    icon: PhosphorIcon(PhosphorIcons.linkBreak(), color: AppColors.error),
                    label: Text(
                      'Disconnect Copilot PAT',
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
