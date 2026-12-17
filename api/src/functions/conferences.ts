import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { randomUUID } from 'node:crypto';
import { clean, getContainer } from '../lib/cosmos';
import { handler, HttpError, json, readJson, requireOrganizer, requireParam, requireViewer } from '../lib/http';
import { Conference, Match, TeamColor } from '../lib/types';
import * as v from '../lib/validate';

interface ConferenceBody {
  name?: unknown;
  date?: unknown;
  venue?: unknown;
  courts?: unknown;
  status?: unknown;
  scheduleConfig?: unknown;
  teams?: { red?: { name?: unknown; playerIds?: unknown }; blue?: { name?: unknown; playerIds?: unknown } };
}

export async function readConference(id: string): Promise<Conference> {
  const container = await getContainer('conferences');
  const { resource } = await container.item(id, id).read<Conference>();
  if (!resource) throw new HttpError(404, 'Conference not found');
  return clean(resource);
}

export async function saveConference(conference: Conference): Promise<Conference> {
  const container = await getContainer('conferences');
  const updated = { ...conference, updatedAt: new Date().toISOString() };
  await container.item(conference.id, conference.id).replace(updated);
  return updated;
}

/** Rejects a roster that puts the same player on both sides. */
function assertDisjoint(teams: Record<TeamColor, { playerIds: string[] }>): void {
  const overlap = teams.red.playerIds.filter((id) => teams.blue.playerIds.includes(id));
  if (overlap.length) {
    throw new HttpError(400, 'A player cannot be on both the red and blue team');
  }
}

export const listConferences = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireViewer(request);
  const container = await getContainer('conferences');
  const { resources } = await container.items
    .query<Conference>('SELECT * FROM c ORDER BY c.date DESC')
    .fetchAll();
  return json(200, resources.map(clean));
});

export const getConference = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireViewer(request);
  return json(200, await readConference(requireParam(request, 'id')));
});

export const createConference = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireOrganizer(request);
  const body = await readJson<ConferenceBody>(request);
  const now = new Date().toISOString();
  const date = v.isoDate(body.date);

  const conference: Conference = {
    id: randomUUID(),
    name: v.str(body.name, 'name'),
    date,
    venue: v.optionalStr(body.venue, 'venue'),
    courts: body.courts === undefined ? 1 : v.intInRange(body.courts, 'courts', 1, 12),
    status: body.status === undefined ? 'draft' : v.status(body.status),
    scheduleConfig: v.scheduleConfig(body.scheduleConfig ?? { MD: 4, WD: 4, XD: 4 }),
    teams: {
      red: {
        name: v.optionalStr(body.teams?.red?.name, 'teams.red.name', 60) ?? 'Red',
        playerIds: body.teams?.red?.playerIds ? v.playerIdList(body.teams.red.playerIds, 'teams.red.playerIds') : [],
      },
      blue: {
        name: v.optionalStr(body.teams?.blue?.name, 'teams.blue.name', 60) ?? 'Blue',
        playerIds: body.teams?.blue?.playerIds ? v.playerIdList(body.teams.blue.playerIds, 'teams.blue.playerIds') : [],
      },
    },
    createdAt: now,
    updatedAt: now,
  };
  assertDisjoint(conference.teams);

  const container = await getContainer('conferences');
  await container.items.create(conference);
  return json(201, conference);
});

export const updateConference = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireOrganizer(request);
  const id = requireParam(request, 'id');
  const existing = await readConference(id);
  const body = await readJson<ConferenceBody>(request);

  const updated: Conference = {
    ...existing,
    name: body.name === undefined ? existing.name : v.str(body.name, 'name'),
    date: body.date === undefined ? existing.date : v.isoDate(body.date),
    venue: body.venue === undefined ? existing.venue : v.optionalStr(body.venue, 'venue'),
    courts: body.courts === undefined ? existing.courts : v.intInRange(body.courts, 'courts', 1, 12),
    status: body.status === undefined ? existing.status : v.status(body.status),
    scheduleConfig:
      body.scheduleConfig === undefined ? existing.scheduleConfig : v.scheduleConfig(body.scheduleConfig),
    teams: {
      red: {
        name: v.optionalStr(body.teams?.red?.name, 'teams.red.name', 60) ?? existing.teams.red.name,
        playerIds:
          body.teams?.red?.playerIds === undefined
            ? existing.teams.red.playerIds
            : v.playerIdList(body.teams.red.playerIds, 'teams.red.playerIds'),
      },
      blue: {
        name: v.optionalStr(body.teams?.blue?.name, 'teams.blue.name', 60) ?? existing.teams.blue.name,
        playerIds:
          body.teams?.blue?.playerIds === undefined
            ? existing.teams.blue.playerIds
            : v.playerIdList(body.teams.blue.playerIds, 'teams.blue.playerIds'),
      },
    },
  };
  assertDisjoint(updated.teams);

  return json(200, await saveConference(updated));
});

export const deleteConference = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireOrganizer(request);
  const id = requireParam(request, 'id');
  await readConference(id);

  // Matches are partitioned by conferenceId, so the whole day's records are
  // removed in one partition scan before the conference itself goes.
  const matchContainer = await getContainer('matches');
  const { resources } = await matchContainer.items
    .query<Match>({
      query: 'SELECT c.id FROM c WHERE c.conferenceId = @id',
      parameters: [{ name: '@id', value: id }],
    })
    .fetchAll();
  for (const match of resources) {
    await matchContainer.item(match.id, id).delete();
  }

  const container = await getContainer('conferences');
  await container.item(id, id).delete();
  return json(204, null);
});

app.http('listConferences', { route: 'conferences', methods: ['GET'], authLevel: 'anonymous', handler: listConferences });
app.http('createConference', { route: 'conferences', methods: ['POST'], authLevel: 'anonymous', handler: createConference });
app.http('getConference', { route: 'conferences/{id}', methods: ['GET'], authLevel: 'anonymous', handler: getConference });
app.http('updateConference', { route: 'conferences/{id}', methods: ['PATCH', 'PUT'], authLevel: 'anonymous', handler: updateConference });
app.http('deleteConference', { route: 'conferences/{id}', methods: ['DELETE'], authLevel: 'anonymous', handler: deleteConference });
