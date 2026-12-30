import 'dart:convert';

import 'package:intl/intl.dart';
import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

import '../models/railguard_models.dart';

class LocalUsageDecision {
  const LocalUsageDecision({
    required this.result,
    this.previousScanSummary,
  });

  final VerifyResultCode result;
  final String? previousScanSummary;
}

class LocalStore {
  LocalStore({Database? database}) : _db = database;

  static const int _dbVersion = 1;
  static const String _dbName = 'railguard_tte.db';

  Database? _db;

  Future<Database> get database async {
    if (_db != null) return _db!;
    final dbPath = await getDatabasesPath();
    final fullPath = p.join(dbPath, _dbName);
    _db = await openDatabase(
      fullPath,
      version: _dbVersion,
      onCreate: _onCreate,
    );
    return _db!;
  }

  Future<void> _onCreate(Database db, int version) async {
    await db.execute('''
      CREATE TABLE public_keys (
        kid TEXT PRIMARY KEY,
        public_key TEXT NOT NULL,
        status TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )
    ''');

    await db.execute('''
      CREATE TABLE revocation_list (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        iat INTEGER NOT NULL,
        kid TEXT NOT NULL,
        cancelled_tids TEXT NOT NULL,
        revoked_kids TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )
    ''');

    await db.execute('''
      CREATE TABLE local_ticket_usage (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tid TEXT NOT NULL,
        checkpoint_code TEXT NOT NULL,
        checkpoint_type TEXT NOT NULL,
        train_no TEXT,
        device_id TEXT NOT NULL,
        scanned_at INTEGER NOT NULL
      )
    ''');
    await db.execute(
      'CREATE INDEX idx_usage_tid ON local_ticket_usage (tid, scanned_at DESC)',
    );

    await db.execute('''
      CREATE TABLE pending_scans (
        event_id TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL,
        sync_state TEXT NOT NULL,
        result TEXT NOT NULL,
        checkpoint_code TEXT NOT NULL,
        train_no TEXT,
        ticket_sn TEXT,
        ticket_route TEXT,
        error_message TEXT,
        created_at INTEGER NOT NULL,
        synced_at INTEGER
      )
    ''');
    await db.execute(
      'CREATE INDEX idx_pending_sync ON pending_scans (sync_state, created_at ASC)',
    );
  }

  Future<void> close() async {
    final db = _db;
    if (db != null) {
      await db.close();
      _db = null;
    }
  }

  // --- Public Keys ---

  Future<void> replacePublicKeys(List<PublicKeyRecord> keys) async {
    final db = await database;
    final now = DateTime.now().toUtc().millisecondsSinceEpoch;
    await db.transaction((txn) async {
      await txn.delete('public_keys');
      for (final key in keys) {
        await txn.insert(
          'public_keys',
          {
            'kid': key.kid,
            'public_key': key.publicKeyBase64Url,
            'status': key.status.apiValue,
            'updated_at': now,
          },
          conflictAlgorithm: ConflictAlgorithm.replace,
        );
      }
    });
  }

  Future<Map<String, PublicKeyRecord>> getPublicKeys() async {
    final db = await database;
    final rows = await db.query('public_keys');
    final map = <String, PublicKeyRecord>{};
    for (final row in rows) {
      final kid = row['kid'] as String;
      map[kid] = PublicKeyRecord(
        kid: kid,
        publicKeyBase64Url: row['public_key'] as String,
        status: KeyStatus.fromString(row['status'] as String),
        updatedAt: DateTime.fromMillisecondsSinceEpoch(
          row['updated_at'] as int,
          isUtc: true,
        ),
      );
    }
    return map;
  }

  Future<bool> hasCachedKeys() async {
    final db = await database;
    final count = Sqflite.firstIntValue(
      await db.rawQuery('SELECT COUNT(*) FROM public_keys'),
    );
    return (count ?? 0) > 0;
  }

  // --- Revocation List ---

