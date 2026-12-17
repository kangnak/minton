import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { randomUUID } from 'node:crypto';
import { clean, getContainer } from '../lib/cosmos';
import { handler, HttpError, json, readJson, requireOrganizer, requireParam, requireViewer } from '../lib/http';
import { Player } from '../lib/types';
import * as v from '../lib/validate';

interface PlayerBody {
  name?: unknown;
  gender?: unknown;
  grade?: unknown;
  active?: unknown;
  notes?: unknown;
}

async function readPlayer(id: string): Promise<Player> {
  const container = await getContainer('players');
  const { resource } = await container.item(id, id).read<Player>();
  if (!resource) throw new HttpError(404, 'Player not found');
  return clean(resource);
}

export const listPlayers = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireViewer(request);
  const container = await getContainer('players');
  const includeInactive = request.query.get('includeInactive') === 'true';
  const query = includeInactive
    ? 'SELECT * FROM c ORDER BY c.name'
    : 'SELECT * FROM c WHERE c.active = true ORDER BY c.name';
  const { resources } = await container.items.query<Player>(query).fetchAll();
  return json(200, resources.map(clean));
});

export const getPlayer = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireViewer(request);
  return json(200, await readPlayer(requireParam(request, 'id')));
});

export const createPlayer = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireOrganizer(request);
  const body = await readJson<PlayerBody>(request);
  const now = new Date().toISOString();
  const player: Player = {
    id: randomUUID(),
    name: v.str(body.name, 'name'),
    gender: v.gender(body.gender),
    grade: v.grade(body.grade),
    active: v.bool(body.active, true),
    notes: v.optionalStr(body.notes, 'notes'),
    createdAt: now,
    updatedAt: now,
  };
  const container = await getContainer('players');
  await container.items.create(player);
  return json(201, player);
});

export const updatePlayer = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireOrganizer(request);
  const id = requireParam(request, 'id');
  const existing = await readPlayer(id);
  const body = await readJson<PlayerBody>(request);

  const updated: Player = {
    ...existing,
    name: body.name === undefined ? existing.name : v.str(body.name, 'name'),
    gender: body.gender === undefined ? existing.gender : v.gender(body.gender),
    grade: body.grade === undefined ? existing.grade : v.grade(body.grade),
    active: body.active === undefined ? existing.active : v.bool(body.active, existing.active),
    notes: body.notes === undefined ? existing.notes : v.optionalStr(body.notes, 'notes'),
    updatedAt: new Date().toISOString(),
  };
  const container = await getContainer('players');
  await container.item(id, id).replace(updated);
  return json(200, updated);
});

/**
 * Players are referenced by historical matches, so deletion is a soft delete:
 * the player is marked inactive and disappears from roster pickers while past
 * results keep resolving their name.
 */
export const deletePlayer = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireOrganizer(request);
  const id = requireParam(request, 'id');
  const existing = await readPlayer(id);
  const updated: Player = { ...existing, active: false, updatedAt: new Date().toISOString() };
  const container = await getContainer('players');
  await container.item(id, id).replace(updated);
  return json(200, updated);
});

app.http('listPlayers', { route: 'players', methods: ['GET'], authLevel: 'anonymous', handler: listPlayers });
app.http('createPlayer', { route: 'players', methods: ['POST'], authLevel: 'anonymous', handler: createPlayer });
app.http('getPlayer', { route: 'players/{id}', methods: ['GET'], authLevel: 'anonymous', handler: getPlayer });
app.http('updatePlayer', { route: 'players/{id}', methods: ['PATCH', 'PUT'], authLevel: 'anonymous', handler: updatePlayer });
app.http('deletePlayer', { route: 'players/{id}', methods: ['DELETE'], authLevel: 'anonymous', handler: deletePlayer });
