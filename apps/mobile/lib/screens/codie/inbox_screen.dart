import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/constants/app_constants.dart';
import '../../core/ui/app_messenger.dart';
import '../../models/codie_models.dart';
import '../../providers/api_provider.dart';
import '../../providers/codie_provider.dart';
import '../../widgets/state_views.dart';

Future<bool?> showConnectCalendarIcsDialog(
  BuildContext context,
  WidgetRef ref,
) {
  return showDialog<bool>(
    context: context,
    builder: (ctx) => _ConnectCalendarIcsDialog(parentRef: ref),
  );
}

Future<InboxItemModel?> showApproveAndSendEmailDialog(
  BuildContext context,
  WidgetRef ref,
  InboxItemModel item,
) {
  return showDialog<InboxItemModel>(
    context: context,
    builder: (ctx) => _ApproveAndSendDialog(parentRef: ref, item: item),
  );
}

class InboxScreen extends StatelessWidget {
  const InboxScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Inbox & Email')),
      body: const InboxTabBody(),
    );
  }
}

class InboxTabBody extends ConsumerStatefulWidget {
  const InboxTabBody({super.key});

  @override
  ConsumerState<InboxTabBody> createState() => _InboxTabBodyState();
}

class _InboxTabBodyState extends ConsumerState<InboxTabBody> {
  bool _syncing = false;
  bool _connectingGmail = false;

  Future<void> _connectGmail() async {
    setState(() => _connectingGmail = true);
    try {
      final actions = ref.read(inboxActionsProvider);
      final authorizeUrl = await actions.getGoogleConnectUrl();
      final launcher = ref.read(oauthLauncherProvider);
      final callbackUrl = await launcher.authenticate(
        authorizeUrl: Uri.parse(authorizeUrl),
        callbackUrlScheme: AppConstants.oauthCallbackScheme,
      );

      final uri = Uri.parse(callbackUrl);
      final error = uri.queryParameters['error'];
      if (error != null && error.isNotEmpty) {
        if (mounted) {
          showAppSnackBar(context, 'Gmail connection failed: $error', isError: true);
        }
        return;
      }

      ref.invalidate(connectorStatusProvider);
      ref.invalidate(inboxDigestProvider);
      if (mounted) {
        final email = uri.queryParameters['email'];
        showAppSnackBar(
          context,
          email != null && email.isNotEmpty
              ? 'Connected Gmail ($email).'
              : 'Connected Gmail.',
        );
      }
    } catch (err) {
      if (mounted) {
        showAppSnackBar(context, formatApiError(err), isError: true);
      }
    } finally {
      if (mounted) setState(() => _connectingGmail = false);
    }
  }

  Future<void> _syncNow() async {
    setState(() => _syncing = true);
    try {
      final res = await ref.read(inboxActionsProvider).syncAll();
      if (mounted) {
        final emailCount = (res['emailSynced'] as num?)?.toInt() ?? 0;
        showAppSnackBar(
          context,
          'Synced $emailCount unread email(s).',
        );
      }
    } catch (err) {
      if (mounted) {
        showAppSnackBar(context, formatApiError(err), isError: true);
      }
    } finally {
      if (mounted) setState(() => _syncing = false);
    }
  }

