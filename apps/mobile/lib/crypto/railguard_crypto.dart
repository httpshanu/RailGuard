import 'dart:convert';
import 'dart:typed_data';

import 'package:cryptography/cryptography.dart';

import '../models/railguard_models.dart';

class RevocationVerifyException implements Exception {
  const RevocationVerifyException(this.message);
  final String message;

  @override
  String toString() => 'RevocationVerifyException: $message';
}

class RailGuardCrypto {
  RailGuardCrypto({Ed25519? ed25519, Sha256? sha256})
      : _ed25519 = ed25519 ?? Ed25519(),
        _sha256 = sha256 ?? Sha256();

  static const int maxQrLength = 1000;
  static const String ticketPrefix = 'RG1';
  static const String revocationPrefix = 'RGREV1';
  static const String _base32Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  static final RegExp _strictBase64UrlPattern = RegExp(r'^[A-Za-z0-9_-]+$');

  final Ed25519 _ed25519;
  final Sha256 _sha256;

  /// Decodes strict unpadded base64url. Returns null if non-canonical or invalid.
  static Uint8List? decodeStrictBase64Url(String input) {
    if (input.isEmpty || !_strictBase64UrlPattern.hasMatch(input)) {
      return null;
    }
    // Reject lengths that are impossible for valid base64url (mod 4 == 1).
    if (input.length % 4 == 1) {
      return null;
    }
    try {
      final normalized = base64Url.normalize(input);
      final bytes = Uint8List.fromList(base64Url.decode(normalized));
      final reencoded = base64Url.encode(bytes).replaceAll('=', '');
      if (reencoded != input) {
        return null;
      }
      return bytes;
    } on FormatException {
      return null;
    }
  }

  /// Encodes bytes to unpadded base64url.
  static String encodeBase64Url(List<int> bytes) {
    return base64Url.encode(bytes).replaceAll('=', '');
  }

  /// Decodes hex string to bytes.
  static Uint8List decodeHex(String hex) {
    final cleaned = hex.trim();
    if (cleaned.length.isOdd) {
      throw const FormatException('Hex string must have even length');
    }
    final result = Uint8List(cleaned.length ~/ 2);
    for (var i = 0; i < cleaned.length; i += 2) {
      result[i ~/ 2] = int.parse(cleaned.substring(i, i + 2), radix: 16);
    }
    return result;
  }

  /// Computes RFC 4648 base32(SHA-256(signatureBytes)) and returns first 10 chars.
  Future<String> computeVerificationCode(List<int> signatureBytes) async {
    final hash = await _sha256.hash(signatureBytes);
    final base32 = encodeBase32(hash.bytes);
    return base32.substring(0, 10);
  }

  /// Encodes bytes using RFC 4648 Base32 alphabet without padding.
  static String encodeBase32(List<int> bytes) {
    if (bytes.isEmpty) return '';
    final buffer = StringBuffer();
    var current = 0;
    var bits = 0;
    for (final byte in bytes) {
      current = (current << 8) | (byte & 0xff);
      bits += 8;
      while (bits >= 5) {
        bits -= 5;
        buffer.write(_base32Alphabet[(current >> bits) & 0x1f]);
      }
    }
    if (bits > 0) {
      buffer.write(_base32Alphabet[(current << (5 - bits)) & 0x1f]);
    }
    return buffer.toString();
  }

