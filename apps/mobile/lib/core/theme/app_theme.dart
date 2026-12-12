import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// WalkieCodie design system tokens.
///
/// Primary palette is teal (#00BCD4). SpaceGrotesk is used for the
/// logo/display text; DM Sans for all body/UI copy.
abstract final class AppColors {
  /// Primary brand teal — matches the CodieBot pixel art colour.
  static const teal = Color(0xFF00BCD4);
  static const tealDark = Color(0xFF0097A7);
  static const tealLight = Color(0xFF4DD0E1);

  /// Status semantics — kept intentionally muted to avoid visual noise.
  static const success = Color(0xFF26A69A);
  static const warning = Color(0xFFFFB300);
  static const error = Color(0xFFEF5350);

  /// Provider accent colours.
  static const claudeAmber = Color(0xFFD97706);
  static const geminiPurple = Color(0xFF7C3AED);
}

abstract final class AppSpacing {
  static const double xs = 4;
  static const double sm = 8;
  static const double md = 12;
  static const double base = 16;
  static const double lg = 20;
  static const double xl = 24;
  static const double xxl = 32;
}

abstract final class AppRadius {
  static const double sm = 8;
  static const double md = 12;
  static const double lg = 16;
  static const double pill = 999;
}

/// Shared [ThemeData] factory used by [MaterialApp.router].
abstract final class AppTheme {
  static ThemeData light() => _build(Brightness.light);
  static ThemeData dark() => _build(Brightness.dark);

