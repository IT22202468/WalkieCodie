import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:go_router/go_router.dart';
import '../../core/ui/app_messenger.dart';
import '../../models/codie_models.dart';
import '../../models/provider_models.dart';
import '../../providers/codie_provider.dart';
import '../../providers/credentials_provider.dart';
import '../../providers/repos_provider.dart';
import '../../widgets/markdown_doc_view.dart';
import '../../widgets/state_views.dart';
import 'inbox_screen.dart';
import 'personal_files_screen.dart';

class CodieChatTab extends ConsumerStatefulWidget {
  final VoidCallback? onOpenPlans;
  final VoidCallback? onOpenCoding;

  const CodieChatTab({
    super.key,
    this.onOpenPlans,
    this.onOpenCoding,
  });

  @override
  ConsumerState<CodieChatTab> createState() => _CodieChatTabState();
}

class _CodieChatTabState extends ConsumerState<CodieChatTab> {
  final TextEditingController _inputController = TextEditingController();
  final ScrollController _scrollController = ScrollController();

  static const List<String> _starterPrompts = [
    'Give me my briefing',
    'Explain OAuth 2.0 flow in a diagram',
    'Remind me tomorrow at 9am to review sprint goals',
    'Remember that I prefer concise summaries',
  ];

  @override
  void dispose() {
    _inputController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  Future<void> _send([String? overrideText]) async {
    final text = (overrideText ?? _inputController.text).trim();
    if (text.isEmpty) return;

    final selectedRepo = ref.read(selectedRepoProvider);
    if (overrideText == null) {
      _inputController.clear();
    }

    try {
      await ref.read(codieChatSendingProvider.notifier).sendMessage(
            message: text,
            repoId: selectedRepo?.id,
          );
      if (mounted && _scrollController.hasClients) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (_scrollController.hasClients) {
            _scrollController.animateTo(
              _scrollController.position.maxScrollExtent,
              duration: const Duration(milliseconds: 250),
              curve: Curves.easeOut,
            );
          }
        });
      }
    } catch (err) {
      if (!mounted) return;
      showAppSnackBar(
        context,
        'Codie request failed: ${formatApiError(err)}',
        isError: true,
      );
    }
  }

  Future<void> _openAiPicker() async {
    await showModalBottomSheet<void>(
      context: context,
      builder: (_) => const _ChatAiPickerSheet(),
    );
  }

  Future<void> _openFilesSheet() async {
    await showModalBottomSheet<void>(
      context: context,
      builder: (_) => const _ChatFileAttachSheet(),
    );
  }

  @override
  Widget build(BuildContext context) {
    final messagesAsync = ref.watch(assistantMessagesProvider);
    final isSending = ref.watch(codieChatSendingProvider);
    final selectedRepo = ref.watch(selectedRepoProvider);
    final chatPref = ref.watch(chatAiPreferenceProvider);
    final attachedFile = ref.watch(attachedChatFileProvider);
    final colorScheme = Theme.of(context).colorScheme;
    final modelBadge = chatPref.provider == null
        ? 'AI: Auto'
        : 'AI: ${formatProviderModelBadge(chatPref.provider, chatPref.model)}';

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
          child: Row(
            children: [
              Expanded(
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      InputChip(
                        avatar: const Icon(Icons.tune, size: 16),
                        label: Text(
                          modelBadge,
                          style: const TextStyle(fontSize: 12),
                        ),
                        onPressed: isSending ? null : _openAiPicker,
                      ),
                      const SizedBox(width: 8),
                      if (selectedRepo != null) ...[
                        InputChip(
                          avatar: const Icon(Icons.folder_outlined, size: 16),
                          label: Text(selectedRepo.fullName),
                          onPressed: widget.onOpenCoding,
                        ),
                        const SizedBox(width: 8),
                      ],
                      ..._starterPrompts.map(
                        (prompt) => Padding(
                          padding: const EdgeInsets.only(right: 8),
                          child: ActionChip(
                            label: Text(prompt, style: const TextStyle(fontSize: 12)),
                            onPressed: isSending ? null : () => _send(prompt),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              IconButton(
                icon: const Icon(Icons.delete_sweep_outlined, size: 20),
                tooltip: 'Clear Codie chat',
                onPressed: isSending
                    ? null
                    : () async {
                        await ref.read(codieChatSendingProvider.notifier).clearChat();
                      },
              ),
            ],
          ),
        ),
        const Divider(height: 1),
        Expanded(
          child: messagesAsync.when(
            data: (messages) {
              if (messages.isEmpty) {
                return Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24.0),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.auto_awesome,
                          size: 48,
                          color: colorScheme.primary,
                        ),
                        const SizedBox(height: 12),
                        const Text(
                          'Hey, I\'m Codie.',
                          style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                        ),
                        const SizedBox(height: 6),
                        const Text(
                          'Ask for a briefing, set future reminders, save personal notes, or tell me to build or fix something in a repo.',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: Colors.grey),
                        ),
                      ],
                    ),
                  ),
                );
              }

              return ListView.builder(
                controller: _scrollController,
                padding: const EdgeInsets.all(16),
                itemCount: messages.length,
                itemBuilder: (context, index) {
                  return _MessageBubble(
                    message: messages[index],
                    onOpenPlans: widget.onOpenPlans,
                  );
                },
              );
            },
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (err, _) => Padding(
              padding: const EdgeInsets.all(16),
              child: ErrorStateCard(
                title: 'Could not load Codie chat',
                message: formatApiError(err),
                onRetry: () => ref.invalidate(assistantMessagesProvider),
              ),
            ),
          ),
        ),
        SafeArea(
          top: false,
          child: Container(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
            decoration: BoxDecoration(
              color: colorScheme.surface,
              border: Border(top: BorderSide(color: colorScheme.outlineVariant)),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (attachedFile != null) ...[
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: InputChip(
                      avatar: const Icon(Icons.description_outlined, size: 16),
                      label: Text(
                        'Attached: ${attachedFile.name}',
                        overflow: TextOverflow.ellipsis,
                      ),
                      deleteIcon: const Icon(Icons.close, size: 16),
                      onDeleted: isSending
                          ? null
                          : () => ref.read(attachedChatFileProvider.notifier).clear(),
                    ),
                  ),
                ],
                Row(
                  children: [
                    IconButton(
                      onPressed: isSending ? null : _openFilesSheet,
                      icon: const Icon(Icons.attach_file),
                      tooltip: 'Attach or manage documents',
                    ),
                    Expanded(
                      child: TextField(
                        controller: _inputController,
                        textInputAction: TextInputAction.send,
                        onSubmitted: isSending ? null : (_) => _send(),
                        minLines: 1,
                        maxLines: 3,
                        decoration: InputDecoration(
                          hintText: 'Ask Codie anything or schedule a plan...',
                          filled: true,
                          fillColor: colorScheme.surfaceContainerHighest.withValues(alpha: 0.45),
                          contentPadding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 10,
                          ),
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(20),
                            borderSide: BorderSide.none,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    IconButton.filled(
                      onPressed: isSending ? null : () => _send(),
                      icon: isSending
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Colors.white,
                              ),
                            )
                          : const Icon(Icons.send),
                      tooltip: 'Send to Codie',
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _MessageBubble extends ConsumerWidget {
  final AssistantMessageModel message;
  final VoidCallback? onOpenPlans;

  const _MessageBubble({
    required this.message,
    this.onOpenPlans,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final isUser = message.isUser;
    final colorScheme = Theme.of(context).colorScheme;
    final bubbleColor = isUser
        ? colorScheme.primaryContainer
        : colorScheme.surfaceContainerHighest;

    return Align(
      alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        constraints: const BoxConstraints(maxWidth: 520),
        margin: const EdgeInsets.only(bottom: 12),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: bubbleColor,
          borderRadius: BorderRadius.circular(14),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Wrap(
              spacing: 6,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Text(
                  isUser ? 'You' : 'Codie',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.bold,
                    color: colorScheme.primary,
                  ),
                ),
                if (!isUser && message.intent != 'chat')
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                    decoration: BoxDecoration(
                      color: colorScheme.primary.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      message.intent,
                      style: TextStyle(fontSize: 10, color: colorScheme.primary),
                    ),
                  ),
                if (!isUser && message.provider != null)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                    decoration: BoxDecoration(
                      color: colorScheme.secondaryContainer.withValues(alpha: 0.7),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      formatProviderModelBadge(message.provider, message.model),
                      style: TextStyle(
                        fontSize: 10,
                        color: colorScheme.onSecondaryContainer,
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 4),
            Text(message.content),
            if (!isUser && message.executedSteps.isNotEmpty) ...[
              const SizedBox(height: 8),
              Wrap(
                spacing: 6,
                runSpacing: 4,
                children: message.executedSteps
                    .asMap()
                    .entries
                    .map(
                      (entry) => Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: colorScheme.primary.withValues(alpha: 0.09),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Text(
                          '${entry.key + 1}. ${entry.value.summary}',
                          style: TextStyle(
                            fontSize: 11,
                            color: colorScheme.primary,
                          ),
                        ),
                      ),
                    )
                    .toList(),
              ),
            ],
            if (!isUser && message.linkedTaskId != null) ...[
              const SizedBox(height: 8),
              FilledButton.tonalIcon(
                onPressed: () => context.push('/task/${message.linkedTaskId}'),
                icon: const Icon(Icons.terminal, size: 16),
                label: const Text('Open Coding Task'),
              ),
            ],
            if (!isUser && message.linkedReminderId != null && onOpenPlans != null) ...[
              const SizedBox(height: 8),
              FilledButton.tonalIcon(
                onPressed: onOpenPlans,
                icon: const Icon(Icons.event_note, size: 16),
                label: const Text('View in Plans'),
              ),
            ],
            if (!isUser && message.linkedMemoryId != null) ...[
              const SizedBox(height: 8),
              OutlinedButton.icon(
                onPressed: () => context.push('/memories'),
                icon: const Icon(Icons.psychology_outlined, size: 16),
                label: const Text('Manage Memories'),
              ),
            ],
            if (!isUser && message.linkedArtifactId != null) ...[
              const SizedBox(height: 8),
              _InlineArtifactPreview(
                artifactId: message.linkedArtifactId!,
                ref: ref,
              ),
            ],
            if (!isUser && message.linkedFileId != null) ...[
              const SizedBox(height: 8),
              _InlinePersonalFilePreview(
                fileId: message.linkedFileId!,
                ref: ref,
              ),
            ],
            if (!isUser && message.linkedInboxItemId != null) ...[
              const SizedBox(height: 8),
              _InlineInboxDraftCard(
                inboxItemId: message.linkedInboxItemId!,
                ref: ref,
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _ChatAiPickerSheet extends ConsumerStatefulWidget {
  const _ChatAiPickerSheet();

  @override
  ConsumerState<_ChatAiPickerSheet> createState() => _ChatAiPickerSheetState();
}

class _ChatAiPickerSheetState extends ConsumerState<_ChatAiPickerSheet> {
  String _selectedProvider = '';
  String _selectedModel = '';

  @override
  void initState() {
    super.initState();
    final pref = ref.read(chatAiPreferenceProvider);
    _selectedProvider = pref.provider ?? '';
    _selectedModel = pref.model ?? '';
  }

  @override
  Widget build(BuildContext context) {
    final modelOptions = chatModelsForProvider(
      _selectedProvider.isEmpty ? null : _selectedProvider,
    );
    final validModel = modelOptions.any((m) => m.id == _selectedModel)
        ? _selectedModel
        : '';

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              'Codie AI Service & Model',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 6),
            const Text(
              'Choose which AI provider and model answers chat questions.',
              style: TextStyle(color: Colors.grey, fontSize: 13),
            ),
            const SizedBox(height: 16),
            DropdownButtonFormField<String>(
              initialValue: _selectedProvider,
              decoration: const InputDecoration(
                labelText: 'AI Service',
                border: OutlineInputBorder(),
              ),
              items: const [
                DropdownMenuItem(value: '', child: Text('Auto (Best Connected)')),
                DropdownMenuItem(
                  value: geminiAntigravityProviderId,
                  child: Text('Gemini (Google AI Pro)'),
                ),
                DropdownMenuItem(
                  value: claudeRoutineProviderId,
                  child: Text('Claude (Max / API Key)'),
                ),
                DropdownMenuItem(
                  value: githubCopilotProviderId,
                  child: Text('GitHub Copilot (Models API)'),
                ),
              ],
              onChanged: (val) {
                if (val == null) return;
                setState(() {
                  _selectedProvider = val;
                  _selectedModel = '';
                });
              },
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              key: ValueKey('chat-model-$_selectedProvider-$validModel'),
              initialValue: validModel,
              isExpanded: true,
              decoration: const InputDecoration(
                labelText: 'Model',
                border: OutlineInputBorder(),
              ),
              items: modelOptions
                  .map(
                    (m) => DropdownMenuItem<String>(
                      value: m.id,
                      child: Text(m.label, overflow: TextOverflow.ellipsis),
                    ),
                  )
                  .toList(),
              onChanged: _selectedProvider.isEmpty
                  ? null
                  : (val) {
                      if (val != null) {
                        setState(() => _selectedModel = val);
                      }
                    },
            ),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: () {
                ref.read(chatAiPreferenceProvider.notifier).setSelection(
                      provider: _selectedProvider,
                      model: validModel,
                    );
                Navigator.of(context).pop();
              },
              child: const Text('Apply'),
            ),
          ],
        ),
      ),
    );
  }
}

class _InlineArtifactPreview extends StatelessWidget {
  final String artifactId;
  final WidgetRef ref;

  const _InlineArtifactPreview({
    required this.artifactId,
    required this.ref,
  });

  @override
  Widget build(BuildContext context) {
    final artifactAsync = ref.watch(artifactDetailProvider(artifactId));
    final colorScheme = Theme.of(context).colorScheme;

    return InkWell(
      borderRadius: BorderRadius.circular(10),
      onTap: () => context.push('/artifacts/$artifactId'),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: colorScheme.surface,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: colorScheme.outlineVariant),
        ),
        child: artifactAsync.when(
          data: (artifact) {
            if (artifact.isDiagram &&
                artifact.renderedSvg != null &&
                artifact.renderedSvg!.trim().isNotEmpty) {
              return Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(
                    height: 180,
                    width: double.infinity,
                    child: ClipRect(
                      child: SvgPicture.string(
                        artifact.renderedSvg!,
                        fit: BoxFit.contain,
                      ),
                    ),
                  ),
                  const SizedBox(height: 6),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Text(
                          artifact.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      const Text(
                        'Tap to zoom',
                        style: TextStyle(fontSize: 11, color: Colors.blueAccent),
                      ),
                    ],
                  ),
                ],
              );
            }

            if (artifact.isDiagram) {
              return Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    artifact.sourceContent,
                    maxLines: 6,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontFamily: 'monospace', fontSize: 11),
                  ),
                  const SizedBox(height: 4),
                  const Text(
                    'Tap to expand diagram / commit',
                    style: TextStyle(fontSize: 11, color: Colors.blueAccent),
                  ),
                ],
              );
            }

            final snippet = artifact.sourceContent.length > 360
                ? '${artifact.sourceContent.substring(0, 357)}...'
                : artifact.sourceContent;
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                MarkdownDocView(markdown: snippet),
                const SizedBox(height: 6),
                const Text(
                  'Tap to open full doc / export',
                  style: TextStyle(fontSize: 11, color: Colors.blueAccent),
                ),
              ],
            );
          },
          loading: () => const Row(
            children: [
              SizedBox(
                width: 16,
                height: 16,
                child: CircularProgressIndicator(strokeWidth: 2),
              ),
              SizedBox(width: 8),
              Text('Loading preview...', style: TextStyle(fontSize: 12)),
            ],
          ),
          error: (_, _) => const Row(
            children: [
              Icon(Icons.description_outlined, size: 16),
              SizedBox(width: 6),
              Text(
                'Open generated doc / diagram',
                style: TextStyle(fontSize: 12, color: Colors.blueAccent),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _InlinePersonalFilePreview extends StatelessWidget {
  final String fileId;
  final WidgetRef ref;

  const _InlinePersonalFilePreview({
    required this.fileId,
    required this.ref,
  });

  @override
  Widget build(BuildContext context) {
    final fileAsync = ref.watch(personalFileDetailProvider(fileId));
    final colorScheme = Theme.of(context).colorScheme;

    return InkWell(
      borderRadius: BorderRadius.circular(10),
      onTap: () => context.push('/files/$fileId'),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: colorScheme.surface,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: colorScheme.outlineVariant),
        ),
        child: fileAsync.when(
          data: (file) {
            final snippet = file.textContent.length > 340
                ? '${file.textContent.substring(0, 337)}...'
                : file.textContent;
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(Icons.description_outlined, size: 16, color: Colors.blueAccent),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        '${file.name} • v${file.version}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                    IconButton(
                      visualDensity: VisualDensity.compact,
                      icon: const Icon(Icons.copy_outlined, size: 16),
                      tooltip: 'Copy text',
                      onPressed: () async {
                        await Clipboard.setData(
                          ClipboardData(text: file.textContent),
                        );
                        if (context.mounted) {
                          showAppSnackBar(context, 'Copied "${file.name}".');
                        }
                      },
                    ),
                  ],
                ),
                const SizedBox(height: 4),
                MarkdownDocView(markdown: snippet),
                const SizedBox(height: 4),
                const Text(
                  'Tap to view / edit full file',
                  style: TextStyle(fontSize: 11, color: Colors.blueAccent),
                ),
              ],
            );
          },
          loading: () => const Row(
            children: [
              SizedBox(
                width: 16,
                height: 16,
                child: CircularProgressIndicator(strokeWidth: 2),
              ),
              SizedBox(width: 8),
              Text('Loading file...', style: TextStyle(fontSize: 12)),
            ],
          ),
          error: (_, _) => const Text(
            'Tap to open updated file',
            style: TextStyle(fontSize: 12, color: Colors.blueAccent),
          ),
        ),
      ),
    );
  }
}

