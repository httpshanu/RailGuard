import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../models/railguard_models.dart';
import '../services/api_client.dart';
import '../services/sync_service.dart';
import '../theme/railguard_theme.dart';
import 'result_screen.dart';

class ScannerScreen extends StatefulWidget {
  const ScannerScreen({
    super.key,
    required this.syncService,
  });

  final SyncService syncService;

  @override
  State<ScannerScreen> createState() => _ScannerScreenState();
}

class _ScannerScreenState extends State<ScannerScreen> {
  final MobileScannerController _scannerController = MobileScannerController(
    detectionSpeed: DetectionSpeed.normal,
    facing: CameraFacing.back,
  );

  bool _isProcessing = false;
  bool _torchEnabled = false;
  String _selectedType = 'ENTRY';
  String? _selectedCheckpointCode;
  final _trainController = TextEditingController();

  @override
  void initState() {
    super.initState();
    _syncDefaultCheckpoint();
  }

  void _syncDefaultCheckpoint() {
    final matching = widget.syncService.checkpoints
        .where((c) => c.type == _selectedType)
        .toList();
    if (matching.isNotEmpty) {
      _selectedCheckpointCode = matching.first.code;
    } else if (widget.syncService.checkpoints.isNotEmpty) {
      _selectedCheckpointCode = widget.syncService.checkpoints.first.code;
    }
  }

  @override
  void dispose() {
    _scannerController.dispose();
    _trainController.dispose();
    super.dispose();
  }

  CheckpointInfo get _activeCheckpoint {
    final cps = widget.syncService.checkpoints;
    final found = cps.where((c) => c.code == _selectedCheckpointCode).toList();
    if (found.isNotEmpty) return found.first;
    return CheckpointInfo(
      code: _selectedType == 'ENTRY' ? 'G1' : 'OB1',
      name: _selectedType == 'ENTRY' ? 'Entry Gate' : 'Onboard',
      type: _selectedType,
    );
  }

