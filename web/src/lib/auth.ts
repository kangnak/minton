import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { Me, Provider } from './types';

const SIGNED_OUT: Me = {
  authenticated: false,
  allowlisted: false,
  isAdmin: false,
  publicRead: false,
  providers: ['aad', 'github'],
};

/**
 * Static Web Apps runs the sign-in flow; `/api/me` reports who arrived and
 * whether they are on the allowlist. An unreachable API is treated as signed
 * out rather than an error, so the sign-in screen still renders.
 */
export function useAuth() {
  const query = useQuery<Me>({
    queryKey: ['me'],
    queryFn: api.me,
    staleTime: 5 * 60_000,
  });
  const me = query.data ?? SIGNED_OUT;
  return {
    me,
    isAuthenticated: me.authenticated,
    /** On the allowlist — may edit club data. */
    canEdit: me.allowlisted,
    isAdmin: me.isAdmin,
    providers: me.providers?.length ? me.providers : SIGNED_OUT.providers,
    isLoading: query.isLoading,
  };
}

export function loginUrl(provider: Provider): string {
  const target = encodeURIComponent(window.location.pathname + window.location.search);
  return `/.auth/login/${provider}?post_login_redirect_uri=${target}`;
}

export const LOGOUT_URL = '/.auth/logout?post_logout_redirect_uri=/';
