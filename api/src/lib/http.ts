import { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { resolveAccess, touchLastSeen } from './members';

export interface ClientPrincipal {
  identityProvider: string;
  userId: string;
  userDetails: string;
  userRoles: string[];
}

/**
 * Reads the principal Static Web Apps injects on every proxied request.
 * Returns null for anonymous callers.
 */
export function getPrincipal(request: HttpRequest): ClientPrincipal | null {
  const header = request.headers.get('x-ms-client-principal');
  if (!header) return null;
  try {
    const decoded = Buffer.from(header, 'base64').toString('utf8');
    const principal = JSON.parse(decoded) as ClientPrincipal;
    return { ...principal, userRoles: principal.userRoles ?? [] };
  } catch {
    return null;
  }
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function json(status: number, body: unknown): HttpResponseInit {
  return { status, jsonBody: body };
}

/**
 * Wraps a handler so thrown HttpErrors become proper status codes and anything
 * else becomes a logged 500 instead of a raw stack trace on the wire.
 */
export function handler(
  fn: (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit>,
) {
  return async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    try {
      return await fn(request, context);
    } catch (err) {
      if (err instanceof HttpError) {
        return json(err.status, { error: err.message });
      }
      context.error('Unhandled error', err);
      return json(500, { error: 'Internal server error' });
    }
  };
}

/** Requires an authenticated caller. SWA route rules are the first gate; this is the second. */
export function requireUser(request: HttpRequest): ClientPrincipal {
  const principal = getPrincipal(request);
  if (!principal) throw new HttpError(401, 'Authentication required');
  return principal;
}

/**
 * Requires a caller who is on the allowlist.
 *
 * Static Web Apps route rules are the first gate — they only let an
 * authenticated request through. This is the second and authoritative gate:
 * being signed in with any provider means nothing until the account appears on
 * the allowlist.
 */
export async function requireOrganizer(request: HttpRequest): Promise<ClientPrincipal> {
  const principal = requireUser(request);
  const access = await resolveAccess(principal);
  if (!access.allowlisted) {
    throw new HttpError(
      403,
      `${principal.userDetails} is not on the allowlist for this site`,
    );
  }
  if (access.member) void touchLastSeen(access.member);
  return principal;
}

/** Requires a caller who may additionally manage the allowlist. */
export async function requireAdmin(request: HttpRequest): Promise<ClientPrincipal> {
  const principal = requireUser(request);
  const access = await resolveAccess(principal);
  if (!access.allowlisted) {
    throw new HttpError(403, `${principal.userDetails} is not on the allowlist for this site`);
  }
  if (!access.isAdmin) {
    throw new HttpError(403, 'Only an administrator can manage the allowlist');
  }
  return principal;
}

/**
 * Guards read endpoints. The site is private by default: only allowlisted
 * people can read club data. Setting the PUBLIC_READ app setting to "true"
 * opens read-only access to anyone with the link — pair it with the matching
 * route-rule change in staticwebapp.config.json.
 */
export async function requireViewer(request: HttpRequest): Promise<void> {
  if (process.env.PUBLIC_READ === 'true') return;
  await requireOrganizer(request);
}

export async function readJson<T>(request: HttpRequest): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON');
  }
}

export function requireParam(request: HttpRequest, name: string): string {
  const value = request.params[name];
  if (!value) throw new HttpError(400, `Missing route parameter: ${name}`);
  return value;
}
