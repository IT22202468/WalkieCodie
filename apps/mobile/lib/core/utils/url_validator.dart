/// Parses an untrusted external URL and allows only `https` or `http` schemes
/// so malicious intents, `file://`, `javascript:`, or custom app schemes cannot be launched.
Uri? parseSafeExternalHttpUri(String? rawUrl) {
  if (rawUrl == null) return null;
  final trimmed = rawUrl.trim();
  if (trimmed.isEmpty) return null;
  final uri = Uri.tryParse(trimmed);
  if (uri == null) return null;
  final scheme = uri.scheme.toLowerCase();
  if ((scheme == 'https' || scheme == 'http') && uri.host.isNotEmpty) {
    return uri;
  }
  return null;
}
