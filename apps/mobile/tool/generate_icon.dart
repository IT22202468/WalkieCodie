// ignore_for_file: avoid_print
/// Generates app_icon.png and app_icon_foreground.png from the CodieBot grid,
/// and widget bot state images for the Android home screen widget.
///
/// Run from the mobile package root:
///   dart run tool/generate_icon.dart
///
/// Then generate launcher icons:
///   dart run flutter_launcher_icons
library;

import 'dart:io';
import 'dart:typed_data';

// CodieBot 16×16 pixel grid — mirrored from lib/widgets/codie_bot.dart.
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

// RGBA color definitions
const _tealR = 0x00, _tealG = 0xBC, _tealB = 0xD4, _tealA = 0xFF;
const _whiteR = 0xFF, _whiteG = 0xFF, _whiteB = 0xFF, _whiteA = 0xFF;
// Lighter teal for the chest display panel
const _chestR = 0x80, _chestG = 0xDE, _chestB = 0xEA, _chestA = 0xFF;

void main() {
  print('Generating CodieBot app icons...');

  final outDir = Directory('assets/icon');
  if (!outDir.existsSync()) outDir.createSync(recursive: true);

  _writeIcon(
    path: 'assets/icon/app_icon.png',
    bgR: _tealR,
    bgG: _tealG,
    bgB: _tealB,
    bgA: _tealA,
    transparent: false,
  );
  print('  assets/icon/app_icon.png (1024x1024)');

  _writeIcon(
    path: 'assets/icon/app_icon_foreground.png',
    bgR: 0,
    bgG: 0,
    bgB: 0,
    bgA: 0,
    transparent: true,
  );
  print('  assets/icon/app_icon_foreground.png (1024x1024, transparent bg)');

  print('Done. Run: dart run flutter_launcher_icons');

  // ----------------------------------------------------------------
  // Widget bot images
  // ----------------------------------------------------------------
  print('\nGenerating widget bot images...');

  final drawableDir = Directory('android/app/src/main/res/drawable');
  if (!drawableDir.existsSync()) drawableDir.createSync(recursive: true);

  // Static state images
  _writeWidgetBot(
    path: 'android/app/src/main/res/drawable/codie_idle.png',
    chestMode: _ChestMode.idle,
    antennaAlpha: 0xFF,
  );
  print('  codie_idle.png');

  _writeWidgetBot(
    path: 'android/app/src/main/res/drawable/codie_working.png',
    chestMode: _ChestMode.working,
    antennaAlpha: 0xFF,
  );
  print('  codie_working.png');

  _writeWidgetBot(
    path: 'android/app/src/main/res/drawable/codie_review.png',
    chestMode: _ChestMode.review,
    antennaAlpha: 0xFF,
  );
  print('  codie_review.png');

  _writeWidgetBot(
    path: 'android/app/src/main/res/drawable/codie_done.png',
    chestMode: _ChestMode.done,
    antennaAlpha: 0xFF,
  );
  print('  codie_done.png');

  _writeWidgetBot(
    path: 'android/app/src/main/res/drawable/codie_failed.png',
    chestMode: _ChestMode.failed,
    antennaAlpha: 0xFF,
  );
  print('  codie_failed.png');

  // Animation frames for idle pulsing antenna
  _writeWidgetBot(
    path: 'android/app/src/main/res/drawable/codie_idle_f0.png',
    chestMode: _ChestMode.idle,
    antennaAlpha: 0x55, // dim
  );
  print('  codie_idle_f0.png (antenna dim)');

  _writeWidgetBot(
    path: 'android/app/src/main/res/drawable/codie_idle_f1.png',
    chestMode: _ChestMode.idle,
    antennaAlpha: 0xAA, // medium
  );
  print('  codie_idle_f1.png (antenna medium)');

  _writeWidgetBot(
    path: 'android/app/src/main/res/drawable/codie_idle_f2.png',
    chestMode: _ChestMode.idle,
    antennaAlpha: 0xFF, // bright
  );
  print('  codie_idle_f2.png (antenna bright)');

  print('\nAll widget images done.');
}

/// Chest display mode for the widget bot images.
enum _ChestMode { idle, working, review, done, failed }

