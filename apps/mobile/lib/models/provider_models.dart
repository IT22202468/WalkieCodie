import '../providers/credentials_provider.dart';

class ProviderModelOption {
  final String id; // empty string '' means Auto / saved provider default
  final String label;

  const ProviderModelOption({
    required this.id,
    required this.label,
  });
}

const List<ProviderModelOption> _copilotCodingModels = [
  ProviderModelOption(id: '', label: 'Auto (Copilot Default)'),
  ProviderModelOption(id: 'gpt-5', label: 'GPT-5'),
  ProviderModelOption(id: 'claude-sonnet-4.5', label: 'Claude Sonnet 4.5'),
  ProviderModelOption(id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro'),
];

const List<ProviderModelOption> _copilotChatModels = [
  ProviderModelOption(id: '', label: 'Auto (GPT-4.1)'),
  ProviderModelOption(id: 'openai/gpt-4.1', label: 'OpenAI GPT-4.1'),
  ProviderModelOption(id: 'openai/gpt-4o-mini', label: 'OpenAI GPT-4o mini'),
  ProviderModelOption(id: 'openai/o4-mini', label: 'OpenAI o4-mini'),
  ProviderModelOption(id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet 4'),
];

const List<ProviderModelOption> _claudeModels = [
  ProviderModelOption(id: '', label: 'Auto (Saved Claude Default)'),
  ProviderModelOption(id: 'sonnet', label: 'Claude Sonnet (Latest)'),
  ProviderModelOption(id: 'opus', label: 'Claude Opus (Latest)'),
  ProviderModelOption(id: 'haiku', label: 'Claude Haiku (Latest)'),
  ProviderModelOption(id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6'),
  ProviderModelOption(id: 'claude-opus-4-6', label: 'Claude Opus 4.6'),
];

const List<ProviderModelOption> _geminiModels = [
  ProviderModelOption(id: '', label: 'Auto (Saved Gemini Default)'),
  ProviderModelOption(
    id: 'gemini-4-hydrogen-medium',
    label: 'Gemini 4 Hydrogen (Medium)',
  ),
  ProviderModelOption(
    id: 'gemini-4-hydrogen-high',
    label: 'Gemini 4 Hydrogen (High)',
  ),
  ProviderModelOption(
    id: 'gemini-4-hydrogen-xhigh',
    label: 'Gemini 4 Hydrogen (XHigh)',
  ),
  ProviderModelOption(
    id: 'gemini-4-hydrogen-low',
    label: 'Gemini 4 Hydrogen (Low)',
  ),
];

List<ProviderModelOption> codingModelsForProvider(String providerId) {
  switch (providerId) {
    case claudeRoutineProviderId:
      return _claudeModels;
    case geminiAntigravityProviderId:
      return _geminiModels;
    case githubCopilotProviderId:
    default:
      return _copilotCodingModels;
  }
}

List<ProviderModelOption> chatModelsForProvider(String? providerId) {
  switch (providerId) {
    case claudeRoutineProviderId:
      return _claudeModels;
    case geminiAntigravityProviderId:
      return _geminiModels;
    case githubCopilotProviderId:
      return _copilotChatModels;
    default:
      return const [
        ProviderModelOption(id: '', label: 'Auto (Connected Default)'),
      ];
  }
}

String providerDisplayName(String? providerId) {
  switch (providerId) {
    case geminiAntigravityProviderId:
      return 'Gemini';
    case claudeRoutineProviderId:
      return 'Claude';
    case githubCopilotProviderId:
      return 'Copilot';
    case 'local':
      return 'Codie Local';
    default:
      return providerId ?? 'Codie';
  }
}

String formatProviderModelBadge(String? providerId, String? model) {
  final name = providerDisplayName(providerId);
  if (model != null && model.trim().isNotEmpty) {
    return '$name • $model';
  }
  return name;
}
