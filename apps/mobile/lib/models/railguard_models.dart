import 'dart:convert';

enum KeyStatus {
  active,
  retired,
  revoked;

  static KeyStatus fromString(String value) {
    switch (value.toUpperCase()) {
      case 'ACTIVE':
        return KeyStatus.active;
      case 'RETIRED':
        return KeyStatus.retired;
      case 'REVOKED':
        return KeyStatus.revoked;
      default:
        throw ArgumentError('Unknown KeyStatus: $value');
    }
  }

  String get apiValue => name.toUpperCase();
}

enum VerifyResultCode {
  valid('VALID'),
  offlineVerified('OFFLINE_VERIFIED'),
  recheck('RECHECK'),
  alreadyUsed('ALREADY_USED'),
  suspicious('SUSPICIOUS'),
  cancelled('CANCELLED'),
  expired('EXPIRED'),
  notYetValid('NOT_YET_VALID'),
  malformed('MALFORMED'),
  invalidSignature('INVALID_SIGNATURE'),
  ticketNotFound('TICKET_NOT_FOUND'),
  modifiedTicket('MODIFIED_TICKET'),
  unknownKey('UNKNOWN_KEY'),
  keyRevoked('KEY_REVOKED');

  const VerifyResultCode(this.apiValue);
  final String apiValue;

  static VerifyResultCode fromString(String value) {
    for (final code in VerifyResultCode.values) {
      if (code.apiValue == value.toUpperCase()) {
        return code;
      }
    }
    return VerifyResultCode.malformed;
  }
}

enum SyncState {
  pending('PENDING'),
  synced('SYNCED'),
  failed('FAILED');

  const SyncState(this.apiValue);
  final String apiValue;

  static SyncState fromString(String value) {
    for (final state in SyncState.values) {
      if (state.apiValue == value.toUpperCase()) {
        return state;
      }
    }
    return SyncState.pending;
  }
}

class PublicKeyRecord {
  const PublicKeyRecord({
    required this.kid,
    required this.publicKeyBase64Url,
    required this.status,
    this.updatedAt,
  });

  final String kid;
  final String publicKeyBase64Url;
  final KeyStatus status;
  final DateTime? updatedAt;

  factory PublicKeyRecord.fromJson(Map<String, dynamic> json) {
    return PublicKeyRecord(
      kid: json['kid'] as String,
      publicKeyBase64Url: (json['publicKey'] ?? json['public_key']) as String,
      status: KeyStatus.fromString(json['status'] as String),
    );
  }
}

class TicketPayload {
  const TicketPayload({
    required this.v,
    required this.kid,
    required this.tid,
    required this.sn,
    required this.pr,
    required this.tr,
    required this.src,
    required this.dst,
    required this.jd,
    required this.cls,
    required this.ch,
    required this.st,
    required this.fare,
    required this.iat,
    required this.nbf,
    required this.exp,
  });

  final int v;
  final String kid;
  final String tid;
  final String sn;
  final String pr;
  final String tr;
  final String src;
  final String dst;
  final String jd;
  final String cls;
  final String ch;
  final String st;
  final int fare;
  final int iat;
  final int nbf;
  final int exp;

  static TicketPayload? tryParse(Map<String, dynamic> map) {
    final v = map['v'];
    final kid = map['kid'];
    final tid = map['tid'];
    final sn = map['sn'];
    final pr = map['pr'];
    final tr = map['tr'];
    final src = map['src'];
    final dst = map['dst'];
    final jd = map['jd'];
    final cls = map['cls'];
    final ch = map['ch'];
    final st = map['st'];
    final fare = map['fare'];
    final iat = map['iat'];
    final nbf = map['nbf'];
    final exp = map['exp'];

    if (v is! int || v != 1) return null;
    if (!_isNonEmptyString(kid) ||
        !_isNonEmptyString(tid) ||
        !_isNonEmptyString(sn) ||
        !_isNonEmptyString(pr) ||
        !_isNonEmptyString(tr) ||
        !_isNonEmptyString(src) ||
        !_isNonEmptyString(dst) ||
        !_isNonEmptyString(jd) ||
        !_isNonEmptyString(cls) ||
        !_isNonEmptyString(ch) ||
        st is! String) {
      return null;
    }
    if (fare is! int || fare < 0 || iat is! int || nbf is! int || exp is! int) {
      return null;
    }

    return TicketPayload(
      v: v,
      kid: kid as String,
      tid: tid as String,
      sn: sn as String,
      pr: pr as String,
      tr: tr as String,
      src: src as String,
      dst: dst as String,
      jd: jd as String,
      cls: cls as String,
      ch: ch as String,
      st: st,
      fare: fare,
      iat: iat,
      nbf: nbf,
      exp: exp,
    );
  }

