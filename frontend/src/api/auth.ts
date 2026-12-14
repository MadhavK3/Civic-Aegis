import { apiFetch, apiJson } from './client';
import { setSession, type Session, type SessionUser } from '../state/session';

const post = <T>(path: string, json: unknown) => apiJson<T>(`/api/auth/${path}`, { method: 'POST', json });

export async function loadSession(): Promise<void> {
  setSession(await apiJson<Session>('/api/auth/session'));
}

const signedIn = async (request: Promise<{ user: SessionUser }>) => {
  const { user } = await request;
  setSession({ mode: 'local', user });
};

export const register = (name: string, email: string, password: string) => post('register', { name, email, password });
export const verify = (email: string, password: string, code: string) => signedIn(post('verify', { email, password, code }));
export const login = (email: string, password: string) => signedIn(post('login', { email, password }));
export const forgotPassword = (email: string) => post('forgot', { email });
export const resetPassword = (email: string, code: string, password: string) => signedIn(post('reset', { email, code, password }));

/** Reloads so that live data, sockets and alarms of the old session are all dropped. */
export async function logout(): Promise<void> {
  await apiFetch('/api/auth/logout', { method: 'POST' });
  window.location.reload();
}
