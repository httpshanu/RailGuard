import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'crypto/railguard_crypto.dart';
import 'db/local_store.dart';
import 'screens/history_screen.dart';
import 'screens/home_screen.dart';
import 'screens/login_screen.dart';
import 'screens/pending_sync_screen.dart';
import 'screens/scanner_screen.dart';
import 'services/api_client.dart';
import 'services/sync_service.dart';
import 'theme/railguard_theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final prefs = await SharedPreferences.getInstance();
  final localStore = LocalStore();
  final crypto = RailGuardCrypto();
  final apiClient = ApiClient(baseUrl: SyncService.defaultBaseUrl);
  final syncService = SyncService(
    apiClient: apiClient,
    localStore: localStore,
    crypto: crypto,
    prefs: prefs,
  );
  await syncService.init();

  runApp(RailGuardApp(syncService: syncService));
}

class RailGuardApp extends StatefulWidget {
  const RailGuardApp({super.key, required this.syncService});

  final SyncService syncService;

  @override
  State<RailGuardApp> createState() => _RailGuardAppState();
}

class _RailGuardAppState extends State<RailGuardApp> {
  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: widget.syncService,
      builder: (context, _) {
        return MaterialApp(
          title: 'RailGuard TTE',
          debugShowCheckedModeBanner: false,
          theme: RailGuardTheme.build(),
          home: widget.syncService.isLoggedIn
              ? MainShell(syncService: widget.syncService)
              : LoginScreen(
                  syncService: widget.syncService,
                  onLoginSuccess: () => setState(() {}),
                ),
        );
      },
    );
  }
}

class MainShell extends StatefulWidget {
  const MainShell({super.key, required this.syncService});

  final SyncService syncService;

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> {
  int _currentIndex = 0;

  @override
  Widget build(BuildContext context) {
    final pages = [
      HomeScreen(
        syncService: widget.syncService,
        onOpenScanner: () => setState(() => _currentIndex = 1),
        onOpenSync: () => setState(() => _currentIndex = 3),
        onLoggedOut: () => setState(() {}),
      ),
      ScannerScreen(syncService: widget.syncService),
      HistoryScreen(syncService: widget.syncService),
      PendingSyncScreen(syncService: widget.syncService),
    ];

    return Scaffold(
      body: pages[_currentIndex],
      bottomNavigationBar: BottomNavigationBar(
        currentIndex: _currentIndex,
        onTap: (idx) => setState(() => _currentIndex = idx),
        items: [
          const BottomNavigationBarItem(
            icon: Icon(Icons.home_outlined),
            activeIcon: Icon(Icons.home),
            label: 'Home',
          ),
          const BottomNavigationBarItem(
            icon: Icon(Icons.qr_code_scanner),
            label: 'Scan',
          ),
          const BottomNavigationBarItem(
            icon: Icon(Icons.history),
            label: 'History',
          ),
          BottomNavigationBarItem(
            icon: Badge(
              isLabelVisible: widget.syncService.pendingCount > 0,
              label: Text('${widget.syncService.pendingCount}'),
              child: const Icon(Icons.sync),
            ),
            label: 'Sync',
          ),
        ],
      ),
    );
  }
}
