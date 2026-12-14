import React, { useState } from 'react';
import { confirmRegistration, register, sendPhoneCode, verifyPhoneCode } from '../../api/auth';
import { setSession, type SessionUser } from '../../state/session';
import { Button } from '../ui/primitives';
import { CodeInput } from './CodeInput';

interface Props {
  /** Set when sign-in found an account whose email is not confirmed yet */
  unconfirmed?: { email: string; password: string };
  onError: (message: string | null) => void;
}

const enter = (user: SessionUser) => setSession({ mode: 'cognito', user });

/** Details first, then the emailed code, then the texted code, which may be skipped. */
export const RegisterForm: React.FC<Props> = ({ unconfirmed, onError }) => {
  const [step, setStep] = useState<'details' | 'email' | 'phone'>(unconfirmed ? 'email' : 'details');
  const [name, setName] = useState('');
  const [email, setEmail] = useState(unconfirmed?.email ?? '');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState(unconfirmed?.password ?? '');
  const [confirm, setConfirm] = useState('');
  const [birthdate, setBirthdate] = useState('');
  const [code, setCode] = useState('');
  const [user, setUser] = useState<SessionUser | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    onError(null);
    try {
      await action();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (step === 'details') {
      if (password !== confirm) return onError('The passwords do not match.');
      void run(async () => {
        await register({ name, email, phone, birthdate, password, confirm_password: confirm });
        setStep('email');
      });
    } else if (step === 'email') {
      void run(async () => {
        const done = await confirmRegistration(email, password, code);
        if (done.sms !== 'sent') return enter(done.user);
        setUser(done.user);
        setCode('');
        setStep('phone');
      });
    } else {
      void run(async () => {
        await verifyPhoneCode(code);
        enter(user!);
      });
    }
  };

  const resend = () =>
    run(async () => {
      const { sms } = await sendPhoneCode();
      setNotice(sms === 'sent' ? 'A new code is on its way.' : 'The text message could not be sent.');
    });

  if (step !== 'details') {
    const forPhone = step === 'phone';
    return (
      <form className="nk-auth-form" onSubmit={submit}>
        <p>
          {forPhone
            ? 'We texted a 6 digit code to your mobile number.'
            : `If ${email} can receive one, a 6 digit code is on its way.`}
        </p>
        <CodeInput label={forPhone ? 'Text message code' : 'Email code'} value={code} onChange={setCode} />
        <Button type="submit" variant="primary" disabled={busy || code.length !== 6}>
          {busy ? 'Please wait' : forPhone ? 'Verify mobile number' : 'Confirm email'}
        </Button>
        {forPhone && (
          <div className="nk-auth-links">
            <button type="button" className="nk-link" disabled={busy} onClick={() => void resend()}>
              Send a new code
            </button>
            <button type="button" className="nk-link" onClick={() => enter(user!)}>
              Skip for now
            </button>
          </div>
        )}
        {notice && <p role="status">{notice}</p>}
      </form>
    );
  }

  return (
    <form className="nk-auth-form" onSubmit={submit}>
      <label className="nk-field">
        <span>Full name</span>
        <input className="nk-input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} required />
      </label>
      <label className="nk-field">
        <span>Email</span>
        <input className="nk-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
      </label>
      <label className="nk-field">
        <span>Mobile number</span>
        <input className="nk-input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" maxLength={32} required />
      </label>
      <label className="nk-field">
        <span>Password</span>
        <input
          className="nk-input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          required
        />
      </label>
      <label className="nk-field">
        <span>Confirm password</span>
        <input
          className="nk-input"
          type="password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          required
        />
      </label>
      <label className="nk-field">
        <span>Birthdate</span>
        <input
          className="nk-input"
          type="date"
          value={birthdate}
          onChange={(e) => setBirthdate(e.target.value)}
          autoComplete="bday"
          min="1900-01-01"
          max={new Date().toISOString().slice(0, 10)}
          required
        />
      </label>
      <Button type="submit" variant="primary" disabled={busy}>
        {busy ? 'Please wait' : 'Create account'}
      </Button>
    </form>
  );
};
