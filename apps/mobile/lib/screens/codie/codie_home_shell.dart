import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../providers/api_provider.dart';
import '../../providers/auth_provider.dart';
import '../../providers/codie_provider.dart';
import '../../providers/credentials_provider.dart';
import '../../providers/repos_provider.dart';
import '../../providers/tasks_provider.dart';
import '../dashboard/dashboard_screen.dart';
import 'codie_chat_tab.dart';
import 'inbox_screen.dart';
import 'reminders_tab.dart';

class CodieHomeShell extends ConsumerStatefulWidget {
  final int initialTab;

  const CodieHomeShell({
    super.key,
    this.initialTab = 0,
  });

  @override
  ConsumerState<CodieHomeShell> createState() => _CodieHomeShellState();
}

class _CodieHomeShellState extends ConsumerState<CodieHomeShell> {
  late int _currentIndex;

  @override
  void initState() {
    super.initState();
    _currentIndex = widget.initialTab.clamp(0, 3);
  }

  @override
  void didUpdateWidget(covariant CodieHomeShell oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialTab != oldWidget.initialTab) {
      _currentIndex = widget.initialTab.clamp(0, 3);
    }
  }

  void _refreshAll() {
    ref.invalidate(backendHealthProvider);
    ref.invalidate(connectedReposProvider);
    ref.invalidate(credentialsProvider);
    ref.invalidate(tasksProvider);
    ref.invalidate(assistantMessagesProvider);
    ref.invalidate(remindersProvider);
    ref.invalidate(memoriesProvider);
    ref.invalidate(artifactsProvider);
    ref.invalidate(personalFilesProvider);
    ref.invalidate(connectorStatusProvider);
    ref.invalidate(inboxDigestProvider);
    ref.invalidate(calendarEventsProvider);
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authStateProvider);
    if (authState.status == AuthStatus.initial) {
      return const Scaffold(
        body: Center(child: CircularProgressIndicator()),
      );
    }

    final user = authState.user;

    return Scaffold(
      appBar: AppBar(
        title: const Row(
          children: [
            Icon(Icons.auto_awesome, color: Colors.blueAccent),
            SizedBox(width: 8),
            Text('Codie'),
          ],
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.psychology_outlined),
            tooltip: 'Codie Memory',
            onPressed: () => context.push('/memories'),
          ),
          IconButton(
            icon: const Icon(Icons.bar_chart_outlined),
            tooltip: 'Usage & Alerts',
            onPressed: () => context.push('/usage'),
          ),
          IconButton(
            icon: const Icon(Icons.refresh),
            tooltip: 'Refresh Status',
            onPressed: _refreshAll,
          ),
          if (user != null)
            IconButton(
              icon: const Icon(Icons.logout),
              tooltip: 'Sign Out',
              onPressed: () => ref.read(authStateProvider.notifier).signOut(),
            ),
        ],
      ),
      body: switch (_currentIndex) {
        0 => CodieChatTab(
            onOpenPlans: () => setState(() => _currentIndex = 3),
            onOpenCoding: () => setState(() => _currentIndex = 1),
          ),
        1 => const DashboardBody(),
        2 => const InboxTabBody(),
        _ => const RemindersTab(),
      },
      bottomNavigationBar: NavigationBar(
        selectedIndex: _currentIndex,
        onDestinationSelected: (idx) => setState(() => _currentIndex = idx),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.auto_awesome_outlined),
            selectedIcon: Icon(Icons.auto_awesome),
            label: 'Codie',
          ),
          NavigationDestination(
            icon: Icon(Icons.terminal_outlined),
            selectedIcon: Icon(Icons.terminal),
            label: 'Coding',
          ),
          NavigationDestination(
            icon: Icon(Icons.inbox_outlined),
            selectedIcon: Icon(Icons.inbox),
            label: 'Inbox',
          ),
          NavigationDestination(
            icon: Icon(Icons.event_note_outlined),
            selectedIcon: Icon(Icons.event_note),
            label: 'Plans',
          ),
        ],
      ),
    );
  }
}
