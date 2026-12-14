import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthGate } from '../components/auth/AuthGate';
import { setSession } from '../state/session';

const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

const serve = (routes: Record<string, () => Promise<Response>>) => {
  const calls: { path: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname.replace('/api/auth/', '');
    calls.push({ path, body: init?.body ? JSON.parse(String(init.body)) : null });
    return routes[path]();
  });
  return calls;
};

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const open = () =>
  render(
    <AuthGate>
      <p>dashboard</p>
    </AuthGate>
  );

const signedOut = () => reply({ mode: 'local', user: null });
const user = () => reply({ user: { name: 'Asha', email: 'asha@example.test' } });

describe('sign-in gate', () => {
  afterEach(() => setSession({ mode: null, user: null }));

  it('shows the server reason for a wrong password, then opens the dashboard', async () => {
    let tries = 0;
    serve({ session: signedOut, login: () => (tries++ ? user() : reply({ detail: 'Wrong email or password.' }, 401)) });
    open();
    await screen.findByRole('heading', { name: 'Sign in' });
    type('Email', 'asha@example.test');
    type('Password', 'first-password');
    press('Sign in');
    expect((await screen.findByRole('alert')).textContent).toBe('Wrong email or password.');
    press('Sign in');
    expect(await screen.findByText('dashboard')).toBeTruthy();
  });

  it('registers with the emailed code', async () => {
    const calls = serve({ session: signedOut, register: () => reply({ status: 'code_sent' }, 202), verify: user });
    open();
    await screen.findByRole('heading', { name: 'Sign in' });
    press('Create account');
    type('Full name', 'Asha');
    type('Email', 'asha@example.test');
    type('Password', 'first-password');
    press('Send code');
    await screen.findByRole('heading', { name: 'Check your email' });
    type('Code', '123456');
    press('Verify and continue');
    expect(await screen.findByText('dashboard')).toBeTruthy();
    expect(calls.at(-1)).toEqual({ path: 'verify', body: { email: 'asha@example.test', password: 'first-password', code: '123456' } });
  });

  it('resets a forgotten password', async () => {
    const calls = serve({ session: signedOut, forgot: () => reply({ status: 'code_sent' }, 202), reset: user });
    open();
    await screen.findByRole('heading', { name: 'Sign in' });
    press('Forgot password?');
    type('Email', 'asha@example.test');
    press('Send code');
    await screen.findByRole('heading', { name: 'Set a new password' });
    type('Code', '654321');
    type('New password', 'second-password');
    press('Save password and sign in');
    expect(await screen.findByText('dashboard')).toBeTruthy();
    expect(calls.at(-1)?.body).toEqual({ email: 'asha@example.test', code: '654321', password: 'second-password' });
  });

  it('says so when the server is down', async () => {
    serve({ session: () => Promise.reject(new TypeError('offline')) });
    open();
    expect((await screen.findByRole('alert')).textContent).toBe('The server cannot be reached.');
  });
});
