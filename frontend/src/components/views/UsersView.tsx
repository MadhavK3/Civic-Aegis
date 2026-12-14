import React, { useCallback, useEffect, useState } from 'react';
import { UserPlus, Shield, RefreshCw } from 'lucide-react';
import { createUser, listUsers, setUserDisabled, type AppUser, type UserRole } from '../../api/users';
import { Badge, Button, Callout } from '../ui/primitives';

export const UsersView: React.FC = () => {
  const [users, setUsers] = useState<AppUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<UserRole>('operator');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listUsers();
      setUsers(res.users ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    listUsers()
      .then((res) => {
        if (active) setUsers(res.users ?? []);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load users');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !email.trim() || !displayName.trim()) {
      setError('Username, email, and display name are required.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await createUser({
        username: username.trim(),
        email: email.trim(),
        display_name: displayName.trim(),
        role,
        phone_e164: phone.trim() || undefined,
        call_enabled: Boolean(phone.trim()),
      });
      setUsername('');
      setEmail('');
      setDisplayName('');
      setPhone('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create user');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleDisabled = async (user: AppUser) => {
    setError(null);
    try {
      await setUserDisabled(user.id, !user.disabled);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user');
    }
  };

  return (
    <div className="nk-page">
      <div className="nk-page-header">
        <div>
          <h1 className="nk-page-title">Users & Access</h1>
          <p className="nk-page-subtitle">Manage Cognito user accounts, roles, and alert calling status.</p>
        </div>
        <Button variant="secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} /> Refresh
        </Button>
      </div>

      {error && <Callout tone="critical">{error}</Callout>}

      <section className="nk-card">
        <div className="nk-card-header">
          <h2 className="nk-card-title"><UserPlus size={16} /> Add User</h2>
        </div>
        <form onSubmit={handleCreate} className="nk-form-grid">
          <label className="nk-field">
            <span>Username</span>
            <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="jdoe" />
          </label>
          <label className="nk-field">
            <span>Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jdoe@example.com" />
          </label>
          <label className="nk-field">
            <span>Display Name</span>
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Jane Doe" />
          </label>
          <label className="nk-field">
            <span>Role</span>
            <select value={role} onChange={(e) => setRole(e.target.value as UserRole)}>
              <option value="viewer">Viewer</option>
              <option value="operator">Operator</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          <label className="nk-field">
            <span>Phone (E.164, optional)</span>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+919876543210" />
          </label>
          <div className="nk-field" style={{ justifyContent: 'flex-end' }}>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Creating...' : 'Create User'}
            </Button>
          </div>
        </form>
      </section>

      <section className="nk-card">
        <div className="nk-card-header">
          <h2 className="nk-card-title"><Shield size={16} /> Accounts ({users.length})</h2>
        </div>
        {loading ? (
          <p className="nk-muted">Loading users...</p>
        ) : users.length === 0 ? (
          <p className="nk-muted">No users found.</p>
        ) : (
          <div className="nk-table-wrap">
            <table className="nk-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Call Alerts</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>{u.display_name}</td>
                    <td><Badge tone="neutral">{u.role}</Badge></td>
                    <td>{u.call_enabled ? 'Enabled' : 'Off'}</td>
                    <td>
                      <Badge tone={u.disabled ? 'critical' : 'normal'}>
                        {u.disabled ? 'Disabled' : 'Active'}
                      </Badge>
                    </td>
                    <td>
                      <Button variant="secondary" onClick={() => void handleToggleDisabled(u)}>
                        {u.disabled ? 'Enable' : 'Disable'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

export default UsersView;
