import 'package:flutter/material.dart';
import '../providers/credentials_provider.dart';

/// A branded icon widget for each AI provider.
///
/// Renders a rounded-square badge with a distinctive gradient and symbol for
/// each of the three supported providers. Uses [CustomPainter] for the
/// background gradient and a [Text]/[Icon] overlay for the foreground glyph —
/// no image assets required.
class ProviderIcon extends StatelessWidget {
  final String provider;
  final double size;

  const ProviderIcon({super.key, required this.provider, this.size = 40});

  @override
  Widget build(BuildContext context) {
    switch (provider) {
      case claudeRoutineProviderId:
        return _ClaudeIcon(size: size);
      case geminiAntigravityProviderId:
        return _GeminiIcon(size: size);
      case githubCopilotProviderId:
      default:
        return _CopilotIcon(size: size);
    }
  }
}

// ---------------------------------------------------------------------------
// Claude — warm coral/orange gradient + sparkle glyph
// ---------------------------------------------------------------------------

class _ClaudeIcon extends StatelessWidget {
  final double size;

  const _ClaudeIcon({required this.size});

  @override
  Widget build(BuildContext context) {
    final radius = size * 0.25;
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(
        painter: _GradientRoundedPainter(
          begin: const Color(0xFFE8683A),
          end: const Color(0xFFE05A2B),
          radius: radius,
        ),
        child: Center(
          child: Text(
            '✦', // ✦ four-pointed star
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: size * 0.44,
              height: 1,
              color: Colors.white,
              fontWeight: FontWeight.bold,
            ),
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Gemini — blue gradient + diamond glyph
// ---------------------------------------------------------------------------

class _GeminiIcon extends StatelessWidget {
  final double size;

  const _GeminiIcon({required this.size});

  @override
  Widget build(BuildContext context) {
    final radius = size * 0.25;
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(
        painter: _GradientRoundedPainter(
          begin: const Color(0xFF4285F4),
          end: const Color(0xFF34A8EB),
          radius: radius,
        ),
        child: Center(
          child: Text(
            '◇', // ◇ white diamond
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: size * 0.44,
              height: 1,
              color: Colors.white,
              fontWeight: FontWeight.bold,
            ),
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// GitHub Copilot — dark background + circle-with-dot glyph
// ---------------------------------------------------------------------------

class _CopilotIcon extends StatelessWidget {
  final double size;

  const _CopilotIcon({required this.size});

  @override
  Widget build(BuildContext context) {
    final radius = size * 0.25;
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(
        painter: _SolidRoundedPainter(
          color: const Color(0xFF24292E),
          radius: radius,
        ),
        child: Center(
          child: CustomPaint(
            size: Size(size * 0.52, size * 0.52),
            painter: _CopilotGlyphPainter(),
          ),
        ),
      ),
    );
  }
}

/// Paints the GitHub Copilot-inspired octocat-circle glyph.
/// A thin white circle with a small filled dot in the center.
class _CopilotGlyphPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = Colors.white
      ..style = PaintingStyle.stroke
      ..strokeWidth = size.width * 0.1;

    final center = Offset(size.width / 2, size.height / 2);
    final outerRadius = size.width * 0.44;
    canvas.drawCircle(center, outerRadius, paint);

    // Inner filled dot
    final dotPaint = Paint()
      ..color = Colors.white
      ..style = PaintingStyle.fill;
    canvas.drawCircle(center, size.width * 0.14, dotPaint);
  }

  @override
  bool shouldRepaint(_CopilotGlyphPainter oldDelegate) => false;
}

// ---------------------------------------------------------------------------
// Shared painter helpers
// ---------------------------------------------------------------------------

/// Paints a rounded rectangle with a linear gradient from [begin] to [end].
class _GradientRoundedPainter extends CustomPainter {
  final Color begin;
  final Color end;
  final double radius;

  const _GradientRoundedPainter({
    required this.begin,
    required this.end,
    required this.radius,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Rect.fromLTWH(0, 0, size.width, size.height);
    final rRect = RRect.fromRectAndRadius(rect, Radius.circular(radius));
    final paint = Paint()
      ..shader = LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [begin, end],
      ).createShader(rect);
    canvas.drawRRect(rRect, paint);
  }

  @override
  bool shouldRepaint(_GradientRoundedPainter old) =>
      old.begin != begin || old.end != end || old.radius != radius;
}

/// Paints a solid-color rounded rectangle.
class _SolidRoundedPainter extends CustomPainter {
  final Color color;
  final double radius;

  const _SolidRoundedPainter({required this.color, required this.radius});

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Rect.fromLTWH(0, 0, size.width, size.height);
    final rRect = RRect.fromRectAndRadius(rect, Radius.circular(radius));
    final paint = Paint()..color = color;
    canvas.drawRRect(rRect, paint);
  }

  @override
  bool shouldRepaint(_SolidRoundedPainter old) =>
      old.color != color || old.radius != radius;
}
