import 'package:flutter/material.dart';

class RailGuardColors {
  static const Color navy = Color(0xFF0B2545);
  static const Color paper = Color(0xFFF5F7FA);
  static const Color surface = Color(0xFFFFFFFF);
  static const Color ink = Color(0xFF14202E);
  static const Color mutedInk = Color(0xFF4F5D6B);
  static const Color border = Color(0xFFD5DCE4);
  static const Color signalRed = Color(0xFFB3261E);
  static const Color signalGreen = Color(0xFF1B6E43);
  static const Color signalAmber = Color(0xFFF2A900);
}

class RailGuardTheme {
  static const TextStyle monoStyle = TextStyle(
    fontFamily: 'IBM Plex Mono',
    fontFamilyFallback: ['monospace'],
    color: RailGuardColors.ink,
    fontFeatures: [FontFeature.tabularFigures()],
  );

  static ThemeData build() {
    const colorScheme = ColorScheme.light(
      primary: RailGuardColors.navy,
      onPrimary: Colors.white,
      secondary: RailGuardColors.signalAmber,
      onSecondary: RailGuardColors.ink,
      error: RailGuardColors.signalRed,
      onError: Colors.white,
      surface: RailGuardColors.surface,
      onSurface: RailGuardColors.ink,
    );

    return ThemeData(
      useMaterial3: true,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: RailGuardColors.paper,
      fontFamily: 'IBM Plex Sans',
      fontFamilyFallback: const ['sans-serif'],
      appBarTheme: const AppBarTheme(
        backgroundColor: RailGuardColors.navy,
        foregroundColor: Colors.white,
        elevation: 0,
        centerTitle: false,
      ),
      cardTheme: CardTheme(
        color: RailGuardColors.surface,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(6),
          side: const BorderSide(color: RailGuardColors.border),
        ),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: RailGuardColors.navy,
          foregroundColor: Colors.white,
          minimumSize: const Size(48, 48),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
          textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: RailGuardColors.navy,
          minimumSize: const Size(48, 48),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          side: const BorderSide(color: RailGuardColors.navy),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
          textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: RailGuardColors.navy,
          minimumSize: const Size(48, 48),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: RailGuardColors.surface,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(6),
          borderSide: const BorderSide(color: RailGuardColors.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(6),
          borderSide: const BorderSide(color: RailGuardColors.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(6),
          borderSide: const BorderSide(color: RailGuardColors.navy, width: 2),
        ),
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 12, vertical: 14),
      ),
      bottomNavigationBarTheme: const BottomNavigationBarThemeData(
        backgroundColor: RailGuardColors.surface,
        selectedItemColor: RailGuardColors.navy,
        unselectedItemColor: RailGuardColors.mutedInk,
        type: BottomNavigationBarType.fixed,
      ),
    );
  }
}

String formatSyncAge(DateTime? timestamp) {
  if (timestamp == null) return 'Never synced';
  final diff = DateTime.now().toUtc().difference(timestamp.toUtc());
  return formatDurationAge(diff);
}

String formatDurationAge(Duration? diff) {
  if (diff == null) return 'Unavailable';
  if (diff.inSeconds < 60) return 'Just now';
  if (diff.inMinutes < 60) return '${diff.inMinutes}m ago';
  if (diff.inHours < 24) {
    final mins = diff.inMinutes % 60;
    return mins > 0 ? '${diff.inHours}h ${mins}m ago' : '${diff.inHours}h ago';
  }
  return '${diff.inDays}d ${diff.inHours % 24}h ago';
}