  Future<void> _openComposeDialog() async {
    final created = await showDialog<InboxItemModel>(
      context: context,
      builder: (_) => _ComposeDraftDialog(parentRef: ref),
    );
    if (created != null && mounted) {
      showAppSnackBar(
        context,
        'Draft prepared for ${created.senderEmail ?? created.sender}. Tap Approve & Send when ready.',
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final digestAsync = ref.watch(inboxDigestProvider);

    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(connectorStatusProvider);
        ref.invalidate(inboxDigestProvider);
      },
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            children: [
              const Expanded(
                child: Text(
                  'Inbox & Connectors',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                ),
              ),
              IconButton(
                tooltip: 'Compose Draft',
                onPressed: _openComposeDialog,
                icon: const Icon(Icons.edit_note),
              ),
              FilledButton.icon(
                onPressed: _syncing ? null : _syncNow,
                icon: _syncing
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.sync, size: 18),
                label: Text(_syncing ? 'Syncing...' : 'Sync'),
              ),
            ],
          ),
          const SizedBox(height: 12),
          digestAsync.when(
            data: (digest) {
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _ConnectorsCard(
                    status: digest.connectors,
                    connectingGmail: _connectingGmail,
                    onConnectGmail: _connectGmail,
                    onDisconnectGmail: () async {
                      await ref.read(inboxActionsProvider).disconnectGoogle();
                      if (context.mounted) {
                        showAppSnackBar(context, 'Disconnected Gmail.');
                      }
                    },
                  ),
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      Chip(label: Text('${digest.unreadCount} Active')),
                      Chip(
                        label: Text('${digest.urgentCount} Urgent'),
                        avatar: const Icon(
                          Icons.priority_high,
                          size: 16,
                          color: Colors.redAccent,
                        ),
                      ),
                      Chip(
                        label: Text('${digest.draftedCount} Ready Drafts'),
                        avatar: const Icon(Icons.drafts_outlined, size: 16),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  if (digest.items.isEmpty)
                    const EmptyStateView(
                      icon: Icons.mark_email_read_outlined,
                      title: 'Inbox is clear',
                      subtitle:
                          'Connect Gmail or ask Codie to "check my emails" or "draft an email to..."',
                    )
                  else
                    ...digest.items.map(
                      (item) => _InboxItemCard(item: item),
                    ),
                ],
              );
            },
            loading: () => const Center(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: CircularProgressIndicator(),
              ),
            ),
            error: (err, _) => ErrorStateCard(
              title: 'Unable to load inbox digest',
              message: formatApiError(err),
              onRetry: () => ref.invalidate(inboxDigestProvider),
            ),
          ),
        ],
      ),
    );
  }
}

class _ConnectorsCard extends StatelessWidget {
  final ConnectorStatusModel status;
  final bool connectingGmail;
  final VoidCallback onConnectGmail;
  final VoidCallback onDisconnectGmail;

  const _ConnectorsCard({
    required this.status,
    required this.connectingGmail,
    required this.onConnectGmail,
    required this.onDisconnectGmail,
  });

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            const Icon(Icons.mail_outline, size: 20, color: Colors.blueAccent),
            const SizedBox(width: 8),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Gmail (OAuth 2.0)',
                    style: TextStyle(fontWeight: FontWeight.w600),
                  ),
                  Text(
                    status.gmailConnected
                        ? (status.gmailEmail ?? 'Connected')
                        : (status.gmailOauthConfigured
                            ? 'Not connected — read unread & send confirmed replies'
                            : 'Add GOOGLE_OAUTH_CLIENT_ID & SECRET to .env'),
                    style: TextStyle(
                      fontSize: 12,
                      color: colorScheme.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
            ),
            if (status.gmailConnected)
              TextButton(
                onPressed: onDisconnectGmail,
                child: const Text('Disconnect'),
              )
            else
              FilledButton.tonal(
                onPressed: connectingGmail ? null : onConnectGmail,
                child: Text(connectingGmail ? 'Opening...' : 'Connect'),
              ),
          ],
        ),
      ),
    );
  }
}

class _InboxItemCard extends ConsumerWidget {
  final InboxItemModel item;

  const _InboxItemCard({required this.item});

