import { apiJson } from './client';

export interface CallContact {
  id: string;
  label: string;
  phone_e164: string;
  network_ids: string[];
  verified: boolean;
  enabled: boolean;
}

export interface CreateCallContactInput {
  label: string;
  phone_e164: string;
  network_ids: string[];
}

export const listCallContacts = (): Promise<{ contacts: CallContact[] }> =>
  apiJson('/api/call-contacts');

export const createCallContact = (body: CreateCallContactInput): Promise<CallContact> =>
  apiJson('/api/call-contacts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

export const verifyCallContact = (contactId: string, code: string): Promise<CallContact> =>
  apiJson(`/api/call-contacts/${encodeURIComponent(contactId)}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });

export const setCallContactEnabled = (contactId: string, enabled: boolean): Promise<CallContact> =>
  apiJson(`/api/call-contacts/${encodeURIComponent(contactId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });

export const deleteCallContact = (contactId: string): Promise<{ deleted: boolean }> =>
  apiJson(`/api/call-contacts/${encodeURIComponent(contactId)}`, {
    method: 'DELETE',
  });