/// Renders a 200×200 widget bot image with:
/// - transparent background
/// - white body pixels
/// - chest overlay based on [chestMode]
/// - antenna tip at [antennaAlpha]
void _writeWidgetBot({
  required String path,
  required _ChestMode chestMode,
  required int antennaAlpha,
}) {
  const canvasSize = 200;
  const gridSize = 16;
  const botPx = 160; // 160px for the 16-cell grid → 10px per cell
  const cellSize = botPx ~/ gridSize; // 10px
  const offsetX = (canvasSize - botPx) ~/ 2; // 20px padding
  const offsetY = (canvasSize - botPx) ~/ 2; // 20px padding

  // Allocate RGBA pixel buffer — all transparent
  final pixels = Uint8List(canvasSize * canvasSize * 4);

  // Draw base grid cells
  for (var row = 0; row < gridSize; row++) {
    for (var col = 0; col < gridSize; col++) {
      final cell = _kGrid[row][col];
      if (cell == 0 || cell == 2) continue; // transparent

      int r, g, b, a;
      switch (cell) {
        case 1: // body — white
          r = _whiteR; g = _whiteG; b = _whiteB; a = _whiteA;
        case 3: // chest display — slightly dimmer white (60% opacity)
          r = _whiteR; g = _whiteG; b = _whiteB; a = 0x99;
        case 4: // antenna tip — white at given alpha
          r = _whiteR; g = _whiteG; b = _whiteB; a = antennaAlpha;
        default:
          continue;
      }

      final startX = offsetX + col * cellSize;
      final startY = offsetY + row * cellSize;
      _fillRect(pixels, canvasSize, startX, startY, cellSize, cellSize, r, g, b, a);
    }
  }

  // Chest area: rows 8-10, cols 4-11 (8 cols wide, 3 rows tall)
  // Each chest cell is 10px. Total chest area: 80×30 px.
  // Chest top-left pixel:
  final chestPixX = offsetX + 4 * cellSize; // col 4 start
  final chestPixY = offsetY + 8 * cellSize; // row 8 start
  // Chest dimensions in pixels
  const chestW = 8 * cellSize; // 80px
  const chestH = 3 * cellSize; // 30px

  // Overlay chest content on top of the chest area
  switch (chestMode) {
    case _ChestMode.idle:
      // No overlay — just the dim chest background
      break;

    case _ChestMode.working:
      // 4 horizontal lines of varying widths (scrolling code at t=0.5)
      // Lines start 2px from left edge, 2px gap at top, 6px between lines
      // Widths: 60%, 90%, 40%, 70% of chest width
      final lineWidths = [
        (chestW * 0.6).round(),
        (chestW * 0.9).round(),
        (chestW * 0.4).round(),
        (chestW * 0.7).round(),
      ];
      for (var i = 0; i < lineWidths.length; i++) {
        final lineY = chestPixY + 2 + i * 7;
        if (lineY + 2 >= chestPixY + chestH) break;
        _fillRect(
          pixels, canvasSize,
          chestPixX + 2, lineY,
          lineWidths[i], 2,
          _whiteR, _whiteG, _whiteB, 0xFF,
        );
      }

    case _ChestMode.review:
      // Merge symbol: two lines converging to a point in the middle-bottom
      // Line 1: top-left → center-bottom
      // Line 2: top-right → center-bottom
      final cx = chestPixX + chestW ~/ 2;
      final cy = chestPixY + chestH - 4;
      // Left branch: from (chestPixX+8, chestPixY+4) to (cx, cy)
      _drawLine(pixels, canvasSize,
        chestPixX + 8, chestPixY + 4,
        cx, cy,
        _whiteR, _whiteG, _whiteB, 0xFF,
      );
      // Right branch: from (chestPixX+chestW-8, chestPixY+4) to (cx, cy)
      _drawLine(pixels, canvasSize,
        chestPixX + chestW - 8, chestPixY + 4,
        cx, cy,
        _whiteR, _whiteG, _whiteB, 0xFF,
      );
      // Stem: from (cx, chestPixY+2) to (cx, chestPixY+4) — top circle of merge
      _fillRect(pixels, canvasSize, cx - 1, chestPixY + 2, 3, 3, _whiteR, _whiteG, _whiteB, 0xFF);

    case _ChestMode.done:
      // Checkmark pixels relative to chest top-left (scaled up by 4px per unit)
      // Points: (1,2),(2,2),(3,1),(4,0),(5,0),(6,0) relative to chest top-left
      // Scale: each unit = 4px, offset 4px from edge
      const scale = 4;
      const donePoints = [
        [1, 2], [2, 2], [3, 1], [4, 0], [5, 0], [6, 0],
      ];
      // Also draw the upstroke: (0,1),(1,2)
      const upstroke = [[0, 1]];
      for (final pt in [...upstroke, ...donePoints]) {
        final px = chestPixX + 4 + pt[0] * scale;
        final py = chestPixY + 8 + pt[1] * scale;
        _fillRect(pixels, canvasSize, px, py, scale, scale, _whiteR, _whiteG, _whiteB, 0xFF);
      }

    case _ChestMode.failed:
      // X mark: draw two diagonal strokes
      // Stroke 1: (1,0),(2,1),(3,2) — top-left to bottom-right
      // Stroke 2: (5,0),(4,1),(3,2) — top-right to bottom-left
      const scale = 5;
      const stroke1 = [[1, 0], [2, 1], [3, 2]];
      const stroke2 = [[5, 0], [4, 1], [3, 2]];
      for (final pt in [...stroke1, ...stroke2]) {
        final px = chestPixX + 8 + pt[0] * scale;
        final py = chestPixY + 4 + pt[1] * scale;
        _fillRect(pixels, canvasSize, px, py, scale, scale, _whiteR, _whiteG, _whiteB, 0xFF);
      }
  }

  final pngBytes = _encodePng(pixels, canvasSize, canvasSize);
  File(path).writeAsBytesSync(pngBytes);
}