  Future<void> _handleQr(String rawQr) async {
    if (_isProcessing) return;
    setState(() => _isProcessing = true);

    try {
      final outcome = await widget.syncService.verifyTicket(
        qr: rawQr.trim(),
        checkpoint: _activeCheckpoint,
        trainNo: _trainController.text,
      );
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => ResultScreen(outcome: outcome),
        ),
      );
    } finally {
      if (mounted) {
        setState(() => _isProcessing = false);
      }
    }
  }

  Future<void> _toggleTorch() async {
    await _scannerController.toggleTorch();
    if (mounted) {
      setState(() => _torchEnabled = !_torchEnabled);
    }
  }

  Future<void> _openManualEntry() async {
    final codeController = TextEditingController();
    var isLookupLoading = false;
    String? lookupError;
    List<Map<String, dynamic>>? lookupRecords;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            return Padding(
              padding: EdgeInsets.only(
                left: 16,
                right: 16,
                top: 16,
                bottom: MediaQuery.of(ctx).viewInsets.bottom + 20,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'Manual Code Entry',
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w700,
                      color: RailGuardColors.navy,
                    ),
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'Enter a 10-character verification code (online lookup) or paste a full RG1 QR string.',
                    style: TextStyle(
                      fontSize: 13,
                      color: RailGuardColors.mutedInk,
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: codeController,
                    textCapitalization: TextCapitalization.characters,
                    decoration: const InputDecoration(
                      labelText: 'Verification Code or RG1 QR',
                      hintText: 'e.g. MF2IKYEZLS',
                    ),
                  ),
                  const SizedBox(height: 12),
                  ElevatedButton(
                    onPressed: isLookupLoading
                        ? null
                        : () async {
                            final input = codeController.text.trim();
                            if (input.isEmpty) return;
                            if (input.startsWith('RG1.')) {
                              Navigator.of(ctx).pop();
                              await _handleQr(input);
                              return;
                            }
                            setSheetState(() {
                              isLookupLoading = true;
                              lookupError = null;
                              lookupRecords = null;
                            });
                            try {
                              final records =
                                  await widget.syncService.lookupByCode(input);
                              setSheetState(() => lookupRecords = records);
                            } on ApiException catch (e) {
                              setSheetState(() => lookupError = e.message);
                            } catch (e) {
                              setSheetState(
                                  () => lookupError = 'Lookup failed: $e');
                            } finally {
                              setSheetState(() => isLookupLoading = false);
                            }
                          },
                    child: isLookupLoading
                        ? const SizedBox(
                            height: 20,
                            width: 20,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : const Text('Verify / Look up'),
                  ),
                  if (lookupError != null) ...[
                    const SizedBox(height: 10),
                    Text(
                      lookupError!,
                      style: const TextStyle(
                        color: RailGuardColors.signalRed,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                  if (lookupRecords != null) ...[
                    const SizedBox(height: 12),
                    if (lookupRecords!.isEmpty)
                      const Text('No matching ticket records found.')
                    else
                      ...lookupRecords!.map(
                        (r) => Card(
                          margin: const EdgeInsets.only(bottom: 8),
                          child: ListTile(
                            title: Text(
                              '${r['serialNo'] ?? r['sn'] ?? 'Ticket'} · ${r['status'] ?? ''}',
                              style: const TextStyle(fontWeight: FontWeight.w700),
                            ),
                            subtitle: Text(
                              'QR not verified (manual lookup only)\n'
                              '${r['source'] ?? r['src'] ?? ''} → ${r['destination'] ?? r['dst'] ?? ''}',
                            ),
                            isThreeLine: true,
                          ),
                        ),
                      ),
                  ],
                ],
              ),
            );
          },
        );
      },
    );
    codeController.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isOnline = widget.syncService.isOnline;
    final checkpointsForType = widget.syncService.checkpoints
        .where((c) => c.type == _selectedType)
        .toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('Scan Ticket'),
        actions: [
          IconButton(
            tooltip: _torchEnabled ? 'Turn torch off' : 'Turn torch on',
            icon: Icon(_torchEnabled ? Icons.flash_on : Icons.flash_off),
            onPressed: _toggleTorch,
          ),
        ],
      ),
      body: Column(
        children: [
          Container(
            color: RailGuardColors.navy,
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
            child: Column(
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 10, vertical: 6),
                      decoration: BoxDecoration(
                        color: isOnline
                            ? RailGuardColors.signalGreen
                            : RailGuardColors.signalAmber,
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        isOnline ? 'Online' : 'Offline',
                        style: TextStyle(
                          color: isOnline ? Colors.white : RailGuardColors.ink,
                          fontWeight: FontWeight.w700,
                          fontSize: 12,
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: SegmentedButton<String>(
                        segments: const [
                          ButtonSegment(value: 'ENTRY', label: Text('ENTRY')),
                          ButtonSegment(
                              value: 'ONBOARD', label: Text('ONBOARD')),
                        ],
                        selected: {_selectedType},
                        onSelectionChanged: (sel) {
                          setState(() {
                            _selectedType = sel.first;
                            _syncDefaultCheckpoint();
                          });
                        },
                        style: ButtonStyle(
                          foregroundColor:
                              WidgetStateProperty.resolveWith((states) {
                            if (states.contains(WidgetState.selected)) {
                              return RailGuardColors.navy;
                            }
                            return Colors.white;
                          }),
                          backgroundColor:
                              WidgetStateProperty.resolveWith((states) {
                            if (states.contains(WidgetState.selected)) {
                              return Colors.white;
                            }
                            return RailGuardColors.navy;
                          }),
                        ),
                      ),
                    ),
                  ],
                ),
                if (checkpointsForType.isNotEmpty ||
                    _selectedType == 'ONBOARD') ...[
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      if (checkpointsForType.isNotEmpty)
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            value: _selectedCheckpointCode,
                            dropdownColor: RailGuardColors.surface,
                            decoration: const InputDecoration(
                              isDense: true,
                              contentPadding: EdgeInsets.symmetric(
                                  horizontal: 10, vertical: 8),
                            ),
                            items: checkpointsForType
                                .map(
                                  (cp) => DropdownMenuItem(
                                    value: cp.code,
                                    child: Text(
                                      '${cp.code} · ${cp.name}',
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                )
                                .toList(),
                            onChanged: (val) =>
                                setState(() => _selectedCheckpointCode = val),
                          ),
                        ),
                      if (_selectedType == 'ONBOARD') ...[
                        const SizedBox(width: 8),
                        SizedBox(
                          width: 120,
                          child: TextField(
                            controller: _trainController,
                            decoration: const InputDecoration(
                              isDense: true,
                              hintText: 'Train #',
                              contentPadding: EdgeInsets.symmetric(
                                  horizontal: 10, vertical: 8),
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ],
              ],
            ),
          ),
          Expanded(
            child: Stack(
              fit: StackFit.expand,
              children: [
                MobileScanner(
                  controller: _scannerController,
                  onDetect: (capture) {
                    if (_isProcessing) return;
                    for (final barcode in capture.barcodes) {
                      final raw = barcode.rawValue;
                      if (raw != null && raw.isNotEmpty) {
                        _handleQr(raw);
                        break;
                      }
                    }
                  },
                  errorBuilder: (context, error, child) {
                    return Center(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(
                              Icons.no_photography_outlined,
                              size: 48,
                              color: RailGuardColors.signalRed,
                            ),
                            const SizedBox(height: 12),
                            const Text(
                              'Camera access is off. Allow it in Settings, or enter the code.',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w600,
                                color: RailGuardColors.ink,
                              ),
                            ),
                            const SizedBox(height: 16),
                            ElevatedButton(
                              onPressed: _openManualEntry,
                              child: const Text('Enter code'),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
                Center(
                  child: Container(
                    width: 240,
                    height: 240,
                    decoration: BoxDecoration(
                      border: Border.all(
                        color: RailGuardColors.signalAmber,
                        width: 3,
                      ),
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                ),
                if (_isProcessing)
                  Container(
                    color: Colors.black45,
                    child: const Center(
                      child: CircularProgressIndicator(color: Colors.white),
                    ),
                  ),
              ],
            ),
          ),
          Container(
            color: RailGuardColors.surface,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            child: Row(
              children: [
                const Expanded(
                  child: Text(
                    'Point at ticket QR',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: RailGuardColors.ink,
                    ),
                  ),
                ),
                OutlinedButton(
                  onPressed: _openManualEntry,
                  child: const Text('Enter code'),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
