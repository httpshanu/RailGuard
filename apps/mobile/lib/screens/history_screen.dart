import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../models/railguard_models.dart';
import '../services/sync_service.dart';
import '../theme/railguard_theme.dart';

class HistoryScreen extends StatefulWidget {
  const HistoryScreen({super.key, required this.syncService});

  final SyncService syncService;

  @override
  State<HistoryScreen> createState() => _HistoryScreenState();
}

class _HistoryScreenState extends State<HistoryScreen> {
  late Future<List<PendingScanRecord>> _future;

  @override
  void initState() {
    super.initState();
    _future = widget.syncService.getHistory();
  }

  void _reload() {
    setState(() {
      _future = widget.syncService.getHistory();
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Scan History'),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            icon: const Icon(Icons.refresh),
            onPressed: _reload,
          ),
        ],
      ),
      body: FutureBuilder<List<PendingScanRecord>>(
        future: _future,
        builder: (context, snapshot) {
          if (snapshot.connectionState == ConnectionState.waiting) {
            return const Center(child: CircularProgressIndicator());
          }
          final items = snapshot.data ?? const [];
          if (items.isEmpty) {
            return const Center(
              child: Text(
                'No scans recorded on this device yet.',
                style: TextStyle(color: RailGuardColors.mutedInk, fontSize: 15),
              ),
            );
          }

          return RefreshIndicator(
            onRefresh: () async => _reload(),
            child: ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: items.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, index) {
                final item = items[index];
                final badgeColor = _badgeColor(item.result);
                final badgeTextColor = _badgeTextColor(item.result);
                final timeStr =
                    DateFormat('dd MMM HH:mm').format(item.createdAt.toLocal());

                return Card(
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 8, vertical: 4),
                              decoration: BoxDecoration(
                                color: badgeColor,
                                borderRadius: BorderRadius.circular(4),
                              ),
                              child: Text(
                                item.result.apiValue,
                                style: TextStyle(
                                  color: badgeTextColor,
                                  fontWeight: FontWeight.w700,
                                  fontSize: 12,
                                ),
                              ),
                            ),
                            Text(
                              '${item.syncState.apiValue} · $timeStr',
                              style: const TextStyle(
                                fontSize: 12,
                                color: RailGuardColors.mutedInk,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Text(
                          item.ticketRoute ?? 'Unverified / Malformed QR',
                          style: const TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w700,
                            color: RailGuardColors.ink,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          'Checkpoint: ${item.checkpointCode}'
                          '${item.ticketSn != null ? ' · ${item.ticketSn}' : ''}',
                          style: RailGuardTheme.monoStyle.copyWith(
                            fontSize: 12,
                            color: RailGuardColors.mutedInk,
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),
          );
        },
      ),
    );
  }

  Color _badgeColor(VerifyResultCode code) {
    switch (code) {
      case VerifyResultCode.valid:
      case VerifyResultCode.offlineVerified:
        return RailGuardColors.signalGreen;
      case VerifyResultCode.recheck:
      case VerifyResultCode.suspicious:
      case VerifyResultCode.unknownKey:
        return RailGuardColors.signalAmber;
      default:
        return RailGuardColors.signalRed;
    }
  }

  Color _badgeTextColor(VerifyResultCode code) {
    switch (code) {
      case VerifyResultCode.recheck:
      case VerifyResultCode.suspicious:
      case VerifyResultCode.unknownKey:
        return RailGuardColors.ink;
      default:
        return Colors.white;
    }
  }
}
