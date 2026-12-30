import 'dart:convert';

import 'package:cryptography/cryptography.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:railguard_mobile/crypto/railguard_crypto.dart';
import 'package:railguard_mobile/models/railguard_models.dart';

void main() {
  const testSeedHex =
      '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60';
  const testPublicKeyHex =
      'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';
  const testKid = 'rg-test-01';
  const testQr =
      'RG1.eyJjaCI6IkIyIiwiY2xzIjoiM0EiLCJkc3QiOiJORExTIiwiZXhwIjoxODAwMTI0MjAwLCJmYXJlIjo3NDUwMCwiaWF0IjoxNzk4NjE3NjAwLCJqZCI6IjIwMjctMDEtMTUiLCJraWQiOiJyZy10ZXN0LTAxIiwibmJmIjoxNzk5OTUxNDAwLCJwciI6IlQqKiogVSoqKiIsInNuIjoiUkcyNzAwMDAwMSIsInNyYyI6IkRETiIsInN0IjoiMzIiLCJ0aWQiOiIzZjFjOWE1Mi03YjBlLTRjMWQtOWE2ZS0yZDhmNWI0YzFhOTAiLCJ0ciI6IjEyMDE4IiwidiI6MX0.UxPpxYH9zLe60_jLirNNm0T6lJTWYPQ9G4sdfYQZ__GXY9PbE58CCojnIXjHr94DerM0JEnmAecOPlpv0M6YDw';
  const expectedCode = 'MF2IKYEZLS';
  const validNowUnix = 1800000000; // Between nbf (1799951400) and exp (1800124200)

  late RailGuardCrypto crypto;
  late Map<String, PublicKeyRecord> keys;

  setUp(() {
    crypto = RailGuardCrypto();
    final publicKeyBase64Url =
        RailGuardCrypto.encodeBase64Url(RailGuardCrypto.decodeHex(testPublicKeyHex));
    keys = {
      testKid: PublicKeyRecord(
        kid: testKid,
        publicKeyBase64Url: publicKeyBase64Url,
        status: KeyStatus.active,
      ),
    };
  });

  group('RailGuardCrypto RFC 8032 test vector', () {
    test('verifies exact CRYPTO_SPEC section 9 QR and computes MF2IKYEZLS', () async {
      expect(testQr.length, 434);

      final outcome = await crypto.verifyTicketOffline(
        qr: testQr,
        publicKeys: keys,
        eventId: 'evt-1',
        nowUnixSeconds: validNowUnix,
      );

      expect(outcome.result, VerifyResultCode.offlineVerified);
      expect(outcome.signatureValid, isTrue);
      expect(outcome.verificationCode, expectedCode);
      expect(outcome.ticket, isNotNull);
      expect(outcome.ticket!.tid, '3f1c9a52-7b0e-4c1d-9a6e-2d8f5b4c1a90');
      expect(outcome.ticket!.sn, 'RG27000001');
      expect(outcome.ticket!.tr, '12018');
      expect(outcome.ticket!.src, 'DDN');
      expect(outcome.ticket!.dst, 'NDLS');
      expect(outcome.ticket!.ch, 'B2');
      expect(outcome.ticket!.st, '32');
      expect(outcome.ticket!.cls, '3A');
      expect(outcome.ticket!.pr, 'T*** U***');
      expect(outcome.ticket!.fare, 74500);
    });

    test('rejects 1-byte tampered payload and hides ticket fields', () async {
      final parts = testQr.split('.');
      final payloadBytes = RailGuardCrypto.decodeStrictBase64Url(parts[1])!;
      // Flip one byte in the JSON payload (e.g. change seat '32' -> '33')
      final tamperedJson = utf8.decode(payloadBytes).replaceFirst('"32"', '"33"');
      final tamperedPayloadB64 =
          RailGuardCrypto.encodeBase64Url(utf8.encode(tamperedJson));
      final tamperedQr = '${parts[0]}.$tamperedPayloadB64.${parts[2]}';

      final outcome = await crypto.verifyTicketOffline(
        qr: tamperedQr,
        publicKeys: keys,
        eventId: 'evt-tampered',
        nowUnixSeconds: validNowUnix,
      );

      expect(outcome.result, VerifyResultCode.invalidSignature);
      expect(outcome.signatureValid, isFalse);
      expect(outcome.ticket, isNull);
    });

    test('distinguishes NOT_YET_VALID and EXPIRED', () async {
      final notYet = await crypto.verifyTicketOffline(
        qr: testQr,
        publicKeys: keys,
        nowUnixSeconds: 1799951399,
      );
      expect(notYet.result, VerifyResultCode.notYetValid);
      expect(notYet.signatureValid, isTrue);

      final expired = await crypto.verifyTicketOffline(
        qr: testQr,
        publicKeys: keys,
        nowUnixSeconds: 1800124200,
      );
      expect(expired.result, VerifyResultCode.expired);
      expect(expired.signatureValid, isTrue);
    });

    test('rejects QR over 1000 characters as MALFORMED', () async {
      final oversized = 'RG1.${'A' * 990}.sig';
      expect(oversized.length, greaterThan(1000));
      final outcome = await crypto.verifyTicketOffline(
        qr: oversized,
        publicKeys: keys,
        nowUnixSeconds: validNowUnix,
      );
      expect(outcome.result, VerifyResultCode.malformed);
      expect(outcome.signatureValid, isFalse);
    });

    test('rejects payload containing typ when verifying tickets', () async {
      final ed25519 = Ed25519();
      final keyPair = await ed25519.newKeyPairFromSeed(
        RailGuardCrypto.decodeHex(testSeedHex),
      );
      final payloadWithTyp = utf8.encode(
        '{"ch":"B2","cls":"3A","dst":"NDLS","exp":1800124200,"fare":74500,'
        '"iat":1798617600,"jd":"2027-01-15","kid":"rg-test-01","nbf":1799951400,'
        '"pr":"T*** U***","sn":"RG27000001","src":"DDN","st":"32",'
        '"tid":"3f1c9a52-7b0e-4c1d-9a6e-2d8f5b4c1a90","tr":"12018","typ":"RGREV","v":1}',
      );
      final sig = await ed25519.sign(payloadWithTyp, keyPair: keyPair);
      final qr =
          'RG1.${RailGuardCrypto.encodeBase64Url(payloadWithTyp)}.${RailGuardCrypto.encodeBase64Url(sig.bytes)}';

      final outcome = await crypto.verifyTicketOffline(
        qr: qr,
        publicKeys: keys,
        nowUnixSeconds: validNowUnix,
      );
      expect(outcome.result, VerifyResultCode.malformed);
      expect(outcome.ticket, isNull);
    });

    test('returns UNKNOWN_KEY and KEY_REVOKED appropriately', () async {
      final unknown = await crypto.verifyTicketOffline(
        qr: testQr,
        publicKeys: const {},
        nowUnixSeconds: validNowUnix,
      );
      expect(unknown.result, VerifyResultCode.unknownKey);

      final revokedKeys = {
        testKid: PublicKeyRecord(
          kid: testKid,
          publicKeyBase64Url: keys[testKid]!.publicKeyBase64Url,
          status: KeyStatus.revoked,
        ),
      };
      final revoked = await crypto.verifyTicketOffline(
        qr: testQr,
        publicKeys: revokedKeys,
        nowUnixSeconds: validNowUnix,
      );
      expect(revoked.result, VerifyResultCode.keyRevoked);
    });
  });

  group('RGREV1 revocation list verification', () {
    test('verifies valid RGREV1 and enforces monotonic iat', () async {
      final ed25519 = Ed25519();
      final keyPair = await ed25519.newKeyPairFromSeed(
        RailGuardCrypto.decodeHex(testSeedHex),
      );

      final revPayload = utf8.encode(
        '{"cancelled":["3f1c9a52-7b0e-4c1d-9a6e-2d8f5b4c1a90"],'
        '"iat":1800000100,"kid":"$testKid","revokedKids":[],"typ":"RGREV"}',
      );
      final sig = await ed25519.sign(revPayload, keyPair: keyPair);
      final rgrevQr =
          'RGREV1.${RailGuardCrypto.encodeBase64Url(revPayload)}.${RailGuardCrypto.encodeBase64Url(sig.bytes)}';

      final revList = await crypto.verifyRevocationListQr(
        rgrevQr: rgrevQr,
        publicKeys: keys,
        cachedIat: 1800000000,
      );
      expect(revList.iat, 1800000100);
      expect(
        revList.cancelledTids,
        contains('3f1c9a52-7b0e-4c1d-9a6e-2d8f5b4c1a90'),
      );

      // Ticket in cancelled list should return CANCELLED
      final cancelledOutcome = await crypto.verifyTicketOffline(
        qr: testQr,
        publicKeys: keys,
        revocationList: revList,
        nowUnixSeconds: validNowUnix,
      );
      expect(cancelledOutcome.result, VerifyResultCode.cancelled);

      // Older iat must be rejected
      expect(
        () => crypto.verifyRevocationListQr(
          rgrevQr: rgrevQr,
          publicKeys: keys,
          cachedIat: 1800000200,
        ),
        throwsA(isA<RevocationVerifyException>()),
      );
    });
  });
}
