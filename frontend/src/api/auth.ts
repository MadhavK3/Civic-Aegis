import { apiFetch, apiJson } from './client';
import { setSession, type Session, type SessionUser } from '../state/session';

const post = <T>(path: string, json: unknown) => apiJson<T>(`/api/auth/${path}`, { method: 'POST', json });

export async function loadSession(): Promise<void> {
  setSession(await apiJson<Session>('/api/auth/session'));
}

const signedIn = async (request: Promise<{ user: SessionUser }>) => {
  const { user } = await request;
  setSession({ mode: 'cognito', user });
};

export interface Registration {
  name: string;
  email: string;
  phone: string;
  birthdate: string;
  password: string;
  confirm_password: string;
}

export type SmsState = { sms: 'sent' | 'unavailable' };

export const register = (details: Registration) => post('register', details);
/** Signs the browser in, but the dashboard stays closed until the caller sets the session. */
export const confirmRegistration = (email: string, password: string, code: string) =>
  post<SmsState & { user: SessionUser }>('register/confirm', { email, password, code });
export const sendPhoneCode = () => post<SmsState>('register/phone/send', {});
export const verifyPhoneCode = (code: string) => post('register/phone/verify', { code });
export const login = (email: string, password: string) => signedIn(post('login', { email, password }));
export const forgotPassword = (email: string) => post('forgot', { email });
export const resetPassword = (email: string, code: string, password: string) => signedIn(post('reset', { email, code, password }));

/** Reloads so that live data, sockets and alarms of the old session are all dropped. */
export async function logout(): Promise<void> {
  await apiFetch('/api/auth/logout', { method: 'POST' });
  window.location.reload();
}
