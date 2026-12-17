import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { getPrincipal, handler, json } from '../lib/http';
import { PROVIDERS, Provider, resolveAccess } from '../lib/members';

/** Providers the deployment actually offers, in the order the UI shows them. */
function enabledProviders(): Provider[] {
  const configured = process.env.AUTH_PROVIDERS;
  if (!configured) {
    // Google is a custom provider and off unless it has been switched on.
    return PROVIDERS.filter((p) => p !== 'google');
  }
  const wanted = configured.split(/[,;\s]+/).map((p) => p.trim().toLowerCase());
  return PROVIDERS.filter((p) => wanted.includes(p));
}

/**
 * Describes the caller to the front end so it can show the right gate: signed
 * out, signed in but not on the allowlist, or allowed in. Stays reachable
 * anonymously — it is how the SPA learns it needs to send someone to sign in.
 */
export const me = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  const publicRead = process.env.PUBLIC_READ === 'true';
  const providers = enabledProviders();
  const principal = getPrincipal(request);

  if (!principal) {
    return json(200, {
      authenticated: false,
      allowlisted: false,
      isAdmin: false,
      publicRead,
      providers,
    });
  }

  const access = await resolveAccess(principal);
  return json(200, {
    authenticated: true,
    allowlisted: access.allowlisted,
    isAdmin: access.isAdmin,
    publicRead,
    providers,
    userId: principal.userId,
    userDetails: principal.userDetails,
    identityProvider: principal.identityProvider,
    displayName: access.member?.displayName,
  });
});

app.http('me', { route: 'me', methods: ['GET'], authLevel: 'anonymous', handler: me });
