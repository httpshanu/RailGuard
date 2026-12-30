import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import '../models/railguard_models.dart';

class ApiException implements Exception {
  const ApiException({
    required this.message,
    this.statusCode,
    this.code,
    this.isUnauthorized = false,
  });

  final String message;
  final int? statusCode;
  final String? code;
  final bool isUnauthorized;

  @override
  String toString() => 'ApiException($statusCode, $code): $message';
}

class LoginResponse {
  const LoginResponse({
    required this.accessToken,
    required this.refreshToken,
    required this.role,
  });

  final String accessToken;
  final String refreshToken;
  final String role;
}

class RevocationPayloadResponse {
  const RevocationPayloadResponse({
    this.rgrevQr,
    this.payloadBase64Url,
    this.signatureBase64Url,
  });

  final String? rgrevQr;
  final String? payloadBase64Url;
  final String? signatureBase64Url;
}

class ApiClient {
  ApiClient({
    required String baseUrl,
    http.Client? httpClient,
    Duration timeout = const Duration(seconds: 8),
  })  : _baseUrl = _normalizeBaseUrl(baseUrl),
        _client = httpClient ?? http.Client(),
        _timeout = timeout;

  String _baseUrl;
  String? _accessToken;
  final http.Client _client;
  final Duration _timeout;

  String get baseUrl => _baseUrl;

  void updateBaseUrl(String baseUrl) {
    _baseUrl = _normalizeBaseUrl(baseUrl);
  }

  void setAccessToken(String? token) {
    _accessToken = token;
  }

  static String _normalizeBaseUrl(String url) {
    final trimmed = url.trim();
    return trimmed.endsWith('/')
        ? trimmed.substring(0, trimmed.length - 1)
        : trimmed;
  }

