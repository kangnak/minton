import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { clean, getContainer } from '../lib/cosmos';
import { handler, json, requireParam, requireViewer } from '../lib/http';
import { computePlayerStats, computeStandings } from '../lib/standings';
import { Match } from '../lib/types';
import { listMatchesFor } from './matches';
import { readConference } from './conferences';

/** Scoreboard for one conference: team standings plus per-player records. */
export const conferenceStandings = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireViewer(request);
  const conferenceId = requireParam(request, 'conferenceId');
  const conference = await readConference(conferenceId);
  const matches = await listMatchesFor(conferenceId);
  return json(200, {
    conferenceId,
    teams: conference.teams,
    standings: computeStandings(matches),
    players: computePlayerStats(matches),
  });
});

/** All-time per-player record across every conference. */
export const playerLeaderboard = handler(async (request: HttpRequest): Promise<HttpResponseInit> => {
  await requireViewer(request);
  const container = await getContainer('matches');
  const { resources } = await container.items
    .query<Match>("SELECT * FROM c WHERE c.status = 'completed'")
    .fetchAll();
  return json(200, computePlayerStats(resources.map(clean)));
});

app.http('conferenceStandings', {
  route: 'conferences/{conferenceId}/standings',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: conferenceStandings,
});
app.http('playerLeaderboard', {
  route: 'stats/players',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: playerLeaderboard,
});