  factory TicketPayload.fromApiTicket(Map<String, dynamic> json) {
    return TicketPayload(
      v: (json['v'] as int?) ?? 1,
      kid: (json['kid'] as String?) ?? '',
      tid: (json['tid'] ?? json['ticketId'] ?? '') as String,
      sn: (json['sn'] ?? json['serialNo'] ?? '') as String,
      pr: (json['pr'] ?? json['passengerRef'] ?? '') as String,
      tr: (json['tr'] ?? json['trainNo'] ?? '') as String,
      src: (json['src'] ?? json['source'] ?? '') as String,
      dst: (json['dst'] ?? json['destination'] ?? '') as String,
      jd: (json['jd'] ?? json['journeyDate'] ?? '') as String,
      cls: (json['cls'] ?? json['travelClass'] ?? '') as String,
      ch: (json['ch'] ?? json['coach'] ?? '') as String,
      st: (json['st'] ?? json['seat'] ?? '') as String,
      fare: (json['fare'] ?? json['farePaise'] ?? 0) as int,
      iat: (json['iat'] as int?) ?? 0,
      nbf: (json['nbf'] as int?) ?? 0,
      exp: (json['exp'] as int?) ?? 0,
    );
  }

  Map<String, dynamic> toJson() => {
        'v': v,
        'kid': kid,
        'tid': tid,
        'sn': sn,
        'pr': pr,
        'tr': tr,
        'src': src,
        'dst': dst,
        'jd': jd,
        'cls': cls,
        'ch': ch,
        'st': st,
        'fare': fare,
        'iat': iat,
        'nbf': nbf,
        'exp': exp,
      };

  static bool _isNonEmptyString(dynamic value) =>
      value is String && value.isNotEmpty;
}

class RevocationList {
  const RevocationList({
    required this.iat,
    required this.kid,
    required this.cancelledTids,
    required this.revokedKids,
    required this.updatedAt,
  });

  final int iat;
  final String kid;
  final Set<String> cancelledTids;
  final Set<String> revokedKids;
  final DateTime updatedAt;

  Duration get age => DateTime.now().toUtc().difference(updatedAt.toUtc());
}

class CheckpointInfo {
  const CheckpointInfo({
    required this.code,
    required this.name,
    required this.type,
  });

  final String code;
  final String name;
  final String type; // ENTRY or ONBOARD

  factory CheckpointInfo.fromJson(Map<String, dynamic> json) {
    return CheckpointInfo(
      code: json['code'] as String,
      name: (json['name'] as String?) ?? json['code'] as String,
      type: ((json['type'] as String?) ?? 'ENTRY').toUpperCase(),
    );
  }
}

class VerificationOutcome {
  const VerificationOutcome({
    required this.eventId,
    required this.result,
    required this.signatureValid,
    required this.isOffline,
    this.ticket,
    this.verificationCode,
    this.checkpointCode,
    this.previousScanSummary,
    this.revocationListAge,
    this.message,
  });

  final String eventId;
  final VerifyResultCode result;
  final bool signatureValid;
  final bool isOffline;
  final TicketPayload? ticket;
  final String? verificationCode;
  final String? checkpointCode;
  final String? previousScanSummary;
  final Duration? revocationListAge;
  final String? message;
}

class PendingScanRecord {
  const PendingScanRecord({
    required this.eventId,
    required this.payloadJson,
    required this.syncState,
    required this.result,
    required this.checkpointCode,
    required this.createdAt,
    this.trainNo,
    this.ticketSn,
    this.ticketRoute,
    this.errorMessage,
    this.syncedAt,
  });

  final String eventId;
  final String payloadJson;
  final SyncState syncState;
  final VerifyResultCode result;
  final String checkpointCode;
  final String? trainNo;
  final String? ticketSn;
  final String? ticketRoute;
  final String? errorMessage;
  final DateTime createdAt;
  final DateTime? syncedAt;

  Map<String, dynamic> toEventMap() =>
      jsonDecode(payloadJson) as Map<String, dynamic>;
}
