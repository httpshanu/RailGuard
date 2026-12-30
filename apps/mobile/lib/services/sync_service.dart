import 'dart:convert';
import 'dart:io';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:uuid/uuid.dart';

import '../crypto/railguard_crypto.dart';
import '../db/local_store.dart';
import '../models/railguard_models.dart';
import 'api_client.dart';

class SyncService extends ChangeNotifier {
  SyncService({
    required ApiClient apiClient,
    required LocalStore localStore,
    required RailGuardCrypto crypto,
    required SharedPreferences prefs,
    Connectivity? connectivity,
  })  : _apiClient = apiClient,
        _localStore = localStore,
        _crypto = crypto,
        _prefs = prefs,
        _connectivity = connectivity ?? Connectivity();

  static const Duration offlineLimit = Duration(hours: 72);
  static const String defaultBaseUrl = 'http://10.0.2.2:4000/api/v1';

  static const _kAccessToken = 'auth_access_token';
  static const _kRefreshToken = 'auth_refresh_token';
  static const _kUserEmail = 'auth_user_email';
  static const _kUserRole = 'auth_user_role';
  static const _kDeviceId = 'device_id';
  static const _kDeviceStatus = 'device_status';
  static const _kBaseUrl = 'api_base_url';
  static const _kLastKeySyncMs = 'last_key_sync_ms';
  static const _kLastRevSyncMs = 'last_rev_sync_ms';
  static const _kCheckpointsJson = 'cached_checkpoints_json';

  final ApiClient _apiClient;
  final LocalStore _localStore;
  final RailGuardCrypto _crypto;
  final SharedPreferences _prefs;
  final Connectivity _connectivity;
  final Uuid _uuid = const Uuid();

  bool _isOnline = true;
  bool _isSyncing = false;
  int _pendingCount = 0;
  bool _hasCachedKeys = false;
  RevocationList? _revocationList;
  List<CheckpointInfo> _checkpoints = const [
    CheckpointInfo(code: 'G1', name: 'Gate 1 Entry', type: 'ENTRY'),
    CheckpointInfo(code: 'OB1', name: 'Onboard Coach Check', type: 'ONBOARD'),
  ];
  String? _lastError;

  bool get isOnline => _isOnline;
  bool get isSyncing => _isSyncing;
  int get pendingCount => _pendingCount;
  bool get hasCachedKeys => _hasCachedKeys;
  RevocationList? get revocationList => _revocationList;
  List<CheckpointInfo> get checkpoints => _checkpoints;
  String? get lastError => _lastError;

  bool get isLoggedIn =>
      (_prefs.getString(_kAccessToken) ?? '').isNotEmpty;

  String get userEmail => _prefs.getString(_kUserEmail) ?? '';
  String get userRole => _prefs.getString(_kUserRole) ?? 'TTE';
  String get deviceStatus => _prefs.getString(_kDeviceStatus) ?? 'PENDING';
  String get baseUrl => _prefs.getString(_kBaseUrl) ?? defaultBaseUrl;

  String get deviceId {
    var id = _prefs.getString(_kDeviceId);
    if (id == null || id.isEmpty) {
      id = _uuid.v4();
      _prefs.setString(_kDeviceId, id);
    }
    return id;
  }

  DateTime? get lastKeySyncAt {
    final ms = _prefs.getInt(_kLastKeySyncMs);
    return ms == null
        ? null
        : DateTime.fromMillisecondsSinceEpoch(ms, isUtc: true);
  }

  DateTime? get lastRevocationSyncAt {
    final ms = _prefs.getInt(_kLastRevSyncMs);
    return ms == null
        ? null
        : DateTime.fromMillisecondsSinceEpoch(ms, isUtc: true);
  }

  Duration? get offlineAge {
    final last = lastKeySyncAt;
    if (last == null) return null;
    return DateTime.now().toUtc().difference(last);
  }

