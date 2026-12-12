import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../models/task_model.dart';

// 0=empty  1=body  2=eye-cutout  3=chest-display  4=antenna-tip
const _kGrid = [
  [0, 0, 0, 0, 0, 0, 0, 4, 4, 0, 0, 0, 0, 0, 0, 0], // 0  antenna tip
  [0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0], // 1  antenna
  [0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0], // 2  head
  [0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0], // 3  head
  [0, 0, 1, 1, 2, 2, 1, 1, 1, 1, 2, 2, 1, 1, 0, 0], // 4  eyes
  [0, 0, 1, 1, 2, 2, 1, 1, 1, 1, 2, 2, 1, 1, 0, 0], // 5  eyes
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], // 6  arms
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], // 7  arms
  [0, 0, 1, 1, 3, 3, 3, 3, 3, 3, 3, 3, 1, 1, 0, 0], // 8  chest
  [0, 0, 1, 1, 3, 3, 3, 3, 3, 3, 3, 3, 1, 1, 0, 0], // 9  chest
  [0, 0, 1, 1, 3, 3, 3, 3, 3, 3, 3, 3, 1, 1, 0, 0], // 10 chest
  [0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0], // 11 body
  [0, 0, 1, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 0, 0], // 12 legs
  [0, 0, 1, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 0, 0], // 13 legs
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // 14 empty
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // 15 empty
];

enum CodieState {
  idle,
  queued,
  inProgress,
  awaitingReview,
  completed,
  failed,
  cancelled;

  static CodieState fromTaskStatus(TaskStatus status) => switch (status) {
        TaskStatus.queued => CodieState.queued,
        TaskStatus.inProgress => CodieState.inProgress,
        TaskStatus.awaitingReview => CodieState.awaitingReview,
        TaskStatus.completed => CodieState.completed,
        TaskStatus.failed || TaskStatus.timedOut => CodieState.failed,
        TaskStatus.cancelled => CodieState.cancelled,
      };
}

class CodieBot extends StatefulWidget {
  final CodieState state;
  final double size;

  const CodieBot({super.key, this.state = CodieState.idle, this.size = 80});

  @override
  State<CodieBot> createState() => _CodieBotState();
}

class _CodieBotState extends State<CodieBot> with SingleTickerProviderStateMixin {
  late AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(vsync: this, duration: _duration)..repeat();
  }

  @override
  void didUpdateWidget(CodieBot old) {
    super.didUpdateWidget(old);
    if (old.state != widget.state) {
      _ctrl.duration = _duration;
      _ctrl.repeat();
    }
  }

  Duration get _duration => switch (widget.state) {
        CodieState.idle => const Duration(milliseconds: 2000),
        CodieState.queued => const Duration(milliseconds: 900),
        CodieState.inProgress => const Duration(milliseconds: 500),
        CodieState.awaitingReview => const Duration(milliseconds: 1200),
        CodieState.completed => const Duration(milliseconds: 1600),
        CodieState.failed => const Duration(milliseconds: 280),
        CodieState.cancelled => const Duration(milliseconds: 3000),
      };

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _ctrl,
      builder: (context2, child2) {
        final dx = widget.state == CodieState.failed
            ? math.sin(_ctrl.value * math.pi * 6) * 4.0
            : 0.0;
        return Transform.translate(
          offset: Offset(dx, 0),
          child: CustomPaint(
            size: Size(widget.size, widget.size),
            painter: _CodiePainter(state: widget.state, t: _ctrl.value),
          ),
        );
      },
    );
  }
}

class _CodiePainter extends CustomPainter {
  final CodieState state;
  final double t;

  static const _teal = Color(0xFF00BCD4);
  static const _cols = 16;
  static const _rows = 16;

  const _CodiePainter({required this.state, required this.t});

  double get _base => state == CodieState.cancelled ? 0.3 : 1.0;

  Paint _px(double alpha) => Paint()
    ..color = _teal.withValues(alpha: (alpha * _base).clamp(0.0, 1.0))
    ..isAntiAlias = false;

