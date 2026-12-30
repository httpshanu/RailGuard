import { useCallback, useEffect, useState } from 'react';
import { Ban, KeyRound, RotateCw } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import { api, ApiError } from '../lib/api';
import { formatDateTime, unwrapItems } from '../lib/format';
import type { KeyMetadata } from '../types/api';

export function KeysPage() {
  const [keys, setKeys] = useState<KeyMetadata[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [rotateOpen, setRotateOpen] = useState(false);
  const [revokeKid, setRevokeKid] = useState<string | null>(null);
  const [mutating, setMutating] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const loadKeys = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listKeys();
      setKeys(unwrapItems(res));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load signing keys.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  const handleRotate = async () => {
    setMutating(true);
    setDialogError(null);
    try {
      await api.rotateKey();
      setRotateOpen(false);
      await loadKeys();
    } catch (err) {
      setDialogError(err instanceof ApiError ? err.message : 'Failed to rotate key.');
    } finally {
      setMutating(false);
    }
  };

  const handleRevoke = async () => {
    if (!revokeKid) return;
    setMutating(true);
    setDialogError(null);
    try {
      await api.revokeKey(revokeKid);
      setRevokeKid(null);
      await loadKeys();
    } catch (err) {
      setDialogError(err instanceof ApiError ? err.message : 'Failed to revoke key.');
    } finally {
      setMutating(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-navy">Signing Keys</h1>
          <p className="mt-0.5 text-sm text-ink-muted">Ed25519 key lifecycle. Private keys never leave the server.</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setDialogError(null);
            setRotateOpen(true);
          }}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[6px] bg-navy px-4 py-2 text-sm font-semibold text-white hover:bg-navy-hover"
        >
          <RotateCw className="h-4 w-4" aria-hidden="true" />
          <span>Rotate key</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-[6px] border border-signal-red/30 bg-signal-red/10 px-4 py-3 text-sm text-signal-red">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-[6px] border border-border bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-paper text-xs font-semibold uppercase tracking-wide text-ink-muted">
                <th className="px-4 py-3">Key ID (kid)</th>
                <th className="px-4 py-3">Algorithm</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3">Retired</th>
                <th className="px-4 py-3">Revoked</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-ink-muted">
                    Loading keys...
                  </td>
                </tr>
              ) : keys.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-ink-muted">
                    <KeyRound className="mx-auto mb-2 h-5 w-5 text-ink-muted" aria-hidden="true" />
                    No keys found.
                  </td>
                </tr>
              ) : (
                keys.map((key) => (
                  <tr key={key.kid} className="hover:bg-paper/60">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-navy whitespace-nowrap">
                      {key.kid}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-ink whitespace-nowrap">
                      {key.algorithm}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <StatusBadge value={key.status} />
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums text-ink whitespace-nowrap">
                      {formatDateTime(key.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums text-ink-muted whitespace-nowrap">
                      {formatDateTime(key.retiredAt)}
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums text-ink-muted whitespace-nowrap">
                      {formatDateTime(key.revokedAt)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {key.status !== 'REVOKED' && (
                        <button
                          type="button"
                          onClick={() => {
                            setDialogError(null);
                            setRevokeKid(key.kid);
                          }}
                          className="inline-flex items-center gap-1 rounded-[6px] bg-signal-red px-2.5 py-1 text-xs font-semibold text-white hover:bg-signal-red/90"
                        >
                          <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                          Revoke key
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={rotateOpen}
        title="Rotate signing key?"
        consequence="Generates a new ACTIVE Ed25519 signing key and marks the current active key as RETIRED. Previously issued tickets remain verifiable."
        confirmLabel="Rotate key"
        destructive={false}
        loading={mutating}
        error={dialogError}
        onCancel={() => setRotateOpen(false)}
        onConfirm={() => void handleRotate()}
      />

      <ConfirmDialog
        open={Boolean(revokeKid)}
        title={`Revoke key ${revokeKid ?? ''}?`}
        consequence="Revoking a key is permanent. Any ticket signed with this key will fail verification as KEY_REVOKED. Rotate first if this key is currently active."
        confirmLabel="Revoke key"
        destructive
        loading={mutating}
        error={dialogError}
        onCancel={() => setRevokeKid(null)}
        onConfirm={() => void handleRevoke()}
      />
    </div>
  );
}