  bool get isOfflineLimitExceeded {
    final age = offlineAge;
    if (age == null) return true;
    return age > offlineLimit;
  }

  Duration get remainingOfflineTime {
    final age = offlineAge;
    if (age == null) return Duration.zero;
    final remaining = offlineLimit - age;
    return remaining.isNegative ? Duration.zero : remaining;
  }

  Future<void> init() async {
    _apiClient.updateBaseUrl(baseUrl);
    _apiClient.setAccessToken(_prefs.getString(_kAccessToken));
    await _loadCachedState();
    await refreshConnectivity();
    _connectivity.onConnectivityChanged.listen((results) {
      _updateConnectivity(results);
    });
  }

  Future<void> _loadCachedState() async {
    _pendingCount = await _localStore.getPendingScanCount();
    _hasCachedKeys = await _localStore.hasCachedKeys();
    _revocationList = await _localStore.getRevocationList();
    final cpJson = _prefs.getString(_kCheckpointsJson);
    if (cpJson != null && cpJson.isNotEmpty) {
      try {
        final decoded = jsonDecode(cpJson) as List<dynamic>;
        final parsed = decoded
            .whereType<Map<String, dynamic>>()
            .map(CheckpointInfo.fromJson)
            .toList();
        if (parsed.isNotEmpty) {
          _checkpoints = parsed;
        }
      } on FormatException {
        // Keep default checkpoints if cached JSON is corrupt.
      }
    }
    notifyListeners();
  }

  Future<void> refreshConnectivity() async {
    final results = await _connectivity.checkConnectivity();
    _updateConnectivity(results);
  }

  void _updateConnectivity(List<ConnectivityResult> results) {
    final online = results.any((r) => r != ConnectivityResult.none);
    if (online != _isOnline) {
      _isOnline = online;
      notifyListeners();
    }
  }

  Future<void> updateBaseUrl(String url) async {
    await _prefs.setString(_kBaseUrl, url.trim());
    _apiClient.updateBaseUrl(url);
    notifyListeners();
  }

  Future<void> login({
    required String email,
    required String password,
    String? customBaseUrl,
  }) async {
    if (customBaseUrl != null && customBaseUrl.trim().isNotEmpty) {
      await updateBaseUrl(customBaseUrl);
    }
    final res = await _apiClient.login(email: email, password: password);
    await _prefs.setString(_kAccessToken, res.accessToken);
    await _prefs.setString(_kRefreshToken, res.refreshToken);
    await _prefs.setString(_kUserEmail, email.trim());
    await _prefs.setString(_kUserRole, res.role);

    try {
      final status = await _apiClient.registerDevice(
        deviceId: deviceId,
        label: 'Android TTE (${Platform.operatingSystemVersion})',
      );
      await _prefs.setString(_kDeviceStatus, status);
    } on ApiException {
      // Device registration may already exist or require admin approval later.
    }

    await syncKeysAndRevocations();
    notifyListeners();
  }

  Future<void> logout() async {
    await _prefs.remove(_kAccessToken);
    await _prefs.remove(_kRefreshToken);
    _apiClient.setAccessToken(null);
    // Saved scans are intentionally kept in LocalStore per UI_UX_SPEC section 6.
    notifyListeners();
  }

