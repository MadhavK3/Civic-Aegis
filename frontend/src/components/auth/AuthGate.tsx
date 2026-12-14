import React, { useCallback, useEffect, useState } from 'react';
import { loadSession } from '../../api/auth';
import { useSession } from '../../state/session';
import { Button, Callout } from '../ui/primitives';
import { AuthScreen } from './AuthScreen';

/** Keeps the dashboard closed until the backend says someone is signed in. */
export const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { mode, user } = useSession();
  const [failed, setFailed] = useState(false);

  const check = useCallback(() => {
    loadSession().then(
      () => setFailed(false),
      () => setFailed(true)
    );
  }, []);

  useEffect(check, [check]);

  if (user) return <>{children}</>;
  if (mode === 'cognito') return <AuthScreen />;

  return (
    <div className="nk-auth">
      {failed || mode ? (
        <div className="nk-card nk-auth-card">
          <Callout tone="critical" role="alert">
            {failed ? 'The server cannot be reached.' : 'Sign in through your organisation, then try again.'}
          </Callout>
          <Button variant="primary" onClick={check}>
            Try again
          </Button>
        </div>
      ) : (
        <p role="status">Checking sign-in</p>
      )}
    </div>
  );
};
