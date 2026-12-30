import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../models/railguard_models.dart';
import '../theme/railguard_theme.dart';

class ResultScreen extends StatefulWidget {
  const ResultScreen({
    super.key,
    required this.outcome,
  });

  final VerificationOutcome outcome;

  @override
  State<ResultScreen> createState() => _ResultScreenState();
}

class _ResultScreenState extends State<ResultScreen> {
  @override
  void initState() {
    super.initState();
    _triggerHapticFeedback();
  }

  Future<void> _triggerHapticFeedback() async {
    switch (widget.outcome.result) {
      case VerifyResultCode.valid:
        await HapticFeedback.lightImpact();
        break;
      case VerifyResultCode.offlineVerified:
        await HapticFeedback.mediumImpact();
        break;
      case VerifyResultCode.recheck:
      case VerifyResultCode.suspicious:
      case VerifyResultCode.unknownKey:
        await HapticFeedback.heavyImpact();
        await Future<void>.delayed(const Duration(milliseconds: 140));
        await HapticFeedback.heavyImpact();
        break;
      default:
        await HapticFeedback.vibrate();
        break;
    }
  }

  @override
  Widget build(BuildContext context) {
    final outcome = widget.outcome;
    final signal = _SignalSpec.fromResult(outcome.result);
    final ticket = outcome.signatureValid ? outcome.ticket : null;

    return Scaffold(
      appBar: AppBar(title: const Text('Verification Result')),
      body: SafeArea(
        child: Column(
          children: [
            Container(
              width: double.infinity,
              color: signal.backgroundColor,
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 20),
              child: Row(
                children: [
                  Icon(signal.icon, color: signal.foregroundColor, size: 40),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          signal.headline.toUpperCase(),
                          style: TextStyle(
                            color: signal.foregroundColor,
                            fontSize: 22,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 0.4,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          _subtitleFor(outcome.result),
                          style: TextStyle(
                            color: signal.foregroundColor,
                            fontSize: 15,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            if (outcome.result == VerifyResultCode.offlineVerified)
              Container(
                width: double.infinity,
                color: RailGuardColors.signalAmber,
                padding:
                    const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                child: const Row(
                  children: [
                    Icon(Icons.wifi_off, color: RailGuardColors.ink, size: 18),
                    SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'OFFLINE VERIFIED — Sync required when online',
                        style: TextStyle(
                          color: RailGuardColors.ink,
                          fontWeight: FontWeight.w700,
                          fontSize: 13,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  if (outcome.result == VerifyResultCode.recheck) ...[
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: RailGuardColors.signalAmber.withOpacity(0.25),
                        borderRadius: BorderRadius.circular(6),
                        border: Border.all(color: RailGuardColors.signalAmber),
                      ),
                      child: const Row(
                        children: [
                          Icon(Icons.badge_outlined,
                              color: RailGuardColors.ink),
                          SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              "Match the passenger's ID.",
                              style: TextStyle(
                                color: RailGuardColors.ink,
                                fontWeight: FontWeight.w700,
                                fontSize: 15,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                  ],
                  if (outcome.isOffline) ...[
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'Global duplicate check unavailable',
                              style: TextStyle(
                                fontWeight: FontWeight.w700,
                                color: RailGuardColors.ink,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'Revocation list age: ${formatDurationAge(outcome.revocationListAge)}',
                              style: const TextStyle(
                                fontSize: 13,
                                color: RailGuardColors.mutedInk,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                  ],
                  if (ticket != null) ...[
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${ticket.tr}  ${ticket.src} → ${ticket.dst}',
                              style: const TextStyle(
                                fontSize: 20,
                                fontWeight: FontWeight.w700,
                                color: RailGuardColors.navy,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Text(
                              '${ticket.jd}   Class ${ticket.cls}',
                              style: const TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w600,
                                color: RailGuardColors.ink,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              'Coach ${ticket.ch}${ticket.st.isNotEmpty ? ' / Seat ${ticket.st}' : ''}   ${ticket.pr}',
                              style: const TextStyle(
                                fontSize: 16,
                                color: RailGuardColors.ink,
                              ),
                            ),
                            const Divider(height: 24),
                            _DetailRow(
                              label: 'Signature',
                              value: 'Verified',
                            ),
                            if (outcome.previousScanSummary != null) ...[
                              const SizedBox(height: 6),
                              _DetailRow(
                                label: 'Previous',
                                value: outcome.previousScanSummary!,
                              ),
                            ],
                            const SizedBox(height: 6),
                            _DetailRow(
                              label: 'Serial No',
                              value: ticket.sn,
                              mono: true,
                            ),
                            if (outcome.verificationCode != null) ...[
                              const SizedBox(height: 6),
                              _DetailRow(
                                label: 'Verify Code',
                                value: outcome.verificationCode!,
                                mono: true,
                              ),
                            ],
                            const SizedBox(height: 6),
                            _DetailRow(
                              label: 'Ticket ID',
                              value: ticket.tid,
                              mono: true,
                            ),
                          ],
                        ),
                      ),
                    ),
                  ] else ...[
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'Signed ticket data unavailable',
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                                color: RailGuardColors.signalRed,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              outcome.result == VerifyResultCode.malformed
                                  ? 'This is not a RailGuard ticket QR.'
                                  : 'Signature could not be verified. Ticket fields are not trusted.',
                              style: const TextStyle(
                                fontSize: 14,
                                color: RailGuardColors.ink,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(16),
              child: SizedBox(
                width: double.infinity,
                height: 52,
                child: ElevatedButton.icon(
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.qr_code_scanner),
                  label: const Text('Scan next ticket'),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  String _subtitleFor(VerifyResultCode code) {
    switch (code) {
      case VerifyResultCode.valid:
        return 'All online checks passed';
      case VerifyResultCode.offlineVerified:
        return 'Signature and local checks passed';
      case VerifyResultCode.recheck:
        return 'Permitted repeat inspection';
      case VerifyResultCode.alreadyUsed:
        return 'Already used';
      case VerifyResultCode.suspicious:
        return 'Unusual or conflicting scans';
      case VerifyResultCode.cancelled:
        return 'Ticket cancelled';
      case VerifyResultCode.expired:
        return 'Ticket expired';
      case VerifyResultCode.notYetValid:
        return 'Not yet valid';
      case VerifyResultCode.malformed:
        return 'This is not a RailGuard ticket QR.';
      case VerifyResultCode.invalidSignature:
        return 'Invalid signature';
      case VerifyResultCode.ticketNotFound:
        return 'Ticket record not found';
      case VerifyResultCode.modifiedTicket:
        return 'Signed data differs from record';
      case VerifyResultCode.unknownKey:
        return 'Unknown signing key';
      case VerifyResultCode.keyRevoked:
        return 'Signing key revoked';
    }
  }
}

class _SignalSpec {
  const _SignalSpec({
    required this.headline,
    required this.backgroundColor,
    required this.foregroundColor,
    required this.icon,
  });

  final String headline;
  final Color backgroundColor;
  final Color foregroundColor;
  final IconData icon;

  static _SignalSpec fromResult(VerifyResultCode code) {
    switch (code) {
      case VerifyResultCode.valid:
        return const _SignalSpec(
          headline: 'Accept ticket',
          backgroundColor: RailGuardColors.signalGreen,
          foregroundColor: Colors.white,
          icon: Icons.check_circle,
        );
      case VerifyResultCode.offlineVerified:
        return const _SignalSpec(
          headline: 'Signature verified offline',
          backgroundColor: RailGuardColors.signalGreen,
          foregroundColor: Colors.white,
          icon: Icons.verified_user,
        );
      case VerifyResultCode.recheck:
      case VerifyResultCode.suspicious:
      case VerifyResultCode.unknownKey:
        return const _SignalSpec(
          headline: 'Check before accepting',
          backgroundColor: RailGuardColors.signalAmber,
          foregroundColor: RailGuardColors.ink,
          icon: Icons.warning_amber_rounded,
        );
      default:
        return const _SignalSpec(
          headline: 'Do not accept',
          backgroundColor: RailGuardColors.signalRed,
          foregroundColor: Colors.white,
          icon: Icons.cancel,
        );
    }
  }
}

class _DetailRow extends StatelessWidget {
  const _DetailRow({
    required this.label,
    required this.value,
    this.mono = false,
  });

  final String label;
  final String value;
  final bool mono;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(fontSize: 13, color: RailGuardColors.mutedInk),
        ),
        const SizedBox(width: 12),
        Flexible(
          child: Text(
            value,
            textAlign: TextAlign.end,
            style: mono
                ? RailGuardTheme.monoStyle.copyWith(fontSize: 13)
                : const TextStyle(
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