  Color _priorityColor(String priority) {
    switch (priority) {
      case 'urgent':
        return Colors.redAccent;
      case 'low':
        return Colors.grey;
      default:
        return Colors.blueAccent;
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colorScheme = Theme.of(context).colorScheme;
    final badgeColor = _priorityColor(item.priority);

    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                  decoration: BoxDecoration(
                    color: badgeColor.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Text(
                    item.priority.toUpperCase(),
                    style: TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.bold,
                      color: badgeColor,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    item.sender,
                    style: const TextStyle(fontWeight: FontWeight.w600),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                Chip(
                  visualDensity: VisualDensity.compact,
                  label: Text(
                    item.status.toUpperCase(),
                    style: const TextStyle(fontSize: 10),
                  ),
                ),
              ],
            ),
            if (item.subjectOrChat != null && item.subjectOrChat!.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(
                item.subjectOrChat!,
                style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
              ),
            ],
            const SizedBox(height: 6),
            Text(
              item.summary,
              style: TextStyle(
                fontSize: 13,
                color: colorScheme.onSurfaceVariant,
              ),
            ),
            if (item.hasDraft) ...[
              const SizedBox(height: 10),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: colorScheme.surfaceContainerHighest.withValues(alpha: 0.45),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      item.isSent ? 'Sent Message' : 'Draft Ready for Review',
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      item.draftReply!,
                      maxLines: 5,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 13),
                    ),
                  ],
                ),
              ),
            ],
            if (!item.isSent) ...[
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  if (item.senderEmail != null)
                    FilledButton.icon(
                      onPressed: () async {
                        final sent = await showApproveAndSendEmailDialog(
                          context,
                          ref,
                          item,
                        );
                        if (sent != null && context.mounted) {
                          showAppSnackBar(
                            context,
                            'Sent email to ${sent.senderEmail ?? sent.sender}.',
                          );
                        }
                      },
                      icon: const Icon(Icons.send, size: 16),
                      label: Text(item.hasDraft ? 'Approve & Send' : 'Draft & Send'),
                    ),
                  if (item.status == 'unread')
                    TextButton(
                      onPressed: () => ref.read(inboxActionsProvider).markRead(item.id),
                      child: const Text('Mark Read'),
                    ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _ApproveAndSendDialog extends StatefulWidget {
  final WidgetRef parentRef;
  final InboxItemModel item;

  const _ApproveAndSendDialog({
    required this.parentRef,
    required this.item,
  });

  @override
  State<_ApproveAndSendDialog> createState() => _ApproveAndSendDialogState();
}

class _ApproveAndSendDialogState extends State<_ApproveAndSendDialog> {
  late final TextEditingController _subjectCtrl;
  late final TextEditingController _bodyCtrl;
  bool _sending = false;
  bool _regenerating = false;

  @override
  void initState() {
    super.initState();
    _subjectCtrl = TextEditingController(
      text: widget.item.draftSubject ??
          (widget.item.subjectOrChat != null
              ? 'Re: ${widget.item.subjectOrChat}'
              : 'Follow-up'),
    );
    _bodyCtrl = TextEditingController(text: widget.item.draftReply ?? '');
  }

  @override
  void dispose() {
    _subjectCtrl.dispose();
    _bodyCtrl.dispose();
    super.dispose();
  }

  Future<void> _generateDraftWithCodie() async {
    setState(() => _regenerating = true);
    try {
      final updated = await widget.parentRef.read(inboxActionsProvider).updateDraft(
            widget.item.id,
            draftSubject: _subjectCtrl.text.trim(),
            instruction:
                'Write a concise, polite reply based on the email summary.',
          );
      if (mounted && updated.draftReply != null) {
        setState(() {
          _bodyCtrl.text = updated.draftReply!;
        });
      }
    } catch (err) {
      if (mounted) {
        showAppSnackBar(context, formatApiError(err), isError: true);
      }
    } finally {
      if (mounted) setState(() => _regenerating = false);
    }
  }

  Future<void> _send() async {
    final subject = _subjectCtrl.text.trim();
    final body = _bodyCtrl.text.trim();
    if (subject.isEmpty || body.isEmpty) {
      showAppSnackBar(context, 'Subject and message body are required.', isError: true);
      return;
    }

    setState(() => _sending = true);
    try {
      final sent = await widget.parentRef.read(inboxActionsProvider).approveAndSend(
            widget.item.id,
            draftSubject: subject,
            draftReply: body,
          );
      if (mounted) Navigator.of(context).pop(sent);
    } catch (err) {
      if (mounted) {
        showAppSnackBar(context, formatApiError(err), isError: true);
      }
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Confirm & Send Email'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'To: ${widget.item.senderEmail ?? widget.item.sender}',
              style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _subjectCtrl,
              decoration: const InputDecoration(
                labelText: 'Subject',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _bodyCtrl,
              maxLines: 6,
              decoration: const InputDecoration(
                labelText: 'Email Body',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 8),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: _regenerating ? null : _generateDraftWithCodie,
                icon: const Icon(Icons.auto_awesome, size: 16),
                label: Text(_regenerating ? 'Drafting...' : 'AI Draft Reply'),
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _sending ? null : () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton.icon(
          onPressed: _sending ? null : _send,
          icon: const Icon(Icons.send, size: 16),
          label: Text(_sending ? 'Sending...' : 'Approve & Send'),
        ),
      ],
    );
  }
}

class _ComposeDraftDialog extends StatefulWidget {
  final WidgetRef parentRef;

  const _ComposeDraftDialog({required this.parentRef});

  @override
  State<_ComposeDraftDialog> createState() => _ComposeDraftDialogState();
}

class _ComposeDraftDialogState extends State<_ComposeDraftDialog> {
  final _toCtrl = TextEditingController();
  final _subjectCtrl = TextEditingController();
  final _goalCtrl = TextEditingController();
  bool _submitting = false;

  @override
  void dispose() {
    _toCtrl.dispose();
    _subjectCtrl.dispose();
    _goalCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final to = _toCtrl.text.trim();
    final subject = _subjectCtrl.text.trim();
    if (to.isEmpty || subject.isEmpty) {
      showAppSnackBar(context, 'Recipient and subject are required.', isError: true);
      return;
    }

    setState(() => _submitting = true);
    try {
      final item = await widget.parentRef.read(inboxActionsProvider).draftEmail(
            recipientEmail: to,
            subject: subject,
            instruction: _goalCtrl.text.trim().isEmpty
                ? 'Write a clear message about $subject'
                : _goalCtrl.text.trim(),
          );
      if (mounted) Navigator.of(context).pop(item);
    } catch (err) {
      if (mounted) {
        showAppSnackBar(context, formatApiError(err), isError: true);
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Draft New Email'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: _toCtrl,
              keyboardType: TextInputType.emailAddress,
              decoration: const InputDecoration(
                labelText: 'To (email address)',
                hintText: 'alice@example.com',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _subjectCtrl,
              decoration: const InputDecoration(
                labelText: 'Subject',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _goalCtrl,
              maxLines: 3,
              decoration: const InputDecoration(
                labelText: 'What should Codie write?',
                hintText: 'Follow up on Friday deployment schedule...',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _submitting ? null : () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _submitting ? null : _submit,
          child: Text(_submitting ? 'Drafting...' : 'Prepare Draft'),
        ),
      ],
    );
  }
}

class _ConnectCalendarIcsDialog extends StatefulWidget {
  final WidgetRef parentRef;

  const _ConnectCalendarIcsDialog({required this.parentRef});

  @override
  State<_ConnectCalendarIcsDialog> createState() =>
      _ConnectCalendarIcsDialogState();
}

class _ConnectCalendarIcsDialogState extends State<_ConnectCalendarIcsDialog> {
  final _urlCtrl = TextEditingController();
  bool _saving = false;

  @override
  void dispose() {
    _urlCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final url = _urlCtrl.text.trim();
    if (url.isEmpty) {
      showAppSnackBar(context, 'Paste your Google Calendar .ics URL.', isError: true);
      return;
    }

    setState(() => _saving = true);
    try {
      await widget.parentRef.read(inboxActionsProvider).connectCalendarIcs(url);
      if (mounted) Navigator.of(context).pop(true);
    } catch (err) {
      if (mounted) {
        showAppSnackBar(context, formatApiError(err), isError: true);
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Connect Google Calendar (.ics)'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            'In Google Calendar Web -> Settings -> Integrate calendar -> copy "Secret address in iCal format".',
            style: TextStyle(fontSize: 12, color: Colors.grey),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _urlCtrl,
            decoration: const InputDecoration(
              labelText: 'Secret iCal (.ics) URL',
              hintText: 'https://calendar.google.com/calendar/ical/.../basic.ics',
              border: OutlineInputBorder(),
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _saving ? null : _submit,
          child: Text(_saving ? 'Syncing...' : 'Connect & Sync'),
        ),
      ],
    );
  }
}
