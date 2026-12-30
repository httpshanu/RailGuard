import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../models/railguard_models.dart';
import '../services/sync_service.dart';
import '../theme/railguard_theme.dart';

class PendingSyncScreen extends StatefulWidget {
  const PendingSyncScreen({super.key, required this.syncService});

  final SyncService syncService;

  @override
  State<PendingSyncScreen> createState() => _PendingSyncScreenState();
}

class _PendingSyncScreenState extends State<PendingSyncScreen> {
  List<PendingScanRecord> _items = const [];
  bool _loading = true;
  String? _feedback;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final items = await widget.syncService.getPendingScans();
    if (mounted) {
      setState(() {
        _items = items;
        _loading = false;
      });
    }
  }

  Future<void> _retrySync() async {
    setState(() => _feedback = null);
    await widget.syncService.refreshConnectivity();
    if (!widget.syncService.isOnline) {
      setState(() {
        _feedback =
            '${_items.length} scans are saved on this phone. Retry when online.';
      });
      return;
    }

    final synced = await widget.syncService.syncPendingScans();
    await _load();
    if (mounted) {
      setState(() {
        if (widget.syncService.lastError != null) {
          _feedback =
              '${_items.length} scans are saved on this phone. Retry when online.';
        } else {
          _feedback = 'Synced $synced scan(s) to server.';
        }
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final isSyncing = widget.syncService.isSyncing;

    return Scaffold(
      appBar: AppBar(title: const Text('Pending Sync')),
      body: Column(
        children: [
          Container(
            width: double.infinity,
            color: RailGuardColors.surface,
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  '${_items.length} pending scan(s) on this phone',
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                    color: RailGuardColors.navy,
                  ),
                ),
                if (_feedback != null) ...[
                  const SizedBox(height: 6),
                  Text(
                    _feedback!,
                    style: const TextStyle(
                      fontSize: 13,
                      color: RailGuardColors.ink,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
                const SizedBox(height: 12),
                ElevatedButton.icon(
                  onPressed: isSyncing ? null : _retrySync,
                  icon: isSyncing
                      ? const SizedBox(
                          height: 18,
                          width: 18,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : const Icon(Icons.cloud_upload_outlined),
                  label: const Text('Retry Sync'),
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _items.isEmpty
                    ? const Center(
                        child: Text(
                          'All scans are synced.',
                          style: TextStyle(
                            color: RailGuardColors.mutedInk,
                            fontSize: 15,
                          ),
                        ),
                      )
                    : RefreshIndicator(
                        onRefresh: _load,
                        child: ListView.separated(
                          padding: const EdgeInsets.all(16),
                          itemCount: _items.length,
                          separatorBuilder: (_, __) =>
                              const SizedBox(height: 10),
                          itemBuilder: (context, index) {
                            final item = _items[index];
                            final timeStr = DateFormat('dd MMM HH:mm')
                                .format(item.createdAt.toLocal());
                            return Card(
                              child: ListTile(
                                title: Text(
                                  '${item.result.apiValue} · ${item.ticketRoute ?? 'QR Scan'}',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w700,
                                    fontSize: 14,
                                  ),
                                ),
                                subtitle: Text(
                                  '${item.syncState.apiValue} · ${item.checkpointCode} · $timeStr'
                                  '${item.errorMessage != null ? '\n${item.errorMessage}' : ''}',
                                ),
                                isThreeLine: item.errorMessage != null,
                              ),
                            );
                          },
                        ),
                      ),
          ),
        ],
      ),
    );
  }
}
