import { useCallback, useEffect, useState } from 'react';
import { Check, ShieldBan, Smartphone } from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { StatusBadge } from '../components/StatusBadge';
import { api, ApiError } from '../lib/api';
import { formatDateTime, unwrapItems } from '../lib/format';
import type { RegisteredDevice } from '../types/api';

export function DevicesPage() {
  const [devices, setDevices] = useState<RegisteredDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDevices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listDevices();
      setDevices(unwrapItems(res));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load devices.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  const handleUpdate = async (id: string, status: 'APPROVED' | 'BLOCKED') => {
    setBusyId(id);
    setError(null);
    try {
      await api.updateDeviceStatus(id, status);
      await loadDevices();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update device status.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-navy">Registered Devices</h1>
        <p className="mt-0.5 text-sm text-ink-muted">Approve or block TTE Android scanner devices.</p>
      </div>

      {error && (
        <div role="alert" className="rounded-[6px] border border-signal-red/30 bg-signal-red/10 px-4 py-3 text-sm text-signal-red">
          {error}
        </div>
      )}

      {!loading && devices.length === 0 ? (
        <EmptyState
          icon={<Smartphone className="h-5 w-5" aria-hidden="true" />}
          message="No devices registered"
        />
      ) : (
        <div className="overflow-hidden rounded-[6px] border border-border bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-paper text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  <th className="px-4 py-3">Label</th>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Last Sync</th>
                  <th className="px-4 py-3">Pending Count</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-ink-muted">
                      Loading devices...
                    </td>
                  </tr>
                ) : (
                  devices.map((dev) => (
                    <tr key={dev.id} className="hover:bg-paper/60">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-medium text-ink">{dev.label}</div>
                        <div className="font-mono text-xs text-ink-muted">
                          {dev.id.slice(0, 8)} {dev.appVersion ? `· v${dev.appVersion}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-ink whitespace-nowrap">
                        {dev.userName || dev.userEmail || dev.userId.slice(0, 8)}
                      </td>
                      <td className="px-4 py-3 text-xs tabular-nums text-ink-muted whitespace-nowrap">
                        {formatDateTime(dev.lastSyncAt)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums text-ink whitespace-nowrap">
                        {dev.pendingCount}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusBadge value={dev.status} />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {dev.status !== 'APPROVED' && (
                            <button
                              type="button"
                              disabled={busyId === dev.id}
                              onClick={() => void handleUpdate(dev.id, 'APPROVED')}
                              className="inline-flex items-center gap-1 rounded-[6px] bg-signal-green px-2.5 py-1 text-xs font-semibold text-white hover:bg-signal-green/90 disabled:opacity-50"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Approve
                            </button>
                          )}
                          {dev.status !== 'BLOCKED' && (
                            <button
                              type="button"
                              disabled={busyId === dev.id}
                              onClick={() => void handleUpdate(dev.id, 'BLOCKED')}
                              className="inline-flex items-center gap-1 rounded-[6px] bg-signal-red px-2.5 py-1 text-xs font-semibold text-white hover:bg-signal-red/90 disabled:opacity-50"
                            >
                              <ShieldBan className="h-3.5 w-3.5" aria-hidden="true" />
                              Block
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
