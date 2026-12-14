import React, { useState } from 'react';
import { forgotPassword, login, resetPassword } from '../../api/auth';
import { ApiError } from '../../api/client';
import { NirikshaShield } from '../brand/BrandArt';
import { Button, Callout } from '../ui/primitives';
import { CodeInput } from './CodeInput';
import { RegisterForm } from './RegisterForm';

type Step = 'signin' | 'register' | 'forgot' | 'reset';

const TITLE: Record<Step, string> = {
  signin: 'Sign in',
  register: 'Create account',
  forgot: 'Forgot password',
  reset: 'Set a new password'
};

const SUBMIT: Record<Exclude<Step, 'register'>, string> = {
  signin: 'Sign in',
  forgot: 'Send code',
  reset: 'Save password and sign in'
};

export const AuthScreen: React.FC = () => {
  const [step, setStep] = useState<Step>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<{ email: string; password: string }>();

  const go = (next: Step) => {
    setStep(next);
    setCode('');
    setError(null);
    setPassword('');
    setUnconfirmed(undefined);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (step === 'signin') await login(email, password);
      else if (step === 'forgot') {
        await forgotPassword(email);
        go('reset');
      } else await resetPassword(email, code, password);
    } catch (err) {
      if (step === 'signin' && err instanceof ApiError && err.status === 409) {
        setUnconfirmed({ email, password });
        setStep('register');
      }
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    try {
      await forgotPassword(email);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    }
  };

  const resetting = step === 'reset';

  return (
    <main className="nk-auth">
      <div className="nk-card nk-auth-card">
        <NirikshaShield size={56} />
        <h1>{TITLE[step]}</h1>
        {resetting && (
          <p>If {email} has an account, a 6 digit code is on its way by email.</p>
        )}
        {error && (
          <Callout tone="critical" role="alert">
            {error}
          </Callout>
        )}

        {step === 'register' ? (
          <RegisterForm unconfirmed={unconfirmed} onError={setError} />
        ) : (
          <form className="nk-auth-form" onSubmit={submit}>
            {resetting ? (
              <CodeInput label="Code" value={code} onChange={setCode} />
            ) : (
              <label className="nk-field">
                <span>Email</span>
                <input className="nk-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
              </label>
            )}
            {step !== 'forgot' && (
              <label className="nk-field">
                <span>{resetting ? 'New password' : 'Password'}</span>
                <input
                  className="nk-input"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={resetting ? 'new-password' : 'current-password'}
                  minLength={resetting ? 8 : undefined}
                  maxLength={128}
                  required
                />
              </label>
            )}
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? 'Please wait' : SUBMIT[step]}
            </Button>
          </form>
        )}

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
              {resetting && (
                <button type="button" className="nk-link" onClick={() => void resend()}>
                  Send a new code
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
};
