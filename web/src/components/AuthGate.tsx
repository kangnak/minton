import { ReactNode } from 'react';
import { LOGOUT_URL, useAuth } from '../lib/auth';
import { PROVIDER_LABEL } from '../lib/types';
import ProviderButton from './ProviderButton';

function Screen({ children }: { children: ReactNode }) {
  return (
    <div className="gate">
      <div className="gate-card card">
        <div className="gate-brand">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <circle cx="16" cy="9" r="4" fill="currentColor" />
            <path d="M16 12.5 L10 27 h12 z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
            <path d="M13 20 h6" stroke="currentColor" strokeWidth="1.2" opacity="0.6" />
          </svg>
          <span>Minton</span>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Decides what an arriving visitor sees. Three outcomes:
 *   - signed out            → the Google sign-in screen
 *   - signed in, not listed  → a dead end explaining who to ask
 *   - on the allowlist       → the app
 *
 * When PUBLIC_READ is on, signed-out visitors fall through to the app in
 * read-only mode instead of hitting the sign-in screen.
 */
export default function AuthGate({ children }: { children: ReactNode }) {
  const { me, isAuthenticated, canEdit, isLoading, providers } = useAuth();

  if (isLoading) {
    return (
      <Screen>
        <p className="muted small">Checking your access…</p>
      </Screen>
    );
  }

  if (!isAuthenticated) {
    if (me.publicRead) return <>{children}</>;
    return (
      <Screen>
        <h1>Badminton conference organizer</h1>
        <p className="muted">
          This site is private to the club. Sign in with the account your organizer added to the
          invite list.
        </p>
        <div className="gate-providers">
          {providers.map((provider, index) => (
            <ProviderButton key={provider} provider={provider} primary={index === 0} />
          ))}
        </div>
      </Screen>
    );
  }

  if (!canEdit) {
    return (
      <Screen>
        <h1>You're not on the invite list</h1>
        <p className="muted">
          You signed in as <strong>{me.userDetails}</strong>
          {me.identityProvider ? ` via ${PROVIDER_LABEL[me.identityProvider]}` : ''}, but that
          account hasn't been added to this club's allowlist yet.
        </p>
        <p className="muted small">
          Ask an organizer to add it under <em>Access</em> — tell them which sign-in you used, since
          invitations are per provider. Access takes effect as soon as they add you; just reload.
        </p>
        <div className="row" style={{ justifyContent: 'center', marginTop: '0.5rem' }}>
          <a className="btn" href={LOGOUT_URL}>
            Sign out
          </a>
        </div>
      </Screen>
    );
  }

  return <>{children}</>;
}
