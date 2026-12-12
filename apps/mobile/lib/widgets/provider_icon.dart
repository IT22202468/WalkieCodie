import 'package:flutter/material.dart';
import 'package:phosphor_flutter/phosphor_flutter.dart';
import '../providers/credentials_provider.dart';

/// A branded icon widget for each AI provider.
///
/// Renders a small rounded-square badge with a coloured background and a
/// Phosphor icon — consistent with the rest of the app's icon language.
class ProviderIcon extends StatelessWidget {
  final String provider;
  final double size;

  const ProviderIcon({super.key, required this.provider, this.size = 40});

  @override
  Widget build(BuildContext context) {
    final (icon, bg) = switch (provider) {
      claudeRoutineProviderId => (PhosphorIcons.sparkle(), const Color(0xFFD97706)),
      geminiAntigravityProviderId => (PhosphorIcons.diamond(), const Color(0xFF7C3AED)),
      _ => (PhosphorIcons.code(), const Color(0xFF24292E)),
    };

    final radius = size * 0.25;
    final iconSize = size * 0.55;

    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(radius),
      ),
      child: Center(
        child: PhosphorIcon(icon, color: Colors.white, size: iconSize),
      ),
    );
  }
}
