import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { randomUUID } from 'node:crypto';
import { getContainer } from '../lib/cosmos';
import { handler, HttpError, json, readJson, requireOrganizer, requireParam } from '../lib/http';
import { balanceTeams, generateSchedule } from '../lib/matchmaking';
import { loadPlayers, loadRoster } from '../lib/roster';
import { Match } from '../lib/types';
import * as v from '../lib/validate';
import { listMatchesFor } from './matches';
import { readConference, saveConference } from './conferences';

interface GenerateBody {
  seed?: unknown;
  /** Required to overwrite a schedule that already has recorded results. */
  replace?: unknown;
  scheduleConfig?: unknown;
}

/**
 * Builds the day's running order from the conference roster. Existing matches
 * are replaced; recorded results are only discarded when the caller explicitly
 * asks for it.
 */
export const generate = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireOrganizer(request);
  const conferenceId = requireParam(request, 'conferenceId');
  let conference = await readConference(conferenceId);
  const body = await readJson<GenerateBody>(request);

  if (body.scheduleConfig !== undefined) {
    conference = await saveConference({
      ...conference,
      scheduleConfig: v.scheduleConfig(body.scheduleConfig),
    });
  }

  const existing = await listMatchesFor(conferenceId);
  const completed = existing.filter((m) => m.status === 'completed');
  if (completed.length && body.replace !== true) {
    throw new HttpError(
      409,
      `${completed.length} match${completed.length === 1 ? ' has' : 'es have'} recorded results. ` +
        'Re-send with replace=true to discard them and rebuild the schedule.',
    );
  }

  const roster = await loadRoster(conference);
  if (!roster.red.length || !roster.blue.length) {
    throw new HttpError(400, 'Both teams need players before a schedule can be generated');
  }

  const result = generateSchedule({
    config: conference.scheduleConfig,
    roster,
    courts: conference.courts,
    seed: body.seed === undefined ? Date.now() : v.intInRange(body.seed, 'seed', 0, 2 ** 31 - 1),
  });

  const container = await getContainer('matches');
  for (const match of existing) {
    await container.item(match.id, conferenceId).delete();
  }

  const now = new Date().toISOString();
  const created: Match[] = [];
  for (const generated of result.matches) {
    const match: Match = {
      id: randomUUID(),
      conferenceId,
      ...generated,
      status: 'scheduled',
      createdAt: now,
      updatedAt: now,
    };
    await container.items.create(match);
    created.push(match);
  }

  return json(200, { matches: created, skipped: result.skipped });
});

interface BalanceBody {
  playerIds?: unknown;
  seed?: unknown;
  /** When true the proposed split is saved onto the conference. */
  apply?: unknown;
}

/**
 * Splits a list of players into red and blue teams of comparable strength and
 * gender mix. Returns the proposal; saves it when `apply` is true.
 */
export const balance = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireOrganizer(request);
  const conferenceId = requireParam(request, 'conferenceId');
  const conference = await readConference(conferenceId);
  const body = await readJson<BalanceBody>(request);

  const ids =
    body.playerIds === undefined
      ? [...conference.teams.red.playerIds, ...conference.teams.blue.playerIds]
      : v.playerIdList(body.playerIds, 'playerIds');
  if (ids.length < 4) {
    throw new HttpError(400, 'At least four players are needed to form two teams');
  }

  const players = await loadPlayers(ids);
  const missing = ids.filter((id) => !players.has(id));
  if (missing.length) throw new HttpError(400, `Unknown player id: ${missing[0]}`);

  const split = balanceTeams(
    ids.map((id) => players.get(id)!),
    body.seed === undefined ? Date.now() : v.intInRange(body.seed, 'seed', 0, 2 ** 31 - 1),
  );

  if (body.apply === true) {
    const saved = await saveConference({
      ...conference,
      teams: {
        red: { ...conference.teams.red, playerIds: split.red },
        blue: { ...conference.teams.blue, playerIds: split.blue },
      },
    });
    return json(200, { teams: saved.teams, conference: saved });
  }

  return json(200, { teams: { red: split.red, blue: split.blue } });
});

app.http('generateSchedule', {
  route: 'conferences/{conferenceId}/schedule',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: generate,
});
app.http('balanceTeams', {
  route: 'conferences/{conferenceId}/balance',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: balance,
});
