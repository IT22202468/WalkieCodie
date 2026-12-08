import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/constants/app_constants.dart';
import '../../core/notifications/whatsapp_listener_bridge.dart';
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

Future<InboxItemModel?> showApproveAndReplyWhatsAppDialog(
  BuildContext context,
  WidgetRef ref,
  InboxItemModel item,
) {
  return showDialog<InboxItemModel>(
    context: context,
    builder: (ctx) => _ApproveAndReplyWhatsAppDialog(parentRef: ref, item: item),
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
  final VoidCallback? onOpenChat;

  const InboxTabBody({super.key, this.onOpenChat});

  @override
  ConsumerState<InboxTabBody> createState() => _InboxTabBodyState();
}

class _InboxTabBodyState extends ConsumerState<InboxTabBody> {
  bool _syncing = false;
  bool _connectingGmail = false;
  String _channelFilter = 'all'; // 'all' | 'email' | 'whatsapp'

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
      final waSynced =
          await ref.read(whatsappActionsProvider).syncPendingAndroidNotifications();
      final res = await ref.read(inboxActionsProvider).syncAll();
      if (mounted) {
        final emailCount = (res['emailSynced'] as num?)?.toInt() ?? 0;
        showAppSnackBar(
          context,
          'Synced $emailCount unread email(s) & $waSynced WhatsApp message(s).',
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

  Future<void> _openPasteWhatsAppDialog() async {
    final created = await showDialog<InboxItemModel>(
      context: context,
      builder: (_) => _IngestWhatsAppDialog(parentRef: ref),
    );
    if (created != null && mounted) {
      showAppSnackBar(
        context,
        'Captured WhatsApp message from ${created.sender}. Ask Codie about it anytime!',
      );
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
    final waAccessAsync = ref.watch(whatsappAccessGrantedProvider);
    final automationAsync = ref.watch(automationSettingsProvider);
    final waBridge = ref.watch(whatsappBridgeProvider);
    final isAndroidWa = waBridge.isSupportedPlatform;
    final waGranted = waAccessAsync.asData?.value ?? false;
    final automation =
        automationAsync.asData?.value ?? const AutomationSettingsModel();

    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(connectorStatusProvider);
        ref.invalidate(inboxDigestProvider);
        ref.invalidate(whatsappAccessGrantedProvider);
        ref.invalidate(automationSettingsProvider);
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
              final filteredItems = digest.items.where((it) {
                if (_channelFilter == 'all') return true;
                return it.channel == _channelFilter;
              }).toList();

              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _ConnectorsCard(
                    status: digest.connectors,
                    connectingGmail: _connectingGmail,
                    isAndroidPlatform: isAndroidWa,
                    whatsappAccessGranted: waGranted,
                    automation: automation,
                    onConnectGmail: _connectGmail,
                    onDisconnectGmail: () async {
                      await ref.read(inboxActionsProvider).disconnectGoogle();
                      if (context.mounted) {
                        showAppSnackBar(context, 'Disconnected Gmail.');
                      }
                    },
                    onEnableWhatsAppAccess: () async {
                      await ref.read(whatsappActionsProvider).openSettings();
                      ref.invalidate(whatsappAccessGrantedProvider);
                    },
                    onPasteWhatsApp: _openPasteWhatsAppDialog,
                    onOpenAutomationRules: () async {
                      final saved = await showDialog<bool>(
                        context: context,
                        builder: (_) => _WhatsAppAutomationDialog(
                          parentRef: ref,
                          initial: automation,
                        ),
                      );
                      if (saved == true && context.mounted) {
                        showAppSnackBar(
                          context,
                          'Saved WhatsApp Auto-Reply rules.',
                        );
                      }
                    },
                  ),
                  const SizedBox(height: 12),
                  SegmentedButton<String>(
                    showSelectedIcon: false,
                    segments: const [
                      ButtonSegment(
                        value: 'all',
                        label: Text('All', maxLines: 1, softWrap: false),
                      ),
                      ButtonSegment(
                        value: 'email',
                        label: Text('Email', maxLines: 1, softWrap: false),
                      ),
                      ButtonSegment(
                        value: 'whatsapp',
                        label: Text('WhatsApp', maxLines: 1, softWrap: false),
                      ),
                    ],
                    selected: {_channelFilter},
                    onSelectionChanged: (val) =>
                        setState(() => _channelFilter = val.first),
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
                  if (filteredItems.isEmpty)
                    const EmptyStateView(
                      icon: Icons.mark_email_read_outlined,
                      title: 'Inbox is clear',
                      subtitle:
                          'Connect Gmail or WhatsApp Catch-up, or ask Codie to "check my emails" or "check WhatsApp messages".',
                    )
                  else
                    ...filteredItems.map(
                      (item) => _InboxItemCard(
                        item: item,
                        onOpenChat: widget.onOpenChat,
                      ),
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
  final bool isAndroidPlatform;
  final bool whatsappAccessGranted;
  final AutomationSettingsModel automation;
  final VoidCallback onConnectGmail;
  final VoidCallback onDisconnectGmail;
  final VoidCallback onEnableWhatsAppAccess;
  final VoidCallback onPasteWhatsApp;
  final VoidCallback onOpenAutomationRules;

  const _ConnectorsCard({
    required this.status,
    required this.connectingGmail,
    required this.isAndroidPlatform,
    required this.whatsappAccessGranted,
    required this.automation,
    required this.onConnectGmail,
    required this.onDisconnectGmail,
    required this.onEnableWhatsAppAccess,
    required this.onPasteWhatsApp,
    required this.onOpenAutomationRules,
  });

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          children: [
            Row(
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
            const Divider(height: 20),
            Row(
              children: [
                const Icon(Icons.chat_bubble_outline, size: 20, color: Colors.green),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'WhatsApp Catch-up',
                        style: TextStyle(fontWeight: FontWeight.w600),
                      ),
                      Text(
                        automation.whatsappAutoReplyEnabled
                            ? 'Auto-Reply ON • ${automation.allowedSenders.length} allowed'
                            : (isAndroidPlatform
                                ? (whatsappAccessGranted
                                    ? 'Notification Access enabled — manual approve mode'
                                    : 'Enable Android Notification Access to capture messages safely')
                                : 'Manual approve mode — configure Auto-Reply rules'),
                        style: TextStyle(
                          fontSize: 12,
                          color: automation.whatsappAutoReplyEnabled
                              ? Colors.green
                              : colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: 'WhatsApp Auto-Reply Rules',
                  onPressed: onOpenAutomationRules,
                  icon: const Icon(Icons.tune, size: 18),
                ),
                IconButton(
                  tooltip: 'Import WhatsApp Message',
                  onPressed: onPasteWhatsApp,
                  icon: const Icon(Icons.add_comment_outlined, size: 18),
                ),
                if (isAndroidPlatform && !whatsappAccessGranted)
                  OutlinedButton(
                    onPressed: onEnableWhatsAppAccess,
                    child: const Text('Enable'),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _InboxItemCard extends ConsumerWidget {
  final InboxItemModel item;
  final VoidCallback? onOpenChat;

  const _InboxItemCard({required this.item, this.onOpenChat});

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

  Future<void> _askCodieToAct(BuildContext context, WidgetRef ref) async {
    final instruction = await showDialog<String>(
      context: context,
      builder: (_) => _AskCodieActionDialog(item: item),
    );
    if (instruction == null || instruction.trim().isEmpty) return;

    final senderLabel = item.channel == 'whatsapp'
        ? 'WhatsApp message from ${item.sender}'
        : 'email from ${item.sender}';
    final prompt =
        'Based on the $senderLabel ("${item.snippet ?? item.summary}"): ${instruction.trim()}';

    await ref.read(codieChatSendingProvider.notifier).sendMessage(message: prompt);
    if (context.mounted) {
      if (onOpenChat != null) {
        onOpenChat!();
      } else {
        context.go('/');
      }
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colorScheme = Theme.of(context).colorScheme;
    final badgeColor = _priorityColor(item.priority);
    final isWhatsApp = item.channel == 'whatsapp';

    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  isWhatsApp ? Icons.chat_bubble : Icons.mail_outline,
                  size: 16,
                  color: isWhatsApp ? Colors.green : Colors.blueAccent,
                ),
                const SizedBox(width: 6),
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
                  backgroundColor: item.isNeedsInput
                      ? Colors.amber.withValues(alpha: 0.2)
                      : null,
                  label: Text(
                    item.isNeedsInput
                        ? 'NEEDS INPUT'
                        : item.status.toUpperCase(),
                    style: TextStyle(
                      fontSize: 10,
                      color: item.isNeedsInput ? Colors.amber.shade900 : null,
                      fontWeight:
                          item.isNeedsInput ? FontWeight.bold : FontWeight.normal,
                    ),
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
                  if (isWhatsApp)
                    FilledButton.icon(
                      onPressed: () async {
                        final sent = await showApproveAndReplyWhatsAppDialog(
                          context,
                          ref,
                          item,
                        );
                        if (sent != null && context.mounted) {
                          showAppSnackBar(
                            context,
                            'Sent WhatsApp reply to ${sent.sender}.',
                          );
                        }
                      },
                      icon: const Icon(Icons.reply, size: 16),
                      label: const Text('Approve & Reply'),
                    ),
                  if (isWhatsApp)
                    OutlinedButton.icon(
                      onPressed: () => _askCodieToAct(context, ref),
                      icon: const Icon(Icons.auto_awesome, size: 16),
                      label: const Text('Ask Codie'),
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

class _IngestWhatsAppDialog extends StatefulWidget {
  final WidgetRef parentRef;

  const _IngestWhatsAppDialog({required this.parentRef});

  @override
  State<_IngestWhatsAppDialog> createState() => _IngestWhatsAppDialogState();
}

class _IngestWhatsAppDialogState extends State<_IngestWhatsAppDialog> {
  final _senderCtrl = TextEditingController();
  final _groupCtrl = TextEditingController();
  final _msgCtrl = TextEditingController();
  bool _saving = false;

  @override
  void dispose() {
    _senderCtrl.dispose();
    _groupCtrl.dispose();
    _msgCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final sender = _senderCtrl.text.trim();
    final msg = _msgCtrl.text.trim();
    if (sender.isEmpty || msg.isEmpty) {
      showAppSnackBar(
        context,
        'Sender and WhatsApp message text are required.',
        isError: true,
      );
      return;
    }

    setState(() => _saving = true);
    try {
      final item =
          await widget.parentRef.read(whatsappActionsProvider).ingestNotification(
                CapturedWhatsAppNotification(
                  packageName: 'com.whatsapp',
                  sender: sender,
                  conversationTitle: _groupCtrl.text.trim().isEmpty
                      ? sender
                      : _groupCtrl.text.trim(),
                  messageText: msg,
                  receivedAt: DateTime.now().toUtc().toIso8601String(),
                ),
              );
      if (mounted) Navigator.of(context).pop(item);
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
      title: const Text('Import WhatsApp Message'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: _senderCtrl,
              decoration: const InputDecoration(
                labelText: 'Sender',
                hintText: 'Kasun Perera',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _groupCtrl,
              decoration: const InputDecoration(
                labelText: 'Chat / Group (optional)',
                hintText: 'Product Team',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _msgCtrl,
              maxLines: 4,
              decoration: const InputDecoration(
                labelText: 'Message',
                hintText: 'Paste WhatsApp message...',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _saving ? null : _submit,
          child: Text(_saving ? 'Saving...' : 'Save to Inbox'),
        ),
      ],
    );
  }
}

class _AskCodieActionDialog extends StatefulWidget {
  final InboxItemModel item;

  const _AskCodieActionDialog({required this.item});

  @override
  State<_AskCodieActionDialog> createState() => _AskCodieActionDialogState();
}

class _AskCodieActionDialogState extends State<_AskCodieActionDialog> {
  final _ctrl = TextEditingController(
    text: 'Create a doc or draft an email from this message',
  );

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text('Act on ${widget.item.sender}'),
      content: TextField(
        controller: _ctrl,
        maxLines: 3,
        decoration: const InputDecoration(
          labelText: 'What should Codie do?',
          border: OutlineInputBorder(),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () => Navigator.of(context).pop(_ctrl.text.trim()),
          child: const Text('Send to Codie'),
        ),
      ],
    );
  }
}

class _ApproveAndReplyWhatsAppDialog extends StatefulWidget {
  final WidgetRef parentRef;
  final InboxItemModel item;

  const _ApproveAndReplyWhatsAppDialog({
    required this.parentRef,
    required this.item,
  });

  @override
  State<_ApproveAndReplyWhatsAppDialog> createState() =>
      _ApproveAndReplyWhatsAppDialogState();
}

class _ApproveAndReplyWhatsAppDialogState
    extends State<_ApproveAndReplyWhatsAppDialog> {
  late final TextEditingController _replyCtrl;
  bool _sending = false;
  bool _drafting = false;
  bool? _directReplyAvailable;

  @override
  void initState() {
    super.initState();
    _replyCtrl = TextEditingController(text: widget.item.draftReply ?? '');
    Future.microtask(() async {
      final canDirect = await widget.parentRef
          .read(whatsappBridgeProvider)
          .canDirectReply(
            externalId: widget.item.externalId,
            sender: widget.item.sender,
          );
      if (mounted) {
        setState(() => _directReplyAvailable = canDirect);
      }
    });
  }

  @override
  void dispose() {
    _replyCtrl.dispose();
    super.dispose();
  }

  Future<void> _regenerateWithDocs() async {
    setState(() => _drafting = true);
    try {
      final updated = await widget.parentRef
          .read(inboxActionsProvider)
          .updateDraft(
            widget.item.id,
            instruction:
                'Draft a clear, ready-to-send WhatsApp reply using relevant saved documents and memories.',
          );
      if (mounted && updated.draftReply != null) {
        setState(() => _replyCtrl.text = updated.draftReply!);
      }
    } catch (err) {
      if (mounted) {
        showAppSnackBar(context, formatApiError(err), isError: true);
      }
    } finally {
      if (mounted) setState(() => _drafting = false);
    }
  }

  Future<void> _sendReply() async {
    final reply = _replyCtrl.text.trim();
    if (reply.isEmpty) {
      showAppSnackBar(context, 'Reply message cannot be empty.', isError: true);
      return;
    }

    setState(() => _sending = true);
    try {
      final outcome = await widget.parentRef
          .read(whatsappActionsProvider)
          .approveAndSendWhatsAppReply(
            widget.item,
            replyText: reply,
          );

      if (outcome.sentDirect && outcome.item != null) {
        if (mounted) Navigator.of(context).pop(outcome.item);
        return;
      }

      // Fallback when Android notification is already dismissed or desktop:
      await Clipboard.setData(ClipboardData(text: reply));
      final waUri = Uri.parse(
        'whatsapp://send?text=${Uri.encodeComponent(reply)}',
      );
      if (await canLaunchUrl(waUri)) {
        await launchUrl(waUri, mode: LaunchMode.externalApplication);
      }
      if (mounted) {
        await widget.parentRef
            .read(apiClientProvider)
            .markInboxWhatsAppSent(widget.item.id, draftReply: reply);
        widget.parentRef.invalidate(inboxDigestProvider);
        if (mounted) {
          showAppSnackBar(
            context,
            'Notification expired — copied reply & opened WhatsApp to send.',
          );
          Navigator.of(context).pop(widget.item);
        }
      }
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
    final hint = _directReplyAvailable == true
        ? 'Direct-Reply active: sends immediately through Android notification.'
        : 'If WhatsApp notification is still in tray, sends directly; otherwise opens WhatsApp with reply copied.';

    return AlertDialog(
      title: const Text('Confirm & Reply on WhatsApp'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'To: ${widget.item.sender}',
              style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
            ),
            const SizedBox(height: 4),
            Text(
              hint,
              style: const TextStyle(fontSize: 11, color: Colors.grey),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _replyCtrl,
              maxLines: 6,
              decoration: const InputDecoration(
                labelText: 'WhatsApp Reply',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 8),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: _drafting ? null : _regenerateWithDocs,
                icon: const Icon(Icons.auto_awesome, size: 16),
                label: Text(
                  _drafting ? 'Drafting...' : 'Draft with Docs & Memory',
                ),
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
          onPressed: _sending ? null : _sendReply,
          icon: const Icon(Icons.reply, size: 16),
          label: Text(_sending ? 'Sending...' : 'Approve & Reply'),
        ),
      ],
    );
  }
}

class _WhatsAppAutomationDialog extends StatefulWidget {
  final WidgetRef parentRef;
  final AutomationSettingsModel initial;

  const _WhatsAppAutomationDialog({
    required this.parentRef,
    required this.initial,
  });

  @override
  State<_WhatsAppAutomationDialog> createState() =>
      _WhatsAppAutomationDialogState();
}

class _WhatsAppAutomationDialogState extends State<_WhatsAppAutomationDialog> {
  late bool _enabled;
  late List<String> _allowed;
  late double _confidence;
  late int _cooldown;
  final _contactCtrl = TextEditingController();
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _enabled = widget.initial.whatsappAutoReplyEnabled;
    _allowed = List<String>.from(widget.initial.allowedSenders);
    _confidence = widget.initial.confidenceThreshold.clamp(0.70, 0.95);
    _cooldown = widget.initial.cooldownMinutes;
  }

  @override
  void dispose() {
    _contactCtrl.dispose();
    super.dispose();
  }

  void _addAllowed() {
    final name = _contactCtrl.text.trim();
    if (name.isEmpty) return;
    if (_allowed.any((e) => e.toLowerCase() == name.toLowerCase())) {
      _contactCtrl.clear();
      return;
    }
    setState(() {
      _allowed.add(name);
      _contactCtrl.clear();
    });
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      await widget.parentRef
          .read(whatsappActionsProvider)
          .saveAutomationSettings(
            whatsappAutoReplyEnabled: _enabled,
            allowedSenders: _allowed,
            confidenceThreshold: _confidence,
            cooldownMinutes: _cooldown,
          );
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
      title: const Text('WhatsApp Autonomous Rules'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Auto-Reply Allowed Chats'),
              subtitle: const Text(
                'Replies via Docs & Memory when confident; otherwise asks you.',
                style: TextStyle(fontSize: 12),
              ),
              value: _enabled,
              onChanged: (v) => setState(() => _enabled = v),
            ),
            const SizedBox(height: 8),
            const Text(
              'Allowed Contacts & Groups',
              style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
            ),
            const SizedBox(height: 4),
            const Text(
              'Only exact WhatsApp contact names or group titles listed here can receive autonomous replies.',
              style: TextStyle(fontSize: 11, color: Colors.grey),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _contactCtrl,
                    decoration: const InputDecoration(
                      isDense: true,
                      labelText: 'Contact or Group Name',
                      hintText: 'e.g. Nelum UL',
                      border: OutlineInputBorder(),
                    ),
                    onSubmitted: (_) => _addAllowed(),
                  ),
                ),
                const SizedBox(width: 8),
                IconButton.filledTonal(
                  tooltip: 'Add Allowed Contact',
                  onPressed: _addAllowed,
                  icon: const Icon(Icons.add),
                ),
              ],
            ),
            const SizedBox(height: 8),
            if (_allowed.isEmpty)
              const Text(
                'No allowed contacts/groups added yet (auto-reply will wait for you).',
                style: TextStyle(fontSize: 12, color: Colors.grey),
              )
            else
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: _allowed
                    .map(
                      (name) => InputChip(
                        label: Text(name),
                        onDeleted: () =>
                            setState(() => _allowed.remove(name)),
                      ),
                    )
                    .toList(),
              ),
            const SizedBox(height: 12),
            Text(
              'Confidence Threshold: ${(_confidence * 100).round()}%',
              style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
            ),
            Slider(
              value: _confidence,
              min: 0.70,
              max: 0.95,
              divisions: 5,
              label: '${(_confidence * 100).round()}%',
              onChanged: (v) => setState(() => _confidence = v),
            ),
            DropdownButtonFormField<int>(
              initialValue: _cooldown,
              decoration: const InputDecoration(
                isDense: true,
                labelText: 'Anti-Loop Cooldown',
                border: OutlineInputBorder(),
              ),
              items: const [
                DropdownMenuItem(value: 2, child: Text('2 minutes')),
                DropdownMenuItem(value: 5, child: Text('5 minutes')),
                DropdownMenuItem(value: 15, child: Text('15 minutes')),
                DropdownMenuItem(value: 60, child: Text('1 hour')),
              ],
              onChanged: (v) {
                if (v != null) setState(() => _cooldown = v);
              },
            ),
            const SizedBox(height: 8),
            const Text(
              'Safety guard: Sensitive requests (OTP, bank, passwords, contracts) always pause and ask you.',
              style: TextStyle(fontSize: 11, color: Colors.orange),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: _saving ? null : _save,
          child: Text(_saving ? 'Saving...' : 'Save Rules'),
        ),
      ],
    );
  }
}
