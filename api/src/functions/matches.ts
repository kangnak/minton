import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { randomUUID } from 'node:crypto';
import { clean, getContainer } from '../lib/cosmos';
import { handler, HttpError, json, readJson, requireOrganizer, requireParam, requireViewer } from '../lib/http';
import { winnerOf } from '../lib/matchmaking';
import { assertValidSide, loadPlayers } from '../lib/roster';
import { Match, MatchScore } from '../lib/types';
import * as v from '../lib/validate';
import { readConference } from './conferences';

interface MatchBody {
  type?: unknown;
  order?: unknown;
  court?: unknown;
  red?: unknown;
  blue?: unknown;
  score?: { red?: unknown; blue?: unknown } | null;
}

export async function listMatchesFor(conferenceId: string): Promise<Match[]> {
  const container = await getContainer('matches');
  const { resources } = await container.items
    .query<Match>({
      query: 'SELECT * FROM c WHERE c.conferenceId = @id ORDER BY c["order"]',
      parameters: [{ name: '@id', value: conferenceId }],
    })
    .fetchAll();
  return resources.map(clean);
}

async function readMatch(conferenceId: string, matchId: string): Promise<Match> {
  const container = await getContainer('matches');
  const { resource } = await container.item(matchId, conferenceId).read<Match>();
  if (!resource) throw new HttpError(404, 'Match not found');
  return clean(resource);
}

function parseScore(raw: MatchBody['score']): MatchScore | undefined {
  if (raw === undefined || raw === null) return undefined;
  const score: MatchScore = {
    red: v.intInRange(raw.red, 'score.red', 0, 99),
    blue: v.intInRange(raw.blue, 'score.blue', 0, 99),
  };
  if (score.red === score.blue) {
    throw new HttpError(400, 'A match cannot end in a tie — one side must have more points');
  }
  return score;
}

export const listMatches = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireViewer(request);
  const conferenceId = requireParam(request, 'conferenceId');
  return json(200, await listMatchesFor(conferenceId));
});

export const createMatch = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireOrganizer(request);
  const conferenceId = requireParam(request, 'conferenceId');
  const conference = await readConference(conferenceId);
  const body = await readJson<MatchBody>(request);

  const type = v.matchType(body.type);
  const red = v.side(body.red, 'red');
  const blue = v.side(body.blue, 'blue');
  const players = await loadPlayers([...red, ...blue]);
  assertValidSide(red, 'red', type, conference, players);
  assertValidSide(blue, 'blue', type, conference, players);

  const existing = await listMatchesFor(conferenceId);
  const score = parseScore(body.score);
  const now = new Date().toISOString();

  const match: Match = {
    id: randomUUID(),
    conferenceId,
    order:
      body.order === undefined
        ? existing.length + 1
        : v.intInRange(body.order, 'order', 1, 999),
    type,
    court: body.court === undefined ? undefined : v.intInRange(body.court, 'court', 1, 12),
    red,
    blue,
    score,
    winner: winnerOf({ score }),
    status: score ? 'completed' : 'scheduled',
    createdAt: now,
    updatedAt: now,
  };

  const container = await getContainer('matches');
  await container.items.create(match);
  return json(201, match);
});

export const updateMatch = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireOrganizer(request);
  const conferenceId = requireParam(request, 'conferenceId');
  const matchId = requireParam(request, 'matchId');
  const conference = await readConference(conferenceId);
  const existing = await readMatch(conferenceId, matchId);
  const body = await readJson<MatchBody>(request);

  const type = body.type === undefined ? existing.type : v.matchType(body.type);
  const red = body.red === undefined ? existing.red : v.side(body.red, 'red');
  const blue = body.blue === undefined ? existing.blue : v.side(body.blue, 'blue');

  // Re-check the line-up whenever the players or the discipline move, since a
  // type change can invalidate a previously valid pair.
  if (body.red !== undefined || body.blue !== undefined || body.type !== undefined) {
    const players = await loadPlayers([...red, ...blue]);
    assertValidSide(red, 'red', type, conference, players);
    assertValidSide(blue, 'blue', type, conference, players);
  }

  // `score: null` clears a result and puts the match back on the schedule.
  const score = body.score === undefined ? existing.score : parseScore(body.score);

  const updated: Match = {
    ...existing,
    type,
    red,
    blue,
    order: body.order === undefined ? existing.order : v.intInRange(body.order, 'order', 1, 999),
    court:
      body.court === undefined
        ? existing.court
        : body.court === null
          ? undefined
          : v.intInRange(body.court, 'court', 1, 12),
    score,
    winner: winnerOf({ score }),
    status: score ? 'completed' : 'scheduled',
    updatedAt: new Date().toISOString(),
  };

  const container = await getContainer('matches');
  await container.item(matchId, conferenceId).replace(updated);
  return json(200, updated);
});

export const deleteMatch = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireOrganizer(request);
  const conferenceId = requireParam(request, 'conferenceId');
  const matchId = requireParam(request, 'matchId');
  await readMatch(conferenceId, matchId);
  const container = await getContainer('matches');
  await container.item(matchId, conferenceId).delete();
  return json(204, null);
});

app.http('listMatches', {
  route: 'conferences/{conferenceId}/matches',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: listMatches,
});
app.http('createMatch', {
  route: 'conferences/{conferenceId}/matches',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: createMatch,
});
app.http('updateMatch', {
  route: 'conferences/{conferenceId}/matches/{matchId}',
  methods: ['PATCH', 'PUT'],
  authLevel: 'anonymous',
  handler: updateMatch,
});
app.http('deleteMatch', {
  route: 'conferences/{conferenceId}/matches/{matchId}',
  methods: ['DELETE'],
  authLevel: 'anonymous',
  handler: deleteMatch,
});