  Map<String, String> _headers({bool authenticated = true}) {
    final headers = <String, String>{
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
    if (authenticated && _accessToken != null && _accessToken!.isNotEmpty) {
      headers['Authorization'] = 'Bearer $_accessToken';
    }
    return headers;
  }

  Future<dynamic> _request(
    String method,
    String path, {
    Map<String, dynamic>? body,
    bool authenticated = true,
  }) async {
    final uri = Uri.parse('$_baseUrl$path');
    final headers = _headers(authenticated: authenticated);
    final encodedBody = body != null ? jsonEncode(body) : null;

    final http.Response response;
    try {
      switch (method) {
        case 'GET':
          response = await _client.get(uri, headers: headers).timeout(_timeout);
          break;
        case 'POST':
          response = await _client
              .post(uri, headers: headers, body: encodedBody)
              .timeout(_timeout);
          break;
        default:
          throw UnsupportedError('Unsupported method: $method');
      }
    } on TimeoutException {
      throw const ApiException(message: 'Request timed out');
    } on SocketException catch (e) {
      throw ApiException(message: 'Network error: ${e.message}');
    } on http.ClientException catch (e) {
      throw ApiException(message: 'Connection error: ${e.message}');
    }

    if (response.statusCode == 401) {
      throw const ApiException(
        message: 'Sign in again. Saved scans are kept.',
        statusCode: 401,
        code: 'UNAUTHORIZED',
        isUnauthorized: true,
      );
    }

    dynamic decoded;
    if (response.body.isNotEmpty) {
      try {
        decoded = jsonDecode(response.body);
      } on FormatException {
        decoded = null;
      }
    }

    if (response.statusCode < 200 || response.statusCode >= 300) {
      final errMap = decoded is Map<String, dynamic> ? decoded : null;
      throw ApiException(
        message: (errMap?['message'] as String?) ??
            'Server returned HTTP ${response.statusCode}',
        statusCode: response.statusCode,
        code: errMap?['code'] as String?,
      );
    }

    return decoded;
  }

  Future<LoginResponse> login({
    required String email,
    required String password,
  }) async {
    final data = await _request(
      'POST',
      '/auth/login',
      authenticated: false,
      body: {'email': email.trim(), 'password': password},
    ) as Map<String, dynamic>;

    final accessToken = data['accessToken'] as String;
    final refreshToken = (data['refreshToken'] as String?) ?? '';
    final role = (data['role'] as String?) ?? 'TTE';
    _accessToken = accessToken;

    return LoginResponse(
      accessToken: accessToken,
      refreshToken: refreshToken,
      role: role,
    );
  }

  Future<String> registerDevice({
    required String deviceId,
    required String label,
    String appVersion = '1.0.0',
  }) async {
    final data = await _request(
      'POST',
      '/devices/register',
      body: {
        'deviceId': deviceId,
        'label': label,
        'appVersion': appVersion,
      },
    );
    if (data is Map<String, dynamic> && data['status'] is String) {
      return (data['status'] as String).toUpperCase();
    }
    return 'PENDING';
  }

  Future<List<PublicKeyRecord>> fetchPublicKeys() async {
    final data = await _request('GET', '/keys/public');
    final List<dynamic> list;
    if (data is List<dynamic>) {
      list = data;
    } else if (data is Map<String, dynamic>) {
      list = (data['keys'] ?? data['items'] ?? const <dynamic>[])
          as List<dynamic>;
    } else {
      list = const [];
    }
    return list
        .whereType<Map<String, dynamic>>()
        .map(PublicKeyRecord.fromJson)
        .toList();
  }

  Future<RevocationPayloadResponse> fetchRevocations() async {
    final data = await _request('GET', '/revocations');
    if (data is String) {
      return RevocationPayloadResponse(rgrevQr: data);
    }
    if (data is Map<String, dynamic>) {
      if (data['qr'] is String) {
        return RevocationPayloadResponse(rgrevQr: data['qr'] as String);
      }
      return RevocationPayloadResponse(
        payloadBase64Url: data['payload'] as String?,
        signatureBase64Url: data['signature'] as String?,
      );
    }
    throw const ApiException(message: 'Unexpected revocation response format');
  }

  Future<List<CheckpointInfo>> fetchCheckpoints() async {
    final data = await _request('GET', '/checkpoints');
    final List<dynamic> list;
    if (data is List<dynamic>) {
      list = data;
    } else if (data is Map<String, dynamic>) {
      list = (data['checkpoints'] ?? data['items'] ?? const <dynamic>[])
          as List<dynamic>;
    } else {
      list = const [];
    }
    return list
        .whereType<Map<String, dynamic>>()
        .map(CheckpointInfo.fromJson)
        .toList();
  }

  Future<VerificationOutcome> verifyOnline({
    required Map<String, dynamic> scanEvent,
    String? verificationCode,
  }) async {
    final data = await _request(
      'POST',
      '/verify/online',
      body: scanEvent,
    ) as Map<String, dynamic>;

    final result = VerifyResultCode.fromString(data['result'] as String);
    final signatureValid = (data['signatureValid'] as bool?) ?? false;
    final rawTicket = data['ticket'];
    final ticket = signatureValid && rawTicket is Map<String, dynamic>
        ? TicketPayload.fromApiTicket(rawTicket)
        : null;

    return VerificationOutcome(
      eventId: (data['eventId'] as String?) ?? (scanEvent['eventId'] as String),
      result: result,
      signatureValid: signatureValid,
      isOffline: false,
      ticket: ticket,
      verificationCode: verificationCode,
      checkpointCode: scanEvent['checkpointCode'] as String?,
      previousScanSummary: data['previousScanSummary'] as String?,
    );
  }

  Future<List<Map<String, dynamic>>> syncBatch({
    required String batchId,
    required String deviceId,
    required List<Map<String, dynamic>> events,
  }) async {
    if (events.length > 100) {
      throw ArgumentError('Batch size cannot exceed 100 events');
    }
    final data = await _request(
      'POST',
      '/verify/sync',
      body: {
        'batchId': batchId,
        'deviceId': deviceId,
        'events': events,
      },
    ) as Map<String, dynamic>;

    final results = data['results'] as List<dynamic>? ?? const [];
    return results.whereType<Map<String, dynamic>>().toList();
  }

  Future<List<Map<String, dynamic>>> lookupByCode(String code) async {
    final normalized = code.trim().toUpperCase();
    final data = await _request(
      'GET',
      '/verify/lookup?code=${Uri.encodeQueryComponent(normalized)}',
    );
    if (data is List<dynamic>) {
      return data.whereType<Map<String, dynamic>>().toList();
    }
    if (data is Map<String, dynamic>) {
      final items =
          (data['items'] ?? data['records'] ?? const <dynamic>[])
              as List<dynamic>;
      return items.whereType<Map<String, dynamic>>().toList();
    }
    return const [];
  }
}
