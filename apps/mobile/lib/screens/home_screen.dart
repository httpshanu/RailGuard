import 'package:flutter/material.dart';

import '../services/sync_service.dart';
import '../theme/railguard_theme.dart';
import 'device_settings_screen.dart';

class HomeScreen extends StatelessWidget {
  const HomeScreen({
    super.key,
    required this.syncService,
    required this.onOpenScanner,
    required this.onOpenSync,
    required this.onLoggedOut,
  });

  final SyncService syncService;
  final VoidCallback onOpenScanner;
  final VoidCallback onOpenSync;
  final VoidCallback onLoggedOut;

  @override
  Widget build(BuildContext context) {
    final isOnline = syncService.isOnline;
    final hasKeys = syncService.hasCachedKeys;
    final pendingCount = syncService.pendingCount;
    final offlineExceeded = syncService.isOfflineLimitExceeded;

    return Scaffold(
      appBar: AppBar(
        title: const Text('RailGuard TTE'),
        actions: [
          IconButton(
            tooltip: 'Device Info & Settings',
            icon: const Icon(Icons.settings_outlined),
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => DeviceSettingsScreen(
                    syncService: syncService,
                    onLoggedOut: onLoggedOut,
                  ),
                ),
              );
            },
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          await syncService.refreshConnectivity();
          if (syncService.isOnline) {
            await syncService.syncKeysAndRevocations();
          }
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            _ConnectivityBanner(isOnline: isOnline),
            const SizedBox(height: 12),
            if (!hasKeys) ...[
              _AlertCard(
                color: RailGuardColors.signalAmber,
                textColor: RailGuardColors.ink,
                icon: Icons.vpn_key_outlined,
                title: 'No verification keys cached',
                subtitle: 'Connect once to download verification keys.',
              ),
              const SizedBox(height: 12),
            ] else if (offlineExceeded) ...[
              const _AlertCard(
                color: RailGuardColors.signalRed,
                textColor: Colors.white,
                icon: Icons.timer_off_outlined,
                title: '72-hour offline limit exceeded',
                subtitle:
                    'Connect online to refresh keys and revocation list.',
              ),
              const SizedBox(height: 12),
            ],
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Sync Status',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: RailGuardColors.navy,
                      ),
                    ),
                    const SizedBox(height: 12),
                    _StatusRow(
                      label: 'Verification keys',
                      value: formatSyncAge(syncService.lastKeySyncAt),
                    ),
                    const SizedBox(height: 8),
                    _StatusRow(
                      label: 'Revocation list',
                      value: formatSyncAge(syncService.lastRevocationSyncAt),
                    ),
                    const SizedBox(height: 8),
                    _StatusRow(
                      label: 'Offline window remaining',
                      value: hasKeys
                          ? '${syncService.remainingOfflineTime.inHours}h '
                              '${syncService.remainingOfflineTime.inMinutes % 60}m'
                          : '0h 0m',
                    ),
                    const Divider(height: 24),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'Pending sync',
                              style: TextStyle(
                                fontSize: 14,
                                color: RailGuardColors.mutedInk,
                              ),
                            ),
                            Text(
                              '$pendingCount scans',
                              style: const TextStyle(
                                fontSize: 20,
                                fontWeight: FontWeight.w700,
                                color: RailGuardColors.ink,
                              ),
                            ),
                          ],
                        ),
                        OutlinedButton(
                          onPressed: onOpenSync,
                          child: const Text('View Sync'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            SizedBox(
              height: 56,
              child: ElevatedButton.icon(
                onPressed: onOpenScanner,
                icon: const Icon(Icons.qr_code_scanner),
                label: const Text('Scan Ticket QR'),
              ),
            ),
            const SizedBox(height: 16),
            Card(
              child: Column(
                children: [
                  ListTile(
                    minVerticalPadding: 14,
                    leading: const Icon(Icons.perm_device_information,
                        color: RailGuardColors.navy),
                    title: const Text('Device Information'),
                    subtitle: Text(
                      'Status: ${syncService.deviceStatus} · ${syncService.userEmail}',
                    ),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () {
                      Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => DeviceSettingsScreen(
                            syncService: syncService,
                            onLoggedOut: onLoggedOut,
                          ),
                        ),
                      );
                    },
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ConnectivityBanner extends StatelessWidget {
  const _ConnectivityBanner({required this.isOnline});
  final bool isOnline;

  @override
  Widget build(BuildContext context) {
    final color =
        isOnline ? RailGuardColors.signalGreen : RailGuardColors.signalAmber;
    final textColor = isOnline ? Colors.white : RailGuardColors.ink;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(6),
      ),
      child: Row(
        children: [
          Icon(
            isOnline ? Icons.wifi : Icons.wifi_off,
            color: textColor,
            size: 20,
          ),
          const SizedBox(width: 8),
          Text(
            isOnline ? 'Online — Live verification active' : 'Offline mode',
            style: TextStyle(
              color: textColor,
              fontWeight: FontWeight.w700,
              fontSize: 14,
            ),
          ),
        ],
      ),
    );
  }
}

class _AlertCard extends StatelessWidget {
  const _AlertCard({
    required this.color,
    required this.textColor,
    required this.icon,
    required this.title,
    required this.subtitle,
  });

  final Color color;
  final Color textColor;
  final IconData icon;
  final String title;
  final String subtitle;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(6),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: textColor),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: TextStyle(
                    color: textColor,
                    fontWeight: FontWeight.w700,
                    fontSize: 14,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  subtitle,
                  style: TextStyle(color: textColor, fontSize: 13),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _StatusRow extends StatelessWidget {
  const _StatusRow({required this.label, required this.value});
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          label,
          style: const TextStyle(fontSize: 14, color: RailGuardColors.mutedInk),
        ),
        Text(
          value,
          style: const TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w600,
            color: RailGuardColors.ink,
          ),
        ),
      ],
    );
  }
}
