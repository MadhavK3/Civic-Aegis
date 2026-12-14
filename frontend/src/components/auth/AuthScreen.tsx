import React, { useState } from 'react';
import { forgotPassword, login, register, resetPassword, verify } from '../../api/auth';
import { NirikshaShield } from '../brand/BrandArt';
import { Button, Callout } from '../ui/primitives';

type Step = 'signin' | 'register' | 'verify' | 'forgot' | 'reset';

const TITLE: Record<Step, string> = {
  signin: 'Sign in',
  register: 'Create account',
  verify: 'Check your email',
  forgot: 'Forgot password',
  reset: 'Set a new password'
};

const SUBMIT: Record<Step, string> = {
  signin: 'Sign in',
  register: 'Send code',
  verify: 'Verify and continue',
  forgot: 'Send code',
  reset: 'Save password and sign in'
};

export const AuthScreen: React.FC = () => {
  const [step, setStep] = useState<Step>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const go = (next: Step) => {
    setStep(next);
    setCode('');
    setError(null);
    if (next !== 'verify') setPassword('');
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (step === 'signin') await login(email, password);
      else if (step === 'register') {
        await register(name, email, password);
        go('verify');
      } else if (step === 'verify') await verify(email, password, code);
      else if (step === 'forgot') {
        await forgotPassword(email);
        go('reset');
      } else await resetPassword(email, code, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    try {
      if (step === 'verify') await register(name, email, password);
      else await forgotPassword(email);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    }
  };

  const newPassword = step === 'register' || step === 'reset';
  const needsCode = step === 'verify' || step === 'reset';

  return (
    <main className="nk-auth">
      <form className="nk-card nk-auth-card" onSubmit={submit}>
        <NirikshaShield size={56} />
        <h1>{TITLE[step]}</h1>
        {needsCode && <p>If {email} can receive one, a 6 digit code is on its way. It expires in 10 minutes.</p>}
        {error && (
          <Callout tone="critical" role="alert">
            {error}
          </Callout>
        )}

        {step === 'register' && (
          <label className="nk-field">
            <span>Full name</span>
            <input className="nk-input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} required />
          </label>
        )}
        {!needsCode && (
          <label className="nk-field">
            <span>Email</span>
            <input className="nk-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </label>
        )}
        {needsCode && (
          <label className="nk-field">
            <span>Code</span>
            <input
              className="nk-input"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              required
            />
          </label>
        )}
        {(step === 'signin' || newPassword) && (
          <label className="nk-field">
            <span>{step === 'reset' ? 'New password' : 'Password'}</span>
            <input
              className="nk-input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={newPassword ? 'new-password' : 'current-password'}
              minLength={newPassword ? 8 : undefined}
              maxLength={128}
              required
            />
          </label>
        )}

        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Please wait' : SUBMIT[step]}
        </Button>

        <div className="nk-auth-links">
          {step === 'signin' ? (
            <>
              <button type="button" className="nk-link" onClick={() => go('forgot')}>
                Forgot password?
              </button>
              <button type="button" className="nk-link" onClick={() => go('register')}>
                Create account
              </button>
            </>
          ) : (
            <>
              <button type="button" className="nk-link" onClick={() => go('signin')}>
                Back to sign in
              </button>
              {needsCode && (
                <button type="button" className="nk-link" onClick={() => void resend()}>
                  Send a new code
                </button>
              )}
            </>
          )}
        </div>
      </form>
    </main>
  );
};
