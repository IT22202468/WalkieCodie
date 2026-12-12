import 'package:flutter/material.dart';
import '../providers/credentials_provider.dart';
import 'provider_icon.dart';

/// A compact badge chip showing the provider name with its branded icon.
class ProviderBadge extends StatelessWidget {
  final String provider;
  final bool compact;

  const ProviderBadge({
    super.key,
    required this.provider,
    this.compact = false,
  });

  (String label, Color color) _styleFor(String id) {
    switch (id) {
      case claudeRoutineProviderId:
        return ('Claude', const Color(0xFFE05A2B));
      case geminiAntigravityProviderId:
        return ('Gemini', const Color(0xFF4285F4));
      case githubCopilotProviderId:
      default:
        return ('Copilot', const Color(0xFF24292E));
    }
  }

  @override
  Widget build(BuildContext context) {
    final (label, color) = _styleFor(provider);
    final iconSize = compact ? 14.0 : 16.0;

    return Container(
      padding: EdgeInsets.symmetric(
        horizontal: compact ? 8 : 10,
        vertical: compact ? 3 : 5,
      ),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: color.withValues(alpha: 0.30)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          ProviderIcon(provider: provider, size: iconSize),
          const SizedBox(width: 5),
          Text(
            label,
            style: TextStyle(
              fontSize: compact ? 11 : 12,
              fontWeight: FontWeight.w600,
              color: color,
            ),
          ),
        ],
      ),
    );
  }
}
