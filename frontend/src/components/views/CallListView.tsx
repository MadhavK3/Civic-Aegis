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
    <div className="space-y-4">
      <div className="nk-card nk-toolbar">
        <div>
          <h3 style={{ fontSize: '15px', fontWeight: 700, margin: 0 }}>Alert Call List</h3>
          <span className="nk-muted" style={{ fontSize: '12px' }}>
            Extra phone numbers called during critical hazards
          </span>
        </div>
        <Button variant="secondary" onClick={() => void load()} disabled={loading} icon={<RefreshCw size={14} />}>
          Refresh
        </Button>
      </div>

      {error && <Callout tone="critical">{error}</Callout>}

      <section className="nk-card space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 m-0">
            <Plus size={15} /> Add Phone Number
          </h3>
        </div>
        <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <label className="block text-xs font-medium text-slate-600 space-y-1">
            <span>Label</span>
            <input
              className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-md bg-white text-slate-900"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="On-call Duty"
            />
          </label>
          <label className="block text-xs font-medium text-slate-600 space-y-1">
            <span>Phone (E.164)</span>
            <input
              className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-md bg-white text-slate-900"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+919876543210"
            />
          </label>
          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Adding...' : 'Add Contact'}
            </Button>
          </div>
        </form>
      </section>

      <section className="nk-card space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 m-0">
            <PhoneCall size={15} /> Contacts ({contacts.length})
          </h3>
        </div>
        {loading ? (
          <p className="text-xs text-slate-500">Loading contacts...</p>
        ) : contacts.length === 0 ? (
          <p className="text-xs text-slate-500">No extra call contacts configured.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2 pr-3 font-medium">Label</th>
                  <th className="py-2 pr-3 font-medium">Phone</th>
                  <th className="py-2 pr-3 font-medium">Verification</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {contacts.map((c) => (
                  <tr key={c.id} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 pr-3 text-slate-900">{c.label}</td>
                    <td className="py-2 pr-3 font-mono text-xs text-slate-600">{c.phone_e164}</td>
                    <td className="py-2 pr-3">
                      {c.verified ? (
                        <Badge tone="normal"><CheckCircle2 size={12} /> Verified</Badge>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            className="w-24 px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                            aria-label={`Verification code for ${c.label}`}
                            value={codes[c.id] ?? ''}
                            onChange={(e) => setCodes((prev) => ({ ...prev, [c.id]: e.target.value }))}
                            placeholder="Code"
                          />
                          <Button variant="secondary" onClick={() => void handleVerify(c.id)}>Verify</Button>
                        </div>
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      <Badge tone={c.enabled ? 'normal' : 'neutral'}>
                        {c.enabled ? 'Enabled' : 'Paused'}
                      </Badge>
                    </td>
                    <td className="py-2 text-right">
                      <div className="inline-flex items-center gap-2">
                        <Button variant="secondary" onClick={() => void handleToggle(c)}>
                          {c.enabled ? 'Pause' : 'Enable'}
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() => void handleDelete(c.id)}
                          aria-label={`Delete ${c.label}`}
                          icon={<Trash2 size={14} />}
                        />
                      </div>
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