  /// Verifies an RG1 ticket QR string offline against cached public keys and
  /// optional revocation list.
  ///
  /// Follows CRYPTO_SPEC.md section 5:
  /// 1. Length <= 1000, 3 parts, prefix RG1, strict base64url.
  /// 2. Parse payload only to read kid (reject if `typ` is present).
  /// 3. Look up public key (UNKNOWN_KEY / KEY_REVOKED).
  /// 4. Verify 64-byte Ed25519 signature over decoded payload bytes.
  /// 5. Validate schema & kid match.
  /// 6. Check revocation list & validity window (NOT_YET_VALID / EXPIRED).
  Future<VerificationOutcome> verifyTicketOffline({
    required String qr,
    required Map<String, PublicKeyRecord> publicKeys,
    RevocationList? revocationList,
    String eventId = '',
    int? nowUnixSeconds,
  }) async {
    if (qr.length > maxQrLength) {
      return _fail(eventId, VerifyResultCode.malformed, revocationList);
    }

    final parts = qr.split('.');
    if (parts.length != 3 || parts[0] != ticketPrefix) {
      return _fail(eventId, VerifyResultCode.malformed, revocationList);
    }

    final payloadBytes = decodeStrictBase64Url(parts[1]);
    final signatureBytes = decodeStrictBase64Url(parts[2]);
    if (payloadBytes == null || signatureBytes == null) {
      return _fail(eventId, VerifyResultCode.malformed, revocationList);
    }

    final Map<String, dynamic> payloadMap;
    try {
      final jsonString = utf8.decode(payloadBytes, allowMalformed: false);
      final decoded = jsonDecode(jsonString);
      if (decoded is! Map<String, dynamic>) {
        return _fail(eventId, VerifyResultCode.malformed, revocationList);
      }
      payloadMap = decoded;
    } on FormatException {
      return _fail(eventId, VerifyResultCode.malformed, revocationList);
    }

    // CRYPTO_SPEC section 8: A ticket payload has no `typ`, and a ticket
    // verifier rejects any payload that has one.
    if (payloadMap.containsKey('typ')) {
      return _fail(eventId, VerifyResultCode.malformed, revocationList);
    }

    final rawKid = payloadMap['kid'];
    if (rawKid is! String || rawKid.isEmpty) {
      return _fail(eventId, VerifyResultCode.malformed, revocationList);
    }

    final keyRecord = publicKeys[rawKid];
    if (keyRecord == null) {
      return _fail(eventId, VerifyResultCode.unknownKey, revocationList);
    }
    if (keyRecord.status == KeyStatus.revoked) {
      return _fail(eventId, VerifyResultCode.keyRevoked, revocationList);
    }

    if (signatureBytes.length != 64) {
      return _fail(eventId, VerifyResultCode.invalidSignature, revocationList);
    }

    final publicKeyBytes = decodeStrictBase64Url(keyRecord.publicKeyBase64Url);
    if (publicKeyBytes == null || publicKeyBytes.length != 32) {
      return _fail(eventId, VerifyResultCode.unknownKey, revocationList);
    }

    final isSignatureValid = await _ed25519.verify(
      payloadBytes,
      signature: Signature(
        signatureBytes,
        publicKey: SimplePublicKey(publicKeyBytes, type: KeyPairType.ed25519),
      ),
    );

    if (!isSignatureValid) {
      // Never return signed-data fields when signature fails.
      return _fail(eventId, VerifyResultCode.invalidSignature, revocationList);
    }

    final ticket = TicketPayload.tryParse(payloadMap);
    if (ticket == null || ticket.kid != keyRecord.kid) {
      return _fail(eventId, VerifyResultCode.malformed, revocationList);
    }

    final verificationCode = await computeVerificationCode(signatureBytes);

    if (revocationList != null) {
      if (revocationList.revokedKids.contains(ticket.kid)) {
        return VerificationOutcome(
          eventId: eventId,
          result: VerifyResultCode.keyRevoked,
          signatureValid: true,
          isOffline: true,
          ticket: ticket,
          verificationCode: verificationCode,
          revocationListAge: revocationList.age,
        );
      }
      if (revocationList.cancelledTids.contains(ticket.tid)) {
        return VerificationOutcome(
          eventId: eventId,
          result: VerifyResultCode.cancelled,
          signatureValid: true,
          isOffline: true,
          ticket: ticket,
          verificationCode: verificationCode,
          revocationListAge: revocationList.age,
        );
      }
    }

    final now =
        nowUnixSeconds ?? (DateTime.now().toUtc().millisecondsSinceEpoch ~/ 1000);
    if (now < ticket.nbf) {
      return VerificationOutcome(
        eventId: eventId,
        result: VerifyResultCode.notYetValid,
        signatureValid: true,
        isOffline: true,
        ticket: ticket,
        verificationCode: verificationCode,
        revocationListAge: revocationList?.age,
      );
    }
    if (now >= ticket.exp) {
      return VerificationOutcome(
        eventId: eventId,
        result: VerifyResultCode.expired,
        signatureValid: true,
        isOffline: true,
        ticket: ticket,
        verificationCode: verificationCode,
        revocationListAge: revocationList?.age,
      );
    }

    return VerificationOutcome(
      eventId: eventId,
      result: VerifyResultCode.offlineVerified,
      signatureValid: true,
      isOffline: true,
      ticket: ticket,
      verificationCode: verificationCode,
      revocationListAge: revocationList?.age,
    );
  }

