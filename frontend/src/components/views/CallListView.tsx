import React, { useCallback, useEffect, useState } from 'react';
import { PhoneCall, Plus, Trash2, CheckCircle2, RefreshCw } from 'lucide-react';
import {
  createCallContact,
  deleteCallContact,
  listCallContacts,
  setCallContactEnabled,
  verifyCallContact,
  type CallContact,
} from '../../api/callContacts';
import { Badge, Button, Callout } from '../ui/primitives';

export const CallListView: React.FC = () => {
  const [contacts, setContacts] = useState<CallContact[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [codes, setCodes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listCallContacts();
      setContacts(res.contacts ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load call list');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    listCallContacts()
      .then((res) => {
        if (active) setContacts(res.contacts ?? []);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load call list');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || !phone.trim()) {
      setError('Label and phone number are required.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await createCallContact({
        label: label.trim(),
        phone_e164: phone.trim(),
        network_ids: [],
      });
      setLabel('');
      setPhone('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add contact');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify = async (contactId: string) => {
    const code = (codes[contactId] ?? '').trim();
    if (!code) {
      setError('Enter the verification code first.');
      return;
    }
    setError(null);
    try {
      await verifyCallContact(contactId, code);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    }
  };

  const handleToggle = async (contact: CallContact) => {
    setError(null);
    try {
      await setCallContactEnabled(contact.id, !contact.enabled);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update contact');
    }
  };

  const handleDelete = async (contactId: string) => {
    setError(null);
    try {
      await deleteCallContact(contactId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete contact');
    }
  };

  return (
    <div className="nk-page">
      <div className="nk-page-header">
        <div>
          <h1 className="nk-page-title">Alert Call List</h1>
          <p className="nk-page-subtitle">Extra phone numbers called during critical hazards.</p>
        </div>
        <Button variant="secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} /> Refresh
        </Button>
      </div>

      {error && <Callout tone="critical">{error}</Callout>}

      <section className="nk-card">
        <div className="nk-card-header">
          <h2 className="nk-card-title"><Plus size={16} /> Add Phone Number</h2>
        </div>
        <form onSubmit={handleAdd} className="nk-form-grid">
          <label className="nk-field">
            <span>Label</span>
            <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="On-call Duty" />
          </label>
          <label className="nk-field">
            <span>Phone (E.164)</span>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+919876543210" />
          </label>
          <div className="nk-field" style={{ justifyContent: 'flex-end' }}>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Adding...' : 'Add Contact'}
            </Button>
          </div>
        </form>
      </section>

      <section className="nk-card">
        <div className="nk-card-header">
          <h2 className="nk-card-title"><PhoneCall size={16} /> Contacts ({contacts.length})</h2>
        </div>
        {loading ? (
          <p className="nk-muted">Loading contacts...</p>
        ) : contacts.length === 0 ? (
          <p className="nk-muted">No extra call contacts configured.</p>
        ) : (
          <div className="nk-table-wrap">
            <table className="nk-table">
              <thead>
                <tr>
                  <th>Label</th>
                  <th>Phone</th>
                  <th>Verification</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {contacts.map((c) => (
                  <tr key={c.id}>
                    <td>{c.label}</td>
                    <td>{c.phone_e164}</td>
                    <td>
                      {c.verified ? (
                        <Badge tone="normal"><CheckCircle2 size={12} /> Verified</Badge>
                      ) : (
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <input
                            aria-label={`Verification code for ${c.label}`}
                            value={codes[c.id] ?? ''}
                            onChange={(e) => setCodes((prev) => ({ ...prev, [c.id]: e.target.value }))}
                            placeholder="Code"
                            style={{ width: 90 }}
                          />
                          <Button variant="secondary" onClick={() => void handleVerify(c.id)}>Verify</Button>
                        </div>
                      )}
                    </td>
                    <td>
                      <Badge tone={c.enabled ? 'normal' : 'neutral'}>
                        {c.enabled ? 'Enabled' : 'Paused'}
                      </Badge>
                    </td>
                    <td style={{ display: 'flex', gap: 8 }}>
                      <Button variant="secondary" onClick={() => void handleToggle(c)}>
                        {c.enabled ? 'Pause' : 'Enable'}
                      </Button>
                      <Button variant="secondary" onClick={() => void handleDelete(c.id)} aria-label={`Delete ${c.label}`}>
                        <Trash2 size={14} />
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

export default CallListView;
