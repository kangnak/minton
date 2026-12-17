import { clean, getContainer } from './cosmos';
import { ClientPrincipal, HttpError } from './http';

/**
 * Roles granted by the allowlist.
 * - `organizer` may edit players, conferences, and match records.
 * - `admin` may additionally manage the allowlist itself.
 */
export type MemberRole = 'organizer' | 'admin';

/**
 * Identity providers Static Web Apps can hand us. `aad` and `github` are
 * pre-configured on every plan; `google` is a custom provider that has to be
 * switched on deliberately (see scripts/google-login.mjs).
 */
export const PROVIDERS = ['aad', 'github', 'google'] as const;
export type Provider = (typeof PROVIDERS)[number];

export const PROVIDER_LABEL: Record<Provider, string> = {
  aad: 'Microsoft',
  github: 'GitHub',
  google: 'Google',
};

/**
 * What each provider puts in `userDetails`, which is the only identifier the
 * API ever sees. Microsoft and Google send an email address; GitHub sends the
 * account's username.
 */
export const PROVIDER_IDENTIFIER: Record<Provider, 'email' | 'username'> = {
  aad: 'email',
  github: 'username',
  google: 'email',
};

export interface Member {
  /** `${provider}:${identifier}`, lowercased — also the Cosmos id. */
  id: string;
  provider: Provider;
  /** Email for Microsoft and Google, username for GitHub. Lowercased. */
  identifier: string;
  role: MemberRole;
  displayName?: string;
  note?: string;
  addedBy: string;
  addedAt: string;
  /** Set the first time this member actually uses the app. */
  lastSeenAt?: string;
}

export function isProvider(value: unknown): value is Provider {
  return typeof value === 'string' && (PROVIDERS as readonly string[]).includes(value);
}

export function parseProvider(value: unknown): Provider {
  if (!isProvider(value)) {
    throw new HttpError(400, `provider must be one of ${PROVIDERS.join(', ')}`);
  }
  return value;
}

/**
 * Validates the identifier for a provider. Microsoft and Google entries must
 * look like an email, because that is what those providers will send back.
 */
export function normalizeIdentifier(value: unknown, provider: Provider): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new HttpError(400, 'An identifier is required');
  }
  const identifier = value.trim().toLowerCase();
  if (identifier.length > 200) throw new HttpError(400, 'Identifier is too long');
  if (PROVIDER_IDENTIFIER[provider] === 'email' && !identifier.includes('@')) {
    throw new HttpError(
      400,
      `${PROVIDER_LABEL[provider]} accounts are identified by email address`,
    );
  }
  if (identifier.includes(':')) {
    throw new HttpError(400, 'Identifier cannot contain a colon');
  }
  return identifier;
}

export function memberKey(provider: string, identifier: string): string {
  return `${provider.trim().toLowerCase()}:${identifier.trim().toLowerCase()}`;
}

/**
 * Bootstrap entries from app settings. These are always administrators, so a
 * freshly deployed site is never locked out, and they cannot be removed
 * through the API.
 *
 * An entry may be provider-qualified (`github:octocat`) or bare
 * (`you@club.com`); a bare entry matches that identifier on any provider.
 */
export function bootstrapEntries(): Set<string> {
  const raw = process.env.ALLOWED_USERS ?? process.env.ALLOWED_EMAILS ?? '';
  return new Set(
    raw
      .split(/[,;\s]+/)
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isBootstrapAdmin(provider: string, identifier: string): boolean {
  const entries = bootstrapEntries();
  if (entries.has(memberKey(provider, identifier))) return true;
  // A bare entry is not tied to a provider.
  return entries.has(identifier.trim().toLowerCase());
}

export async function findMember(id: string): Promise<Member | null> {
  const key = id.toLowerCase();
  const container = await getContainer('members');
  const { resource } = await container.item(key, key).read<Member>();
  return resource ? clean(resource) : null;
}

export async function listMembers(): Promise<Member[]> {
  const container = await getContainer('members');
  const { resources } = await container.items
    .query<Member>('SELECT * FROM c ORDER BY c.id')
    .fetchAll();
  return resources.map(clean);
}

export interface Access {
  allowlisted: boolean;
  isAdmin: boolean;
  /** True when the grant came from app settings rather than the database. */
  bootstrap: boolean;
  member: Member | null;
}

const DENIED: Access = { allowlisted: false, isAdmin: false, bootstrap: false, member: null };

/**
 * Decides what a signed-in caller may do.
 *
 * Enforcement lives here rather than in Static Web Apps route rules because
 * role-mapping at the edge needs a `rolesSource` function, which is a
 * Standard-plan feature. Checking on every request works on the Free plan too,
 * and has the nicer property that revoking access takes effect immediately
 * instead of when the user's session cookie is next reissued.
 */
export async function resolveAccess(principal: ClientPrincipal): Promise<Access> {
  const provider = principal.identityProvider?.toLowerCase() ?? '';
  const identifier = principal.userDetails?.trim().toLowerCase() ?? '';
  if (!provider || !identifier) return DENIED;

  if (isBootstrapAdmin(provider, identifier)) {
    return { allowlisted: true, isAdmin: true, bootstrap: true, member: null };
  }

  let member: Member | null = null;
  try {
    member = await findMember(memberKey(provider, identifier));
  } catch {
    // An unreachable database must never accidentally grant access.
    return DENIED;
  }
  if (!member) return DENIED;

  return {
    allowlisted: true,
    isAdmin: member.role === 'admin',
    bootstrap: false,
    member,
  };
}

/** Best-effort last-seen stamp; never fails a request. */
export async function touchLastSeen(member: Member): Promise<void> {
  try {
    const container = await getContainer('members');
    await container
      .item(member.id, member.id)
      .replace({ ...member, lastSeenAt: new Date().toISOString() });
  } catch {
    // Recording the visit is not worth failing a request over.
  }
}