  /// Verifies an `RGREV1.<payload>.<signature>` revocation list string.
  Future<RevocationList> verifyRevocationListQr({
    required String rgrevQr,
    required Map<String, PublicKeyRecord> publicKeys,
    int? cachedIat,
  }) async {
    final parts = rgrevQr.split('.');
    if (parts.length != 3 || parts[0] != revocationPrefix) {
      throw const RevocationVerifyException('Invalid RGREV1 format');
    }
    return verifyRevocationListParts(
      payloadBase64Url: parts[1],
      signatureBase64Url: parts[2],
      publicKeys: publicKeys,
      cachedIat: cachedIat,
    );
  }

  /// Verifies base64url payload and signature parts of an RGREV1 revocation list.
  Future<RevocationList> verifyRevocationListParts({
    required String payloadBase64Url,
    required String signatureBase64Url,
    required Map<String, PublicKeyRecord> publicKeys,
    int? cachedIat,
  }) async {
    final payloadBytes = decodeStrictBase64Url(payloadBase64Url);
    final signatureBytes = decodeStrictBase64Url(signatureBase64Url);
    if (payloadBytes == null || signatureBytes == null) {
      throw const RevocationVerifyException('Invalid base64url encoding');
    }
    if (signatureBytes.length != 64) {
      throw const RevocationVerifyException('Invalid signature length');
    }

    final Map<String, dynamic> map;
    try {
      final decoded = jsonDecode(utf8.decode(payloadBytes, allowMalformed: false));
      if (decoded is! Map<String, dynamic>) {
        throw const RevocationVerifyException('Payload is not a JSON object');
      }
      map = decoded;
    } on FormatException catch (e) {
      throw RevocationVerifyException('Invalid JSON payload: ${e.message}');
    }

    if (map['typ'] != 'RGREV') {
      throw const RevocationVerifyException('Missing or invalid typ=RGREV');
    }
    final iat = map['iat'];
    final kid = map['kid'];
    final cancelled = map['cancelled'];
    final revokedKids = map['revokedKids'];

    if (iat is! int || kid is! String || kid.isEmpty) {
      throw const RevocationVerifyException('Missing iat or kid');
    }
    if (cachedIat != null && iat < cachedIat) {
      throw RevocationVerifyException(
        'Stale revocation list: iat $iat < cached $cachedIat',
      );
    }

    final keyRecord = publicKeys[kid];
    if (keyRecord == null) {
      throw RevocationVerifyException('Unknown signing key: $kid');
    }
    if (keyRecord.status == KeyStatus.revoked) {
      throw RevocationVerifyException('Signing key is revoked: $kid');
    }

    final publicKeyBytes = decodeStrictBase64Url(keyRecord.publicKeyBase64Url);
    if (publicKeyBytes == null || publicKeyBytes.length != 32) {
      throw const RevocationVerifyException('Invalid cached public key');
    }

    final isValid = await _ed25519.verify(
      payloadBytes,
      signature: Signature(
        signatureBytes,
        publicKey: SimplePublicKey(publicKeyBytes, type: KeyPairType.ed25519),
      ),
    );
    if (!isValid) {
      throw const RevocationVerifyException('Invalid revocation list signature');
    }

    if (cancelled is! List || revokedKids is! List) {
      throw const RevocationVerifyException('Invalid cancelled/revokedKids arrays');
    }

    return RevocationList(
      iat: iat,
      kid: kid,
      cancelledTids: cancelled.whereType<String>().toSet(),
      revokedKids: revokedKids.whereType<String>().toSet(),
      updatedAt: DateTime.now().toUtc(),
    );
  }

  VerificationOutcome _fail(
    String eventId,
    VerifyResultCode code,
    RevocationList? revocationList,
  ) {
    return VerificationOutcome(
      eventId: eventId,
      result: code,
      signatureValid: false,
      isOffline: true,
      ticket: null,
      revocationListAge: revocationList?.age,
    );
  }
}
