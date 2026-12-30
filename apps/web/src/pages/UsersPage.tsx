import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { UserPlus, X } from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { api, ApiError } from '../lib/api';
import { formatDateTime, unwrapItems } from '../lib/format';
import type { AdminUser, Role } from '../types/api';

const ROLES: Role[] = ['SUPER_ADMIN', 'OPERATOR', 'TTE', 'SECURITY_ADMIN'];

export function UsersPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<Role>('OPERATOR');
  const [newPassword, setNewPassword] = useState('');
  const [creating, setCreating] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const modalTitleId = useId();

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listUsers();
      setUsers(unwrapItems(res));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleRoleChange = async (id: string, role: Role) => {
    setBusyId(id);
    setError(null);
    try {
      await api.updateUser(id, { role });
      await loadUsers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update role.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async (user: AdminUser) => {
    setBusyId(user.id);
    setError(null);
    try {
      await api.updateUser(user.id, { active: !user.active });
      await loadUsers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update user status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setModalError(null);
    if (!newName.trim() || !newEmail.trim() || newPassword.length < 10) {
      setModalError('Name, valid email, and a temporary password (at least 10 characters) are required.');
      return;
    }

    setCreating(true);
    try {
      await api.createUser({
        name: newName.trim(),
        email: newEmail.trim(),
        role: newRole,
        temporaryPassword: newPassword,
      });
      setModalOpen(false);
      setNewName('');
      setNewEmail('');
      setNewRole('OPERATOR');
      setNewPassword('');
      await loadUsers();
    } catch (err) {
      setModalError(err instanceof ApiError ? err.message : 'Failed to create user.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-navy">Users &amp; Roles</h1>
          <p className="mt-0.5 text-sm text-ink-muted">Manage staff accounts, roles, and access status.</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setModalError(null);
            setModalOpen(true);
          }}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[6px] bg-navy px-4 py-2 text-sm font-semibold text-white hover:bg-navy-hover"
        >
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          <span>Add user</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-[6px] border border-signal-red/30 bg-signal-red/10 px-4 py-3 text-sm text-signal-red">
          {error}
        </div>
      )}

      {!loading && users.some((u) => !u.active) && (
        <div className="rounded-[6px] border border-signal-amber/40 bg-signal-amber/15 px-4 py-2.5 text-xs font-medium text-ink">
          {users.filter((u) => !u.active).length} account(s) are currently inactive or pending approval. Click{' '}
          <span className="font-semibold">Approve / Enable</span> to grant access.
        </div>
      )}

      <div className="overflow-hidden rounded-[6px] border border-border bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-paper text-xs font-semibold uppercase tracking-wide text-ink-muted">
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-ink-muted">
                    Loading users...
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id} className="hover:bg-paper/60">
                    <td className="px-4 py-3 font-medium text-ink whitespace-nowrap">{u.name}</td>
                    <td className="px-4 py-3 text-xs text-ink-muted whitespace-nowrap">{u.email}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <label htmlFor={`role-${u.id}`} className="sr-only">
                        Role for {u.name}
                      </label>
                      <select
                        id={`role-${u.id}`}
                        value={u.role}
                        disabled={busyId === u.id}
                        onChange={(e) => void handleRoleChange(u.id, e.target.value as Role)}
                        className="rounded-[6px] border border-border bg-surface px-2 py-1 font-mono text-xs text-ink focus:border-navy focus:outline-none disabled:opacity-50"
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <StatusBadge value={u.active ? 'ACTIVE' : 'INACTIVE'} />
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums text-ink-muted whitespace-nowrap">
                      {formatDateTime(u.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={busyId === u.id}
                        onClick={() => void handleToggleActive(u)}
                        className={`rounded-[6px] px-2.5 py-1 text-xs font-semibold disabled:opacity-50 ${
                          u.active
                            ? 'bg-signal-red text-white hover:bg-signal-red/90'
                            : 'bg-signal-green text-white hover:bg-signal-green/90'
                        }`}
                      >
                        {u.active ? 'Disable' : 'Approve / Enable'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby={modalTitleId}
        >
          <div className="w-full max-w-md rounded-[6px] border border-border bg-surface p-6 shadow-lg">
            <div className="flex items-center justify-between">
              <h2 id={modalTitleId} className="text-base font-semibold text-navy">
                Add Staff User
              </h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setModalOpen(false)}
                className="rounded-[6px] p-1 text-ink-muted hover:bg-paper hover:text-ink"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {modalError && (
              <div role="alert" className="mt-3 rounded-[6px] border border-signal-red/30 bg-signal-red/10 px-3 py-2 text-xs text-signal-red">
                {modalError}
              </div>
            )}

            <form onSubmit={handleCreateUser} className="mt-4 space-y-4">
              <div>
                <label htmlFor="user-name" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                  Full Name
                </label>
                <input
                  id="user-name"
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="user-email" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                  Email
                </label>
                <input
                  id="user-email"
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="user-role" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                  Role
                </label>
                <select
                  id="user-role"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as Role)}
                  className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy focus:outline-none"
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="user-password" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                  Temporary Password (min 10 chars)
                </label>
                <input
                  id="user-password"
                  type="password"
                  required
                  minLength={10}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => setModalOpen(false)}
                  className="rounded-[6px] border border-border bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-paper"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-[6px] bg-navy px-4 py-2 text-sm font-semibold text-white hover:bg-navy-hover disabled:opacity-60"
                >
                  {creating ? 'Creating...' : 'Create user'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
