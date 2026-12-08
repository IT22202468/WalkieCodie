import 'package:flutter/material.dart';
import '../models/diff_model.dart';

class DiffViewer extends StatefulWidget {
  final TaskDiffModel diff;

  const DiffViewer({super.key, required this.diff});

  @override
  State<DiffViewer> createState() => _DiffViewerState();
}

class _DiffViewerState extends State<DiffViewer> {
  late Set<int> _expandedIndices;

  @override
  void initState() {
    super.initState();
    _expandedIndices = widget.diff.files.isNotEmpty ? {0} : {};
  }

  @override
  void didUpdateWidget(covariant DiffViewer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.diff.taskId != widget.diff.taskId ||
        oldWidget.diff.files.length != widget.diff.files.length) {
      _expandedIndices = widget.diff.files.isNotEmpty ? {0} : {};
    }
  }

  void _toggleAll() {
    setState(() {
      if (_expandedIndices.length == widget.diff.files.length) {
        _expandedIndices = {};
      } else {
        _expandedIndices = Set<int>.from(
          List<int>.generate(widget.diff.files.length, (i) => i),
        );
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final diff = widget.diff;
    final allExpanded = diff.files.isNotEmpty &&
        _expandedIndices.length == diff.files.length;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Card(
          elevation: 1,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          child: Padding(
            padding: const EdgeInsets.all(14.0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        'PR #${diff.prNumber}: ${diff.prTitle}',
                        style: const TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 15,
                        ),
                      ),
                    ),
                    Chip(
                      label: Text(diff.merged ? 'Merged' : diff.prState.toUpperCase()),
                      backgroundColor: (diff.merged ? Colors.purple : Colors.green)
                          .withValues(alpha: 0.14),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(
                  '${diff.headRef} → ${diff.baseRef}',
                  style: const TextStyle(
                    fontFamily: 'monospace',
                    fontSize: 12,
                    color: Colors.grey,
                  ),
                ),
                const SizedBox(height: 10),
                SizedBox(
                  width: double.infinity,
                  child: Wrap(
                    spacing: 10,
                    runSpacing: 4,
                    alignment: WrapAlignment.spaceBetween,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            '${diff.changedFiles} ${diff.changedFiles == 1 ? 'file' : 'files'}',
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          const SizedBox(width: 12),
                          Text(
                            '+${diff.totalAdditions}',
                            style: const TextStyle(
                              color: Colors.green,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(width: 8),
                          Text(
                            '-${diff.totalDeletions}',
                            style: const TextStyle(
                              color: Colors.red,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ],
                      ),
                      if (diff.files.isNotEmpty)
                        TextButton(
                          onPressed: _toggleAll,
                          child: Text(allExpanded ? 'Collapse all' : 'Expand all'),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 8),
        if (diff.files.isEmpty)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 12.0),
            child: Text(
              'No file changes found on this pull request.',
              style: TextStyle(color: Colors.grey),
            ),
          )
        else
          ...List.generate(diff.files.length, (index) {
            final file = diff.files[index];
            final isExpanded = _expandedIndices.contains(index);
            return _DiffFileCard(
              file: file,
              isExpanded: isExpanded,
              onToggle: () {
                setState(() {
                  if (isExpanded) {
                    _expandedIndices.remove(index);
                  } else {
                    _expandedIndices.add(index);
                  }
                });
              },
            );
          }),
      ],
    );
  }
}

class _DiffFileCard extends StatelessWidget {
  final PrDiffFileModel file;
  final bool isExpanded;
  final VoidCallback onToggle;

  const _DiffFileCard({
    required this.file,
    required this.isExpanded,
    required this.onToggle,
  });

  (String badge, Color color) _statusBadge(String status) {
    switch (status) {
      case 'added':
        return ('A', Colors.green);
      case 'removed':
        return ('D', Colors.red);
      case 'renamed':
        return ('R', Colors.purple);
      default:
        return ('M', Colors.amber[800] ?? Colors.amber);
    }
  }

  @override
  Widget build(BuildContext context) {
    final (badge, badgeColor) = _statusBadge(file.status);
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Card(
      elevation: 1,
      margin: const EdgeInsets.only(bottom: 10),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          InkWell(
            onTap: onToggle,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              child: Row(
                children: [
                  Container(
                    width: 22,
                    height: 22,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: badgeColor.withValues(alpha: 0.16),
                      borderRadius: BorderRadius.circular(4),
                    ),
                    child: Text(
                      badge,
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.bold,
                        color: badgeColor,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      file.previousFilename != null
                          ? '${file.previousFilename} → ${file.filename}'
                          : file.filename,
                      style: const TextStyle(
                        fontFamily: 'monospace',
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                      ),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    '+${file.additions}',
                    style: const TextStyle(
                      fontSize: 12,
                      color: Colors.green,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(width: 4),
                  Text(
                    '-${file.deletions}',
                    style: const TextStyle(
                      fontSize: 12,
                      color: Colors.red,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(width: 4),
                  Icon(
                    isExpanded ? Icons.expand_less : Icons.expand_more,
                    size: 20,
                  ),
                ],
              ),
            ),
          ),
          if (isExpanded) ...[
            const Divider(height: 1),
            if (file.patch == null || file.patch!.isEmpty)
              const Padding(
                padding: EdgeInsets.all(12.0),
                child: Text(
                  'Diff preview unavailable (binary file or patch too large).',
                  style: TextStyle(fontSize: 12, color: Colors.grey),
                ),
              )
            else
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: ConstrainedBox(
                  constraints: BoxConstraints(
                    minWidth: MediaQuery.of(context).size.width - 34,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: file.patch!.split('\n').map((line) {
                      return _DiffCodeLine(line: line, isDark: isDark);
                    }).toList(),
                  ),
                ),
              ),
          ],
        ],
      ),
    );
  }
}

class _DiffCodeLine extends StatelessWidget {
  final String line;
  final bool isDark;

  const _DiffCodeLine({required this.line, required this.isDark});

  static final RegExp _tokenPattern = RegExp(
    r'''(\/\/.*$|#.*$|"[^"]*"|'[^']*'|\b(?:import|export|from|const|final|var|let|return|if|else|for|while|switch|case|break|class|extends|implements|async|await|void|bool|int|double|String|num|dynamic|function|interface|type|enum|true|false|null|try|catch|throw|new)\b)''',
  );

  List<TextSpan> _highlightCode(String code, TextStyle baseStyle) {
    final spans = <TextSpan>[];
    var cursor = 0;

    for (final match in _tokenPattern.allMatches(code)) {
      if (match.start > cursor) {
        spans.add(TextSpan(text: code.substring(cursor, match.start), style: baseStyle));
      }
      final token = match.group(0)!;
      Color tokenColor;
      if (token.startsWith('//') || token.startsWith('#')) {
        tokenColor = isDark ? Colors.grey[400]! : Colors.grey[600]!;
      } else if (token.startsWith('"') || token.startsWith('\'')) {
        tokenColor = isDark ? Colors.amber[300]! : Colors.brown[700]!;
      } else {
        tokenColor = isDark ? Colors.lightBlue[300]! : Colors.indigo[700]!;
      }
      spans.add(
        TextSpan(
          text: token,
          style: baseStyle.copyWith(color: tokenColor, fontWeight: FontWeight.w500),
        ),
      );
      cursor = match.end;
    }

    if (cursor < code.length) {
      spans.add(TextSpan(text: code.substring(cursor), style: baseStyle));
    }

    return spans;
  }

  @override
  Widget build(BuildContext context) {
    final isHunk = line.startsWith('@@');
    final isAdd = !isHunk && line.startsWith('+');
    final isDel = !isHunk && line.startsWith('-');

    Color? bgColor;
    Color prefixColor = isDark ? Colors.grey[400]! : Colors.grey[600]!;

    if (isHunk) {
      bgColor = Colors.blue.withValues(alpha: isDark ? 0.2 : 0.08);
      prefixColor = Colors.blueAccent;
    } else if (isAdd) {
      bgColor = Colors.green.withValues(alpha: isDark ? 0.22 : 0.12);
      prefixColor = isDark ? Colors.green[300]! : Colors.green[800]!;
    } else if (isDel) {
      bgColor = Colors.red.withValues(alpha: isDark ? 0.22 : 0.12);
      prefixColor = isDark ? Colors.red[300]! : Colors.red[800]!;
    }

    final baseStyle = TextStyle(
      fontFamily: 'monospace',
      fontSize: 12,
      height: 1.45,
      color: isHunk
          ? prefixColor
          : (isDark ? Colors.grey[200] : Colors.grey[900]),
    );

    if (isHunk || line.isEmpty) {
      return Container(
        color: bgColor,
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
        child: Text(line.isEmpty ? ' ' : line, style: baseStyle),
      );
    }

    final prefix = line[0];
    final body = line.length > 1 ? line.substring(1) : '';

    return Container(
      color: bgColor,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 1),
      child: RichText(
        text: TextSpan(
          children: [
            TextSpan(
              text: prefix,
              style: baseStyle.copyWith(
                color: prefixColor,
                fontWeight: FontWeight.bold,
              ),
            ),
            ..._highlightCode(body, baseStyle),
          ],
        ),
      ),
    );
  }
}