/// Fill a rectangle in the pixel buffer.
void _fillRect(
  Uint8List pixels, int stride,
  int x, int y, int w, int h,
  int r, int g, int b, int a,
) {
  for (var py = y; py < y + h; py++) {
    for (var px = x; px < x + w; px++) {
      if (px < 0 || py < 0 || px >= stride || py >= stride) continue;
      final idx = (py * stride + px) * 4;
      pixels[idx + 0] = r;
      pixels[idx + 1] = g;
      pixels[idx + 2] = b;
      pixels[idx + 3] = a;
    }
  }
}

/// Bresenham line draw (2px thick) in the pixel buffer.
void _drawLine(
  Uint8List pixels, int stride,
  int x0, int y0, int x1, int y1,
  int r, int g, int b, int a,
) {
  var dx = (x1 - x0).abs();
  var dy = (y1 - y0).abs();
  var sx = x0 < x1 ? 1 : -1;
  var sy = y0 < y1 ? 1 : -1;
  var err = dx - dy;
  var x = x0, y = y0;

  while (true) {
    _fillRect(pixels, stride, x - 1, y - 1, 2, 2, r, g, b, a);
    if (x == x1 && y == y1) break;
    final e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
}

/// Builds a 1024×1024 RGBA pixel buffer and writes it as a PNG file.
void _writeIcon({
  required String path,
  required int bgR,
  required int bgG,
  required int bgB,
  required int bgA,
  required bool transparent,
}) {
  const canvasSize = 1024;
  const gridSize = 16;
  const botPx = 700; // pixel-art rendered size (pixels in the output image)
  const cellSize = botPx ~/ gridSize; // 43 px per grid cell
  const offsetX = (canvasSize - botPx) ~/ 2; // 162
  const offsetY = (canvasSize - botPx) ~/ 2; // 162

  // Allocate RGBA pixel buffer
  final pixels = Uint8List(canvasSize * canvasSize * 4);

  // Fill background
  for (var i = 0; i < canvasSize * canvasSize; i++) {
    pixels[i * 4 + 0] = bgR;
    pixels[i * 4 + 1] = bgG;
    pixels[i * 4 + 2] = bgB;
    pixels[i * 4 + 3] = bgA;
  }

  // Draw grid cells
  for (var row = 0; row < gridSize; row++) {
    for (var col = 0; col < gridSize; col++) {
      final cell = _kGrid[row][col];
      if (cell == 0) continue;

      int r, g, b, a;
      switch (cell) {
        case 1: // body
        case 4: // antenna tip
          r = _whiteR;
          g = _whiteG;
          b = _whiteB;
          a = _whiteA;
        case 2: // eye cutout — same as background
          if (transparent) {
            r = 0; g = 0; b = 0; a = 0;
          } else {
            r = bgR; g = bgG; b = bgB; a = bgA;
          }
        case 3: // chest display
          r = _chestR;
          g = _chestG;
          b = _chestB;
          a = _chestA;
        default:
          continue;
      }

      final startX = offsetX + col * cellSize;
      final startY = offsetY + row * cellSize;

      for (var py = startY; py < startY + cellSize && py < canvasSize; py++) {
        for (var px = startX; px < startX + cellSize && px < canvasSize; px++) {
          final idx = (py * canvasSize + px) * 4;
          pixels[idx + 0] = r;
          pixels[idx + 1] = g;
          pixels[idx + 2] = b;
          pixels[idx + 3] = a;
        }
      }
    }
  }

  final pngBytes = _encodePng(pixels, canvasSize, canvasSize);
  File(path).writeAsBytesSync(pngBytes);
}

// ---------------------------------------------------------------------------
// Minimal PNG encoder — RGBA, no compression (deflate level 0 / stored).
// Supports any size without external dependencies.
// ---------------------------------------------------------------------------

Uint8List _encodePng(Uint8List rgba, int width, int height) {
  final raw = <int>[];

  // PNG signature
  raw.addAll([137, 80, 78, 71, 13, 10, 26, 10]);

  // IHDR chunk
  final ihdr = Uint8List(13);
  _writeU32(ihdr, 0, width);
  _writeU32(ihdr, 4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  raw.addAll(_pngChunk('IHDR', ihdr));

  // IDAT chunk — build filtered scanlines, then deflate-store
  final scanlines = Uint8List(height * (1 + width * 4));
  for (var y = 0; y < height; y++) {
    scanlines[y * (1 + width * 4)] = 0; // filter type: None
    for (var x = 0; x < width; x++) {
      final src = (y * width + x) * 4;
      final dst = y * (1 + width * 4) + 1 + x * 4;
      scanlines[dst + 0] = rgba[src + 0];
      scanlines[dst + 1] = rgba[src + 1];
      scanlines[dst + 2] = rgba[src + 2];
      scanlines[dst + 3] = rgba[src + 3];
    }
  }

  final deflated = _deflateStore(scanlines);
  raw.addAll(_pngChunk('IDAT', deflated));

  // IEND chunk
  raw.addAll(_pngChunk('IEND', Uint8List(0)));

  return Uint8List.fromList(raw);
}

/// Wraps [data] in a PNG chunk with the given 4-byte [type].
List<int> _pngChunk(String type, Uint8List data) {
  final result = <int>[];
  // Length
  final len = Uint8List(4);
  _writeU32(len, 0, data.length);
  result.addAll(len);
  // Type
  result.addAll(type.codeUnits);
  // Data
  result.addAll(data);
  // CRC over type + data
  final crcBuf = Uint8List(4 + data.length);
  crcBuf.setRange(0, 4, type.codeUnits);
  crcBuf.setRange(4, 4 + data.length, data);
  final crc = _crc32(crcBuf);
  final crcBytes = Uint8List(4);
  _writeU32(crcBytes, 0, crc);
  result.addAll(crcBytes);
  return result;
}

/// Wraps [data] in a zlib/deflate "stored" (non-compressed) block.
Uint8List _deflateStore(Uint8List data) {
  // zlib header: CMF=0x78 (deflate, window=32k), FLG makes FCHECK valid
  // FLG must satisfy (CMF*256+FLG) % 31 == 0
  // 0x78 * 256 = 30720; 30720 % 31 = 30720 - 991*31 = 30720 - 30721 = -1 → 30
  // So FLG = 31 - 30 = 1 → 0x01 (no dict, level=0 → actually 0x9C for level6)
  // Easier: use CMF=0x78, FLG=0x9C (standard zlib header, default compression)
  // but since we store uncompressed we'll use CMF=0x78 FLG=0x01 checksum=0
  // Let me use the well-known pair: 0x78 0x01 (no compression / fastest).
  // Check: (0x78*256 + 0x01) = 30721, 30721 % 31 = 0. ✓

  final out = <int>[];

  // zlib header
  out.add(0x78); // CMF: deflate + window=32k
  out.add(0x01); // FLG: no dict, level=0, checksum

  // deflate stored blocks (max 65535 bytes each)
  int offset = 0;
  while (offset < data.length) {
    final blockLen = (data.length - offset).clamp(0, 65535);
    final isLast = (offset + blockLen) >= data.length;
    out.add(isLast ? 1 : 0); // BFINAL | BTYPE=00 (stored)
    // LEN
    out.add(blockLen & 0xFF);
    out.add((blockLen >> 8) & 0xFF);
    // NLEN (one's complement of LEN)
    final nlen = (~blockLen) & 0xFFFF;
    out.add(nlen & 0xFF);
    out.add((nlen >> 8) & 0xFF);
    // block data
    out.addAll(data.sublist(offset, offset + blockLen));
    offset += blockLen;
  }

  // Adler-32 checksum of original data
  var s1 = 1;
  var s2 = 0;
  for (final byte in data) {
    s1 = (s1 + byte) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  final adler = (s2 << 16) | s1;
  final adlerBytes = Uint8List(4);
  _writeU32(adlerBytes, 0, adler);
  out.addAll(adlerBytes);

  return Uint8List.fromList(out);
}

void _writeU32(Uint8List buf, int offset, int value) {
  buf[offset + 0] = (value >> 24) & 0xFF;
  buf[offset + 1] = (value >> 16) & 0xFF;
  buf[offset + 2] = (value >> 8) & 0xFF;
  buf[offset + 3] = value & 0xFF;
}

/// CRC-32 implementation for PNG chunks (IEEE polynomial).
int _crc32(Uint8List data) {
  // Build lookup table
  final table = Uint32List(256);
  for (var n = 0; n < 256; n++) {
    var c = n;
    for (var k = 0; k < 8; k++) {
      c = (c & 1) != 0 ? (0xEDB88320 ^ (c >> 1)) : (c >> 1);
    }
    table[n] = c;
  }

  var crc = 0xFFFFFFFF;
  for (final byte in data) {
    crc = table[(crc ^ byte) & 0xFF] ^ (crc >> 8);
  }
  return crc ^ 0xFFFFFFFF;
}