  @override
  void paint(Canvas canvas, Size size) {
    final pw = size.width / _cols;
    final ph = size.height / _rows;

    final eyeBlinking = state == CodieState.queued && t > 0.85;
    final antGlow = _antennaGlow();

    for (int r = 0; r < _rows; r++) {
      for (int c = 0; c < _cols; c++) {
        final cell = _kGrid[r][c];
        if (cell == 0) continue;
        final rect = Rect.fromLTWH(c * pw, r * ph, pw, ph);
        switch (cell) {
          case 1:
            canvas.drawRect(rect, _px(1.0));
          case 2:
            if (eyeBlinking) canvas.drawRect(rect, _px(1.0));
          case 3:
            canvas.drawRect(rect, _px(0.12));
          case 4:
            canvas.drawRect(rect, _px(antGlow));
        }
      }
    }

    _drawChest(canvas, pw, ph);
  }

  double _antennaGlow() => switch (state) {
        CodieState.idle => 0.35 + t * 0.65,
        CodieState.queued => 0.3 + math.sin(t * math.pi * 2) * 0.4,
        CodieState.inProgress => t,
        CodieState.awaitingReview => 0.55 + t * 0.45,
        CodieState.completed => 1.0,
        CodieState.failed => 0.1 + t * 0.2,
        CodieState.cancelled => 0.2,
      };

  void _drawChest(Canvas canvas, double pw, double ph) {
    // Chest spans cols 4-11 (8px wide), rows 8-10 (3px tall)
    final ox = 4 * pw; // chest origin x
    final oy = 8 * ph; // chest origin y

    void px(int col, int row, double alpha) {
      if (col < 0 || col > 7 || row < 0 || row > 2) return;
      canvas.drawRect(
        Rect.fromLTWH(ox + col * pw, oy + row * ph, pw, ph),
        _px(alpha),
      );
    }

    switch (state) {
      case CodieState.idle:
        // Single centre pixel pulses
        px(3, 1, 0.3 + math.sin(t * math.pi * 2) * 0.5 + 0.5);

      case CodieState.queued:
        // Three dots sequence
        for (int i = 0; i < 3; i++) {
          final phase = (t + i / 3.0) % 1.0;
          px(1 + i * 3, 1, phase);
        }

      case CodieState.inProgress:
        // Bar scrolls left → right
        final pos = (t * 8).floor() % 8;
        for (int c = 0; c < 8; c++) {
          final a = c == pos
              ? 1.0
              : c == (pos - 1 + 8) % 8
                  ? 0.45
                  : 0.1;
          px(c, 1, a);
        }

      case CodieState.awaitingReview:
        // Two branches converge to one stem
        px(1, 0, 0.8);
        px(6, 0, 0.8);
        final mid = (1 + t * 1.5).round().clamp(1, 3);
        for (int c = 1; c <= mid; c++) { px(c, 1, 0.65); }
        for (int c = 6; c >= 8 - mid; c--) { px(c, 1, 0.65); }
        if (t > 0.6) px(3, 2, (t - 0.6) / 0.4);
        if (t > 0.6) px(4, 2, (t - 0.6) / 0.4);

      case CodieState.completed:
        // Checkmark pixels drawn progressively
        const check = [(1, 2), (2, 2), (3, 1), (4, 0), (5, 0), (6, 0)];
        final count = (t * check.length).ceil().clamp(0, check.length);
        for (int i = 0; i < count; i++) {
          px(check[i].$1, check[i].$2, 1.0);
        }

      case CodieState.failed:
        // X mark
        for (int i = 0; i < 3; i++) {
          px(1 + i, i, 0.55);
          px(5 - i, i, 0.55);
        }

      case CodieState.cancelled:
        // Dash
        for (int c = 1; c < 7; c++) { px(c, 1, 0.4); }
    }
  }

  @override
  bool shouldRepaint(_CodiePainter old) => old.t != t || old.state != state;
}