  Future<void> syncKeysAndRevocations() async {
    if (!isLoggedIn) return;
    _lastError = null;
    try {
      final keys = await _apiClient.fetchPublicKeys();
      if (keys.isNotEmpty) {
        await _localStore.replacePublicKeys(keys);
        _hasCachedKeys = true;
        await _prefs.setInt(
          _kLastKeySyncMs,
          DateTime.now().toUtc().millisecondsSinceEpoch,
        );
      }

      final keyMap = await _localStore.getPublicKeys();
      final revResponse = await _apiClient.fetchRevocations();
      final cachedIat = _revocationList?.iat;
      RevocationList verifiedRev;
      if (revResponse.rgrevQr != null) {
        verifiedRev = await _crypto.verifyRevocationListQr(
          rgrevQr: revResponse.rgrevQr!,
          publicKeys: keyMap,
          cachedIat: cachedIat,
        );
      } else if (revResponse.payloadBase64Url != null &&
          revResponse.signatureBase64Url != null) {
        verifiedRev = await _crypto.verifyRevocationListParts(
          payloadBase64Url: revResponse.payloadBase64Url!,
          signatureBase64Url: revResponse.signatureBase64Url!,
          publicKeys: keyMap,
          cachedIat: cachedIat,
        );
      } else {
        throw const RevocationVerifyException('Empty revocation payload');
      }

      await _localStore.saveRevocationList(verifiedRev);
      _revocationList = verifiedRev;
      await _prefs.setInt(
        _kLastRevSyncMs,
        DateTime.now().toUtc().millisecondsSinceEpoch,
      );

      final cps = await _apiClient.fetchCheckpoints();
      if (cps.isNotEmpty) {
        _checkpoints = cps;
        await _prefs.setString(
          _kCheckpointsJson,
          jsonEncode(
            cps
                .map((c) => {'code': c.code, 'name': c.name, 'type': c.type})
                .toList(),
          ),
        );
      }
    } on ApiException catch (e) {
      _lastError = e.message;
      rethrow;
    } on RevocationVerifyException catch (e) {
      _lastError = e.message;
      rethrow;
    } finally {
      notifyListeners();
    }
  }

