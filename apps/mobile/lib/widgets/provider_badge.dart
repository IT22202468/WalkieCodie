import 'package:flutter/material.dart';
import '../providers/credentials_provider.dart';

class ProviderBadge extends StatelessWidget {
  final String provider;
  final bool compact;

  const ProviderBadge({
    super.key,
    required this.provider,
    this.compact = false,
  });

  (String label, IconData icon, Color color) _styleFor(String id) {
    switch (id) {
      case claudeRoutineProviderId:
        return ('Claude', Icons.auto_awesome, const Color(0xFFD97706));
      case geminiAntigravityProviderId:
        return ('Gemini', Icons.diamond_outlined, const Color(0xFF7C3AED));
      case githubCopilotProviderId:
      default:
        return ('Copilot', Icons.code, Colors.blueAccent);
    }
  }

  @override
  Widget build(BuildContext context) {
    final (label, icon, color) = _styleFor(provider);

    return Container(
      padding: EdgeInsets.symmetric(
        horizontal: compact ? 8 : 10,
        vertical: compact ? 3 : 5,
      ),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: compact ? 12 : 14, color: color),
          const SizedBox(width: 4),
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
