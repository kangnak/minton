import { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { LOGOUT_URL, loginUrl, useAuth } from '../lib/auth';
import { PROVIDER_LABEL } from '../lib/types';

export default function Layout({ children }: { children: ReactNode }) {
  const { me, isAuthenticated, isAdmin, isLoading, providers } = useAuth();

  const nav = [
    { to: '/', label: 'Conferences', end: true },
    { to: '/players', label: 'Players', end: false },
    { to: '/leaderboard', label: 'Leaderboard', end: false },
    ...(isAdmin ? [{ to: '/access', label: 'Access', end: false }] : []),
  ];

  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <circle cx="16" cy="9" r="4" fill="currentColor" />
            <path
              d="M16 12.5 L10 27 h12 z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            <path d="M13 20 h6" stroke="currentColor" strokeWidth="1.2" opacity="0.6" />
          </svg>
          Minton
        </Link>
        <nav className="nav">
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        {isLoading ? null : isAuthenticated ? (
          <div className="row">
            <span className="small muted">{me.userDetails}</span>
            <a className="btn sm" href={LOGOUT_URL}>
              Sign out
            </a>
          </div>
        ) : (
          <div className="row">
            {providers.map((provider) => (
              <a key={provider} className="btn sm" href={loginUrl(provider)}>
                {PROVIDER_LABEL[provider]}
              </a>
            ))}
          </div>
        )}
      </header>
      <main className="main">{children}</main>
    </div>
  );
}
