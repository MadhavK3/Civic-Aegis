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

const signedOut = () => reply({ mode: 'cognito', user: null });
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

  const fillDetails = () => {
    press('Create account');
    type('Full name', 'Asha');
    type('Email', 'asha@example.test');
    type('Mobile number', '9876543210');
    type('Password', 'first-password');
    type('Confirm password', 'first-password');
    type('Birthdate', '1990-05-17');
    press('Create account');
  };

  it('registers with the emailed code, then the texted one', async () => {
    const calls = serve({
      session: signedOut,
      register: () => reply({ status: 'code_sent' }, 202),
      'register/confirm': () => reply({ user: { name: 'Asha', email: 'asha@example.test' }, sms: 'sent' }),
      'register/phone/verify': () => reply({ status: 'verified' })
    });
    open();
    await screen.findByRole('heading', { name: 'Sign in' });
    fillDetails();

    await screen.findByLabelText('Email code');
    type('Email code', '123456');
    press('Confirm email');
    await screen.findByLabelText('Text message code');
    expect(screen.queryByText('dashboard')).toBeNull();
    type('Text message code', '654321');
    press('Verify mobile number');

    expect(await screen.findByText('dashboard')).toBeTruthy();
    expect(calls.slice(1).map((call) => call.path)).toEqual(['register', 'register/confirm', 'register/phone/verify']);
    expect(calls.at(-1)?.body).toEqual({ code: '654321' });
  });

  it('opens the dashboard when the texted code is skipped', async () => {
    serve({
      session: signedOut,
      register: () => reply({ status: 'code_sent' }, 202),
      'register/confirm': () => reply({ user: { name: 'Asha', email: 'asha@example.test' }, sms: 'sent' })
    });
    open();
    await screen.findByRole('heading', { name: 'Sign in' });
    fillDetails();
    await screen.findByLabelText('Email code');
    type('Email code', '123456');
    press('Confirm email');
    await screen.findByLabelText('Text message code');
    press('Skip for now');
    expect(await screen.findByText('dashboard')).toBeTruthy();
  });

  it('asks an unconfirmed account for its email code', async () => {
    serve({ session: signedOut, login: () => reply({ detail: 'Confirm your email first. We sent you a new code.' }, 409) });
    open();
    await screen.findByRole('heading', { name: 'Sign in' });
    type('Email', 'asha@example.test');
    type('Password', 'first-password');
    press('Sign in');
    expect(await screen.findByLabelText('Email code')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Confirm your email first. We sent you a new code.');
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