class _InlineInboxDraftCard extends StatelessWidget {
  final String inboxItemId;
  final WidgetRef ref;

  const _InlineInboxDraftCard({
    required this.inboxItemId,
    required this.ref,
  });

  @override
  Widget build(BuildContext context) {
    final digestAsync = ref.watch(inboxDigestProvider);
    final colorScheme = Theme.of(context).colorScheme;

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: colorScheme.surface,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: colorScheme.outlineVariant),
      ),
      child: digestAsync.when(
        data: (digest) {
          InboxItemModel? matched;
          for (final item in digest.items) {
            if (item.id == inboxItemId) {
              matched = item;
              break;
            }
          }
          if (matched == null) {
            return OutlinedButton.icon(
              onPressed: () => context.push('/inbox'),
              icon: const Icon(Icons.inbox_outlined, size: 16),
              label: const Text('Open Inbox Draft'),
            );
          }

          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Icon(
                    Icons.drafts_outlined,
                    size: 16,
                    color: Colors.blueAccent,
                  ),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      matched.draftSubject ??
                          matched.subjectOrChat ??
                          'Email Draft',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  Chip(
                    visualDensity: VisualDensity.compact,
                    label: Text(
                      matched.status.toUpperCase(),
                      style: const TextStyle(fontSize: 10),
                    ),
                  ),
                ],
              ),
              if (matched.senderEmail != null) ...[
                const SizedBox(height: 2),
                Text(
                  'To: ${matched.senderEmail}',
                  style: TextStyle(
                    fontSize: 11,
                    color: colorScheme.onSurfaceVariant,
                  ),
                ),
              ],
              if (matched.draftReply != null) ...[
                const SizedBox(height: 6),
                Text(
                  matched.draftReply!,
                  maxLines: 4,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 12),
                ),
              ],
              const SizedBox(height: 8),
              if (!matched.isSent)
                FilledButton.icon(
                  onPressed: () async {
                    if (matched!.channel == 'whatsapp') {
                      final sent = await showApproveAndReplyWhatsAppDialog(
                        context,
                        ref,
                        matched,
                      );
                      if (sent != null && context.mounted) {
                        showAppSnackBar(
                          context,
                          'Sent WhatsApp reply to ${sent.sender}.',
                        );
                      }
                      return;
                    }
                    final sent = await showApproveAndSendEmailDialog(
                      context,
                      ref,
                      matched,
                    );
                    if (sent != null && context.mounted) {
                      showAppSnackBar(
                        context,
                        'Sent email to ${sent.senderEmail ?? sent.sender}.',
                      );
                    }
                  },
                  icon: Icon(
                    matched.channel == 'whatsapp' ? Icons.reply : Icons.send,
                    size: 16,
                  ),
                  label: Text(
                    matched.channel == 'whatsapp'
                        ? 'Approve & Reply'
                        : 'Approve & Send',
                  ),
                )
              else
                Text(
                  matched.channel == 'whatsapp'
                      ? 'WhatsApp reply sent'
                      : 'Email sent',
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: Colors.green,
                  ),
                ),
            ],
          );
        },
        loading: () => const Row(
          children: [
            SizedBox(
              width: 16,
              height: 16,
              child: CircularProgressIndicator(strokeWidth: 2),
            ),
            SizedBox(width: 8),
            Text('Loading email draft...', style: TextStyle(fontSize: 12)),
          ],
        ),
        error: (_, _) => OutlinedButton.icon(
          onPressed: () => context.push('/inbox'),
          icon: const Icon(Icons.inbox_outlined, size: 16),
          label: const Text('Review Draft in Inbox'),
        ),
      ),
    );
  }
}

