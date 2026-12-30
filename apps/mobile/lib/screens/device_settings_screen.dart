import 'package:flutter/material.dart';

import '../services/sync_service.dart';
import '../theme/railguard_theme.dart';

class DeviceSettingsScreen extends StatefulWidget {
  const DeviceSettingsScreen({
    super.key,
    required this.syncService,
    required this.onLoggedOut,
  });

  final SyncService syncService;
  final VoidCallback onLoggedOut;

  @override
  State<DeviceSettingsScreen> createState() => _DeviceSettingsScreenState();
}

class _DeviceSettingsScreenState extends State<DeviceSettingsScreen> {
  late final TextEditingController _serverController;
  bool _syncing = false;
  String? _statusMessage;

  @override
  void initState() {
    super.initState();
    _serverController =
        TextEditingController(text: widget.syncService.baseUrl);
  }

  @override
  void dispose() {
    _serverController.dispose();
    super.dispose();
  }

  Future<void> _syncNow() async {
    setState(() {
      _syncing = true;
      _statusMessage = null;
    });
    try {
      await widget.syncService.updateBaseUrl(_serverController.text);
      await widget.syncService.syncKeysAndRevocations();
      setState(() => _statusMessage = 'Keys and revocation list updated.');
    } catch (e) {
      setState(() => _statusMessage = 'Sync failed: $e');
    } finally {
      if (mounted) {
        setState(() => _syncing = false);
      }
    }
  }

  Future<void> _logout() async {
    await widget.syncService.logout();
    if (mounted) {
      Navigator.of(context).popUntil((route) => route.isFirst);
      widget.onLoggedOut();
    }
  }

  @override
  Widget build(BuildContext context) {
    final sync = widget.syncService;
    return Scaffold(
      appBar: AppBar(title: const Text('Device & Settings')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Device Information',
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                      color: RailGuardColors.navy,
                    ),
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'Device ID',
                    style: TextStyle(
                        fontSize: 12, color: RailGuardColors.mutedInk),
                  ),
                  const SizedBox(height: 2),
                  SelectableText(
                    sync.deviceId,
                    style: RailGuardTheme.monoStyle.copyWith(fontSize: 13),
                  ),
                  const SizedBox(height: 12),
                  _InfoRow(label: 'Approval Status', value: sync.deviceStatus),
                  const SizedBox(height: 8),
                  _InfoRow(label: 'Signed-in User', value: sync.userEmail),
                  const SizedBox(height: 8),
                  _InfoRow(label: 'Role', value: sync.userRole),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Offline Verification Limit (72h)',
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                      color: RailGuardColors.navy,
                    ),
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'Devices must sync keys and the revocation list at least once every 72 hours. Scans made offline are queued locally until synced.',
                    style: TextStyle(
                        fontSize: 13, color: RailGuardColors.mutedInk),
                  ),
                  const SizedBox(height: 12),
                  _InfoRow(
                    label: 'Last Key Sync',
                    value: formatSyncAge(sync.lastKeySyncAt),
                  ),
                  const SizedBox(height: 8),
                  _InfoRow(
                    label: 'Last Revocation Sync',
                    value: formatSyncAge(sync.lastRevocationSyncAt),
                  ),
                  const SizedBox(height: 8),
                  _InfoRow(
                    label: 'Remaining Window',
                    value: sync.hasCachedKeys
                        ? '${sync.remainingOfflineTime.inHours}h '
                            '${sync.remainingOfflineTime.inMinutes % 60}m'
                        : '0h 0m (sync required)',
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'Server Configuration',
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                      color: RailGuardColors.navy,
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _serverController,
                    keyboardType: TextInputType.url,
                    decoration: const InputDecoration(
                      labelText: 'API Base URL',
                    ),
                  ),
                  const SizedBox(height: 12),
                  ElevatedButton.icon(
                    onPressed: _syncing ? null : _syncNow,
                    icon: _syncing
                        ? const SizedBox(
                            height: 18,
                            width: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : const Icon(Icons.sync),
                    label: const Text('Sync Keys & Revocations Now'),
                  ),
                  if (_statusMessage != null) ...[
                    const SizedBox(height: 8),
                    Text(
                      _statusMessage!,
                      style: const TextStyle(
                        fontSize: 13,
                        color: RailGuardColors.ink,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          const SizedBox(height: 24),
          OutlinedButton.icon(
            onPressed: _logout,
            style: OutlinedButton.styleFrom(
              foregroundColor: RailGuardColors.signalRed,
              side: const BorderSide(color: RailGuardColors.signalRed),
            ),
            icon: const Icon(Icons.logout),
            label: const Text('Sign out (keeps saved scans)'),
          ),
        ],
      ),
    );
  }
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.label, required this.value});
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          label,
          style: const TextStyle(fontSize: 13, color: RailGuardColors.mutedInk),
        ),
        Flexible(
          child: Text(
            value,
            textAlign: TextAlign.end,
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w600,
              color: RailGuardColors.ink,
            ),
          ),
        ),
      ],
    );
  }
}
