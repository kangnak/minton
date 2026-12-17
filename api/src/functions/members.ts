import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { getContainer } from '../lib/cosmos';
import { handler, HttpError, json, readJson, requireAdmin, requireParam } from '../lib/http';
import {
  bootstrapEntries,
  findMember,
  listMembers,
  Member,
  MemberRole,
  memberKey,
  normalizeIdentifier,
  parseProvider,
  PROVIDERS,
} from '../lib/members';
import * as v from '../lib/validate';

interface MemberBody {
  provider?: unknown;
  identifier?: unknown;
  role?: unknown;
  displayName?: unknown;
  note?: unknown;
}

function parseRole(value: unknown, fallback?: MemberRole): MemberRole {
  if (value === undefined && fallback) return fallback;
  if (value !== 'organizer' && value !== 'admin') {
    throw new HttpError(400, 'role must be "organizer" or "admin"');
  }
  return value;
}

/**
 * Lists the allowlist. Bootstrap entries from app settings are merged in as
 * read-only rows so the screen shows everyone who can get in, not just the
 * people invited through the app.
 */
export const list = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireAdmin(request);
  const stored = await listMembers();
  const storedIds = new Set(stored.map((m) => m.id));

  const bootstrap = [...bootstrapEntries()]
    .filter((entry) => !storedIds.has(entry))
    .map((entry) => {
      const [maybeProvider, ...rest] = entry.split(':');
      const qualified = rest.length > 0 && (PROVIDERS as readonly string[]).includes(maybeProvider);
      return {
        id: entry,
        // A bare entry is not tied to a provider; report that honestly.
        provider: qualified ? maybeProvider : null,
        identifier: qualified ? rest.join(':') : entry,
        role: 'admin' as MemberRole,
        addedBy: 'app settings',
        addedAt: '',
        readOnly: true,
      };
    });

  return json(200, {
    members: [
      ...bootstrap,
      ...stored.map((m) => ({
        ...m,
        // Rows written before invitations were scoped to a provider have no
        // provider/identifier. Fall back to the id so they stay visible and
        // removable instead of rendering as a blank line.
        provider: m.provider ?? null,
        identifier: m.identifier ?? m.id,
        readOnly: false,
      })),
    ],
    bootstrapCount: bootstrap.length,
  });
});

export const create = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  const principal = await requireAdmin(request);
  const body = await readJson<MemberBody>(request);

  const provider = parseProvider(body.provider);
  const identifier = normalizeIdentifier(body.identifier, provider);
  const id = memberKey(provider, identifier);

  if (await findMember(id)) {
    throw new HttpError(409, `${identifier} is already on the allowlist for ${provider}`);
  }

  const member: Member = {
    id,
    provider,
    identifier,
    role: parseRole(body.role, 'organizer'),
    displayName: v.optionalStr(body.displayName, 'displayName', 120),
    note: v.optionalStr(body.note, 'note', 300),
    addedBy: principal.userDetails,
    addedAt: new Date().toISOString(),
  };

  const container = await getContainer('members');
  await container.items.create(member);
  return json(201, member);
});

export const update = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  const principal = await requireAdmin(request);
  const id = requireParam(request, 'id').toLowerCase();
  const existing = await findMember(id);
  if (!existing) throw new HttpError(404, 'That account is not on the allowlist');

  const body = await readJson<MemberBody>(request);
  const nextRole = parseRole(body.role, existing.role);

  // Stop the last admin from demoting themselves and locking everyone out of
  // allowlist management.
  const isSelf = existing.id === memberKey(principal.identityProvider, principal.userDetails);
  if (isSelf && nextRole !== 'admin') {
    const otherAdmins = (await listMembers()).filter(
      (m) => m.role === 'admin' && m.id !== existing.id,
    );
    if (!otherAdmins.length && bootstrapEntries().size === 0) {
      throw new HttpError(400, 'You are the only administrator — promote someone else first');
    }
  }

  const updated: Member = {
    ...existing,
    role: nextRole,
    displayName:
      body.displayName === undefined
        ? existing.displayName
        : v.optionalStr(body.displayName, 'displayName', 120),
    note: body.note === undefined ? existing.note : v.optionalStr(body.note, 'note', 300),
  };

  const container = await getContainer('members');
  await container.item(id, id).replace(updated);
  return json(200, updated);
});

export const remove = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  const principal = await requireAdmin(request);
  const id = requireParam(request, 'id').toLowerCase();
  const existing = await findMember(id);
  if (!existing) throw new HttpError(404, 'That account is not on the allowlist');

  if (existing.id === memberKey(principal.identityProvider, principal.userDetails)) {
    throw new HttpError(400, 'You cannot remove your own access');
  }

  const container = await getContainer('members');
  await container.item(id, id).delete();
  return json(204, null);
});

app.http('listMembers', { route: 'members', methods: ['GET'], authLevel: 'anonymous', handler: list });
app.http('createMember', { route: 'members', methods: ['POST'], authLevel: 'anonymous', handler: create });
app.http('updateMember', { route: 'members/{id}', methods: ['PATCH', 'PUT'], authLevel: 'anonymous', handler: update });
app.http('deleteMember', { route: 'members/{id}', methods: ['DELETE'], authLevel: 'anonymous', handler: remove });