  static ThemeData _build(Brightness brightness) {
    final colorScheme = ColorScheme.fromSeed(
      seedColor: AppColors.teal,
      brightness: brightness,
    );

    final base = ThemeData(
      useMaterial3: true,
      colorScheme: colorScheme,
      pageTransitionsTheme: const PageTransitionsTheme(
        builders: {
          TargetPlatform.android: FadeForwardsPageTransitionsBuilder(),
          TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
          TargetPlatform.macOS: CupertinoPageTransitionsBuilder(),
          TargetPlatform.linux: FadeForwardsPageTransitionsBuilder(),
          TargetPlatform.windows: FadeForwardsPageTransitionsBuilder(),
          TargetPlatform.fuchsia: FadeForwardsPageTransitionsBuilder(),
        },
      ),
    );

    final dmSansTextTheme = GoogleFonts.dmSansTextTheme(base.textTheme);

    return base.copyWith(
      textTheme: dmSansTextTheme.copyWith(
        // Display / logo usage — SpaceGrotesk
        displayLarge: GoogleFonts.spaceGrotesk(
          textStyle: dmSansTextTheme.displayLarge,
          fontWeight: FontWeight.w700,
        ),
        displayMedium: GoogleFonts.spaceGrotesk(
          textStyle: dmSansTextTheme.displayMedium,
          fontWeight: FontWeight.w700,
        ),
        displaySmall: GoogleFonts.spaceGrotesk(
          textStyle: dmSansTextTheme.displaySmall,
          fontWeight: FontWeight.w700,
        ),
        headlineLarge: GoogleFonts.spaceGrotesk(
          textStyle: dmSansTextTheme.headlineLarge,
          fontWeight: FontWeight.w700,
        ),
        headlineMedium: GoogleFonts.spaceGrotesk(
          textStyle: dmSansTextTheme.headlineMedium,
          fontWeight: FontWeight.w700,
        ),
        headlineSmall: GoogleFonts.spaceGrotesk(
          textStyle: dmSansTextTheme.headlineSmall,
          fontWeight: FontWeight.w700,
        ),
        titleLarge: GoogleFonts.spaceGrotesk(
          textStyle: dmSansTextTheme.titleLarge,
          fontWeight: FontWeight.w600,
        ),
        titleMedium: GoogleFonts.dmSans(
          textStyle: dmSansTextTheme.titleMedium,
          fontWeight: FontWeight.w600,
        ),
        titleSmall: GoogleFonts.dmSans(
          textStyle: dmSansTextTheme.titleSmall,
          fontWeight: FontWeight.w600,
        ),
        bodyLarge: GoogleFonts.dmSans(textStyle: dmSansTextTheme.bodyLarge),
        bodyMedium: GoogleFonts.dmSans(textStyle: dmSansTextTheme.bodyMedium),
        bodySmall: GoogleFonts.dmSans(textStyle: dmSansTextTheme.bodySmall),
        labelLarge: GoogleFonts.dmSans(
          textStyle: dmSansTextTheme.labelLarge,
          fontWeight: FontWeight.w600,
        ),
        labelMedium: GoogleFonts.dmSans(textStyle: dmSansTextTheme.labelMedium),
        labelSmall: GoogleFonts.dmSans(textStyle: dmSansTextTheme.labelSmall),
      ),
      appBarTheme: AppBarTheme(
        elevation: 0,
        scrolledUnderElevation: 1,
        centerTitle: false,
        titleTextStyle: GoogleFonts.spaceGrotesk(
          fontSize: 18,
          fontWeight: FontWeight.w600,
          color: colorScheme.onSurface,
        ),
      ),
      cardTheme: CardThemeData(
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.md),
          side: BorderSide(
            color: colorScheme.outlineVariant.withValues(alpha: 0.6),
          ),
        ),
        margin: EdgeInsets.zero,
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size(0, 48),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(AppRadius.md),
          ),
          textStyle: GoogleFonts.dmSans(
            fontWeight: FontWeight.w600,
            fontSize: 15,
          ),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(0, 44),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(AppRadius.md),
          ),
          textStyle: GoogleFonts.dmSans(
            fontWeight: FontWeight.w600,
            fontSize: 15,
          ),
        ),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          minimumSize: const Size(0, 48),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(AppRadius.md),
          ),
          textStyle: GoogleFonts.dmSans(
            fontWeight: FontWeight.w600,
            fontSize: 15,
          ),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: colorScheme.surfaceContainerLowest,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(AppRadius.md),
          borderSide: BorderSide(color: colorScheme.outline),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(AppRadius.md),
          borderSide: BorderSide(color: colorScheme.outlineVariant),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(AppRadius.md),
          borderSide: BorderSide(color: colorScheme.primary, width: 2),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(AppRadius.md),
          borderSide: BorderSide(color: colorScheme.error),
        ),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.base,
          vertical: AppSpacing.md,
        ),
      ),
      chipTheme: ChipThemeData(
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.sm),
        ),
        // Explicit colors so selected/unselected chip labels are always legible
        // in both light and dark modes regardless of seed-generated palette.
        selectedColor: AppColors.teal.withValues(alpha: 0.18),
        backgroundColor: colorScheme.surfaceContainerHighest,
        checkmarkColor: AppColors.teal,
        side: BorderSide(color: colorScheme.outlineVariant),
        labelStyle: GoogleFonts.dmSans(
          fontSize: 12,
          fontWeight: FontWeight.w500,
          color: colorScheme.onSurface,
        ),
      ),
      dividerTheme: const DividerThemeData(space: 0, thickness: 0.5),
      listTileTheme: const ListTileThemeData(
        contentPadding: EdgeInsets.symmetric(
          horizontal: AppSpacing.base,
          vertical: AppSpacing.xs,
        ),
      ),
    );
  }
}

/// Convenience extension so callers can do
/// `context.appTextTheme.logoDisplay` instead of hardcoding SpaceGrotesk.
extension AppTextStyles on BuildContext {
  /// App name / hero display — SpaceGrotesk Bold.
  TextStyle get logoDisplay => GoogleFonts.spaceGrotesk(
    fontSize: 32,
    fontWeight: FontWeight.w700,
    color: Theme.of(this).colorScheme.primary,
    letterSpacing: -0.5,
  );

  /// Section headers inside cards.
  TextStyle get cardTitle => GoogleFonts.dmSans(
    fontSize: 15,
    fontWeight: FontWeight.w600,
    color: Theme.of(this).colorScheme.onSurface,
  );

  /// Muted body copy.
  TextStyle get bodyMuted => GoogleFonts.dmSans(
    fontSize: 13,
    color: Theme.of(this).colorScheme.onSurface.withValues(alpha: 0.55),
  );
}