  Future<void> saveRevocationList(RevocationList list) async {
    final db = await database;
    final existing = await getRevocationList();
    if (existing != null && list.iat < existing.iat) {
      throw StateError(
        'Cannot overwrite revocation list with older iat (${list.iat} < ${existing.iat})',
      );
    }
    await db.insert(
      'revocation_list',
      {
        'id': 1,
        'iat': list.iat,
        'kid': list.kid,
        'cancelled_tids': jsonEncode(list.cancelledTids.toList()),
        'revoked_kids': jsonEncode(list.revokedKids.toList()),
        'updated_at': list.updatedAt.toUtc().millisecondsSinceEpoch,
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<RevocationList?> getRevocationList() async {
    final db = await database;
    final rows = await db.query('revocation_list', where: 'id = 1', limit: 1);
    if (rows.isEmpty) return null;
    final row = rows.first;
    final cancelled =
        (jsonDecode(row['cancelled_tids'] as String) as List<dynamic>)
            .whereType<String>()
            .toSet();
    final revokedKids =
        (jsonDecode(row['revoked_kids'] as String) as List<dynamic>)
            .whereType<String>()
            .toSet();
    return RevocationList(
      iat: row['iat'] as int,
      kid: row['kid'] as String,
      cancelledTids: cancelled,
      revokedKids: revokedKids,
      updatedAt: DateTime.fromMillisecondsSinceEpoch(
        row['updated_at'] as int,
        isUtc: true,
      ),
    );
  }

  // --- Local Ticket Usage ---

  Future<LocalUsageDecision> evaluateLocalUsage({
    required String tid,
    required String checkpointCode,
    required String checkpointType,
    required String deviceId,
    String? trainNo,
    DateTime? now,
  }) async {
    final db = await database;
    final rows = await db.query(
      'local_ticket_usage',
      where: 'tid = ?',
      whereArgs: [tid],
      orderBy: 'scanned_at DESC',
    );

    if (rows.isEmpty) {
      return const LocalUsageDecision(result: VerifyResultCode.offlineVerified);
    }

    final currentMs = (now ?? DateTime.now().toUtc()).millisecondsSinceEpoch;
    final latest = rows.first;
    final latestTime = DateTime.fromMillisecondsSinceEpoch(
      latest['scanned_at'] as int,
    ).toLocal();
    final summary =
        '${DateFormat('HH:mm').format(latestTime)} ${latest['checkpoint_code']}';

    // Rule 1: Same device, within 10 minutes of its previous scan, same checkpoint -> RECHECK
    for (final row in rows) {
      final scannedAt = row['scanned_at'] as int;
      final diffMs = currentMs - scannedAt;
      if (row['device_id'] == deviceId &&
          row['checkpoint_code'] == checkpointCode &&
          diffMs >= 0 &&
          diffMs <= const Duration(minutes: 10).inMilliseconds) {
        return LocalUsageDecision(
          result: VerifyResultCode.recheck,
          previousScanSummary: summary,
        );
      }
    }

    // Rule 2: ENTRY checkpoint and ticket already used at ENTRY -> ALREADY_USED
    if (checkpointType.toUpperCase() == 'ENTRY') {
      final usedAtEntry = rows.any(
        (r) => (r['checkpoint_type'] as String).toUpperCase() == 'ENTRY',
      );
      if (usedAtEntry) {
        return LocalUsageDecision(
          result: VerifyResultCode.alreadyUsed,
          previousScanSummary: summary,
        );
      }
    }

    // Rule 3: ONBOARD checkpoint and already scanned onboard on same train -> RECHECK
    if (checkpointType.toUpperCase() == 'ONBOARD') {
      final usedOnboardSameTrain = rows.any(
        (r) =>
            (r['checkpoint_type'] as String).toUpperCase() == 'ONBOARD' &&
            (trainNo == null || trainNo.isEmpty || r['train_no'] == trainNo),
      );
      if (usedOnboardSameTrain) {
        return LocalUsageDecision(
          result: VerifyResultCode.recheck,
          previousScanSummary: summary,
        );
      }
    }

    return const LocalUsageDecision(result: VerifyResultCode.offlineVerified);
  }

  Future<void> recordLocalUsage({
    required String tid,
    required String checkpointCode,
    required String checkpointType,
    required String deviceId,
    String? trainNo,
    DateTime? scannedAt,
  }) async {
    final db = await database;
    await db.insert('local_ticket_usage', {
      'tid': tid,
      'checkpoint_code': checkpointCode,
      'checkpoint_type': checkpointType.toUpperCase(),
      'train_no': trainNo,
      'device_id': deviceId,
      'scanned_at':
          (scannedAt ?? DateTime.now().toUtc()).millisecondsSinceEpoch,
    });
  }

  // --- Pending Scans & History ---

  Future<void> saveScanRecord(PendingScanRecord record) async {
    final db = await database;
    await db.insert(
      'pending_scans',
      {
        'event_id': record.eventId,
        'payload_json': record.payloadJson,
        'sync_state': record.syncState.apiValue,
        'result': record.result.apiValue,
        'checkpoint_code': record.checkpointCode,
        'train_no': record.trainNo,
        'ticket_sn': record.ticketSn,
        'ticket_route': record.ticketRoute,
        'error_message': record.errorMessage,
        'created_at': record.createdAt.toUtc().millisecondsSinceEpoch,
        'synced_at': record.syncedAt?.toUtc().millisecondsSinceEpoch,
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<List<PendingScanRecord>> getPendingAndFailedScans({
    int limit = 100,
  }) async {
    final db = await database;
    final rows = await db.query(
      'pending_scans',
      where: 'sync_state IN (?, ?)',
      whereArgs: [SyncState.pending.apiValue, SyncState.failed.apiValue],
      orderBy: 'created_at ASC',
      limit: limit,
    );
    return rows.map(_mapScanRow).toList();
  }

  Future<List<PendingScanRecord>> getScanHistory({int limit = 100}) async {
    final db = await database;
    final rows = await db.query(
      'pending_scans',
      orderBy: 'created_at DESC',
      limit: limit,
    );
    return rows.map(_mapScanRow).toList();
  }

  Future<int> getPendingScanCount() async {
    final db = await database;
    final count = Sqflite.firstIntValue(
      await db.rawQuery(
        'SELECT COUNT(*) FROM pending_scans WHERE sync_state IN (?, ?)',
        [SyncState.pending.apiValue, SyncState.failed.apiValue],
      ),
    );
    return count ?? 0;
  }

  Future<void> markScansSynced(List<String> eventIds) async {
    if (eventIds.isEmpty) return;
    final db = await database;
    final now = DateTime.now().toUtc().millisecondsSinceEpoch;
    final placeholders = List.filled(eventIds.length, '?').join(',');
    await db.rawUpdate(
      'UPDATE pending_scans SET sync_state = ?, synced_at = ?, error_message = NULL '
      'WHERE event_id IN ($placeholders)',
      [SyncState.synced.apiValue, now, ...eventIds],
    );
  }

  Future<void> markScansFailed(List<String> eventIds, String error) async {
    if (eventIds.isEmpty) return;
    final db = await database;
    final placeholders = List.filled(eventIds.length, '?').join(',');
    await db.rawUpdate(
      'UPDATE pending_scans SET sync_state = ?, error_message = ? '
      'WHERE event_id IN ($placeholders)',
      [SyncState.failed.apiValue, error, ...eventIds],
    );
  }

  PendingScanRecord _mapScanRow(Map<String, dynamic> row) {
    return PendingScanRecord(
      eventId: row['event_id'] as String,
      payloadJson: row['payload_json'] as String,
      syncState: SyncState.fromString(row['sync_state'] as String),
      result: VerifyResultCode.fromString(row['result'] as String),
      checkpointCode: row['checkpoint_code'] as String,
      trainNo: row['train_no'] as String?,
      ticketSn: row['ticket_sn'] as String?,
      ticketRoute: row['ticket_route'] as String?,
      errorMessage: row['error_message'] as String?,
      createdAt: DateTime.fromMillisecondsSinceEpoch(
        row['created_at'] as int,
        isUtc: true,
      ),
      syncedAt: row['synced_at'] != null
          ? DateTime.fromMillisecondsSinceEpoch(
              row['synced_at'] as int,
              isUtc: true,
            )
          : null,
    );
  }
}