  /// Verifies a scanned QR string, using online API when available and
  /// falling back to offline cryptographic + local usage verification.
  Future<VerificationOutcome> verifyTicket({
    required String qr,
    required CheckpointInfo checkpoint,
    String? trainNo,
  }) async {
    final eventId = _uuid.v4();
    final now = DateTime.now().toUtc();
    final publicKeys = await _localStore.getPublicKeys();
    final revList = await _localStore.getRevocationList();

    // Run local verification first to extract verificationCode and catch
    // immediate offline issues or provide instant fallback.
    var localOutcome = await _crypto.verifyTicketOffline(
      qr: qr,
      publicKeys: publicKeys,
      revocationList: revList,
      eventId: eventId,
    );

    if (localOutcome.result == VerifyResultCode.offlineVerified &&
        localOutcome.ticket != null) {
      final usageDecision = await _localStore.evaluateLocalUsage(
        tid: localOutcome.ticket!.tid,
        checkpointCode: checkpoint.code,
        checkpointType: checkpoint.type,
        deviceId: deviceId,
        trainNo: trainNo,
        now: now,
      );
      if (usageDecision.result != VerifyResultCode.offlineVerified) {
        localOutcome = VerificationOutcome(
          eventId: eventId,
          result: usageDecision.result,
          signatureValid: true,
          isOffline: true,
          ticket: localOutcome.ticket,
          verificationCode: localOutcome.verificationCode,
          checkpointCode: checkpoint.code,
          previousScanSummary: usageDecision.previousScanSummary,
          revocationListAge: revList?.age,
        );
      }
    }

    final eventPayload = <String, dynamic>{
      'eventId': eventId,
      'deviceId': deviceId,
      'qr': qr,
      'checkpointCode': checkpoint.code,
      if (trainNo != null && trainNo.trim().isNotEmpty)
        'trainNo': trainNo.trim(),
      'deviceTime': now.toIso8601String(),
      'offlineResult': localOutcome.result.apiValue,
    };

    if (_isOnline && isLoggedIn) {
      try {
        final onlineOutcome = await _apiClient.verifyOnline(
          scanEvent: eventPayload,
          verificationCode: localOutcome.verificationCode,
        );

        if (onlineOutcome.ticket != null) {
          await _localStore.recordLocalUsage(
            tid: onlineOutcome.ticket!.tid,
            checkpointCode: checkpoint.code,
            checkpointType: checkpoint.type,
            deviceId: deviceId,
            trainNo: trainNo,
            scannedAt: now,
          );
        }

        await _localStore.saveScanRecord(
          PendingScanRecord(
            eventId: eventId,
            payloadJson: jsonEncode(eventPayload),
            syncState: SyncState.synced,
            result: onlineOutcome.result,
            checkpointCode: checkpoint.code,
            trainNo: trainNo,
            ticketSn: onlineOutcome.ticket?.sn,
            ticketRoute: onlineOutcome.ticket != null
                ? '${onlineOutcome.ticket!.src} -> ${onlineOutcome.ticket!.dst}'
                : null,
            createdAt: now,
            syncedAt: now,
          ),
        );
        _pendingCount = await _localStore.getPendingScanCount();
        notifyListeners();
        return onlineOutcome;
      } on ApiException catch (e) {
        if (e.isUnauthorized) {
          _lastError = e.message;
        }
        // Fall through to offline queueing on network/server failure.
      }
    }

    // Record local usage if signature was valid so subsequent offline scans
    // detect duplicates/rechecks.
    if (localOutcome.signatureValid && localOutcome.ticket != null) {
      await _localStore.recordLocalUsage(
        tid: localOutcome.ticket!.tid,
        checkpointCode: checkpoint.code,
        checkpointType: checkpoint.type,
        deviceId: deviceId,
        trainNo: trainNo,
        scannedAt: now,
      );
    }

    await _localStore.saveScanRecord(
      PendingScanRecord(
        eventId: eventId,
        payloadJson: jsonEncode(eventPayload),
        syncState: SyncState.pending,
        result: localOutcome.result,
        checkpointCode: checkpoint.code,
        trainNo: trainNo,
        ticketSn: localOutcome.ticket?.sn,
        ticketRoute: localOutcome.ticket != null
            ? '${localOutcome.ticket!.src} -> ${localOutcome.ticket!.dst}'
            : null,
        createdAt: now,
      ),
    );
    _pendingCount = await _localStore.getPendingScanCount();
    notifyListeners();

    return VerificationOutcome(
      eventId: eventId,
      result: localOutcome.result,
      signatureValid: localOutcome.signatureValid,
      isOffline: true,
      ticket: localOutcome.ticket,
      verificationCode: localOutcome.verificationCode,
      checkpointCode: checkpoint.code,
      previousScanSummary: localOutcome.previousScanSummary,
      revocationListAge: revList?.age,
    );
  }

  /// Uploads pending/failed scans in batches of up to 100.
  Future<int> syncPendingScans() async {
    if (_isSyncing || !isLoggedIn) return 0;
    _isSyncing = true;
    _lastError = null;
    notifyListeners();

    var totalSynced = 0;
    try {
      while (true) {
        final batch = await _localStore.getPendingAndFailedScans(limit: 100);
        if (batch.isEmpty) break;

        final eventIds = batch.map((e) => e.eventId).toList();
        try {
          await _apiClient.syncBatch(
            batchId: _uuid.v4(),
            deviceId: deviceId,
            events: batch.map((e) => e.toEventMap()).toList(),
          );
          await _localStore.markScansSynced(eventIds);
          totalSynced += batch.length;
        } on ApiException catch (e) {
          await _localStore.markScansFailed(eventIds, e.message);
          _lastError = e.message;
          break;
        }
      }
      _pendingCount = await _localStore.getPendingScanCount();
      return totalSynced;
    } finally {
      _isSyncing = false;
      notifyListeners();
    }
  }

  Future<List<Map<String, dynamic>>> lookupByCode(String code) {
    return _apiClient.lookupByCode(code);
  }

  Future<List<PendingScanRecord>> getHistory() => _localStore.getScanHistory();

  Future<List<PendingScanRecord>> getPendingScans() =>
      _localStore.getPendingAndFailedScans(limit: 200);
}