class _ChatFileAttachSheet extends ConsumerWidget {
  const _ChatFileAttachSheet();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final filesAsync = ref.watch(personalFilesProvider);

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              'Attach Document',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 4),
            const Text(
              'Upload a .pdf, .docx, .md, or .txt file, or paste text so Codie can check, summarize, or update it.',
              style: TextStyle(fontSize: 13, color: Colors.grey),
            ),
            const SizedBox(height: 14),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                FilledButton.icon(
                  onPressed: () async {
                    final nav = Navigator.of(context);
                    final uploaded = await pickAndUploadPersonalFile(context, ref);
                    if (uploaded != null) {
                      ref.read(attachedChatFileProvider.notifier).attach(uploaded);
                      if (nav.mounted) nav.pop();
                    }
                  },
                  icon: const Icon(Icons.upload_file, size: 18),
                  label: const Text('Upload Document'),
                ),
                FilledButton.tonalIcon(
                  onPressed: () async {
                    Navigator.of(context).pop();
                    final created = await showPastePersonalFileDialog(context);
                    if (created != null) {
                      ref.read(attachedChatFileProvider.notifier).attach(created);
                    }
                  },
                  icon: const Icon(Icons.note_add_outlined, size: 18),
                  label: const Text('Paste Text'),
                ),
                OutlinedButton.icon(
                  onPressed: () {
                    Navigator.of(context).pop();
                    context.push('/files');
                  },
                  icon: const Icon(Icons.folder_outlined, size: 18),
                  label: const Text('Manage All'),
                ),
              ],
            ),
            const SizedBox(height: 12),
            filesAsync.when(
              data: (files) {
                if (files.isEmpty) {
                  return const Text(
                    'No documents saved yet.',
                    style: TextStyle(color: Colors.grey, fontSize: 12),
                  );
                }
                return Column(
                  children: files.take(3).map((file) {
                    return ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      leading: const Icon(Icons.description_outlined, size: 18),
                      title: Text('${file.name} (v${file.version})'),
                      subtitle: const Text('Tap to attach to this prompt'),
                      trailing: const Icon(Icons.add_circle_outline, size: 18),
                      onTap: () {
                        ref.read(attachedChatFileProvider.notifier).attach(file);
                        Navigator.of(context).pop();
                      },
                    );
                  }).toList(),
                );
              },
              loading: () => const LinearProgressIndicator(),
              error: (_, _) => const SizedBox.shrink(),
            ),
          ],
        ),
      ),
    );
  }
}
