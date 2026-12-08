class ProviderModelOption {
  final String id;
  final String label;

  const ProviderModelOption({
    required this.id,
    required this.label,
  });
}

class TaskEffortOption {
  final String id;
  final String label;
  final String subtitle;

  const TaskEffortOption({
    required this.id,
    required this.label,
    required this.subtitle,
  });
}

const List<TaskEffortOption> taskEffortOptions = [
  TaskEffortOption(
    id: 'low',
    label: 'Quick',
    subtitle: 'Light model & low reasoning for fast fixes or questions',
  ),
  TaskEffortOption(
    id: 'medium',
    label: 'Standard',
    subtitle: 'Balanced speed and coding quality',
  ),
  TaskEffortOption(
    id: 'high',
    label: 'Deep',
    subtitle: 'Heavy model & deeper reasoning for complex refactors',
  ),
];

const List<ProviderModelOption> _copilotCodingModels = [
  ProviderModelOption(id: '', label: 'Auto (Tier default)'),
  ProviderModelOption(id: 'gpt-5', label: 'GPT-5'),
  ProviderModelOption(id: 'claude-sonnet-4.5', label: 'Claude Sonnet 4.5'),
  ProviderModelOption(id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro'),
];

const List<ProviderModelOption> _claudeModels = [
  ProviderModelOption(id: '', label: 'Auto (Tier default)'),
  ProviderModelOption(id: 'haiku', label: 'Claude Haiku (Fast / Light)'),
  ProviderModelOption(id: 'sonnet', label: 'Claude Sonnet (Balanced)'),
  ProviderModelOption(id: 'opus', label: 'Claude Opus (Deep)'),
  ProviderModelOption(id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6'),
  ProviderModelOption(id: 'claude-opus-4-6', label: 'Claude Opus 4.6'),
];

const List<ProviderModelOption> _geminiModels = [
  ProviderModelOption(id: '', label: 'Auto (Tier default)'),
  ProviderModelOption(id: 'gemini-4-hydrogen-low', label: 'Gemini 4 Hydrogen Low'),
  ProviderModelOption(id: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen Medium'),
  ProviderModelOption(id: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen High'),
  ProviderModelOption(id: 'gemini-4-hydrogen-xhigh', label: 'Gemini 4 Hydrogen X-High'),
];

List<ProviderModelOption> modelsForProvider(String providerId) {
  switch (providerId) {
    case 'claude_routine':
      return _claudeModels;
    case 'gemini_antigravity':
      return _geminiModels;
    case 'github_copilot':
    default:
      return _copilotCodingModels;
  }
}
