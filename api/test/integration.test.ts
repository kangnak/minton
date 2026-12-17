import './setup-integration';

import { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { getDatabase } from '../src/lib/cosmos';
import * as conferences from '../src/functions/conferences';
import * as matchesApi from '../src/functions/matches';
import * as me from '../src/functions/me';
import * as members from '../src/functions/members';
import * as players from '../src/functions/players';
import * as schedule from '../src/functions/schedule';
import * as stats from '../src/functions/stats';

type Caller = { provider: string; userDetails: string } | null;

const ANON: Caller = null;
const OUTSIDER: Caller = { provider: 'github', userDetails: 'stranger' };
const ORGANIZER: Caller = { provider: 'aad', userDetails: 'coach@club.io' };
/** Comes from ALLOWED_USERS, so this caller is an admin without a database row. */
const ADMIN: Caller = { provider: 'aad', userDetails: 'boss@club.io' };
const GITHUB_ORGANIZER: Caller = { provider: 'github', userDetails: 'octocat' };

/** Builds the request a Static Web Apps proxy would hand the Functions host. */
function req(
  method: string,
  path: string,
  options: { caller?: Caller; body?: unknown; params?: Record<string, string> } = {},
): HttpRequest {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const caller = options.caller ?? null;
  if (caller) {
    // Exactly what Static Web Apps injects: provider, id, display name, and
    // the generic `authenticated` role. No app-specific roles — the allowlist
    // is resolved server-side on every request.
    headers['x-ms-client-principal'] = Buffer.from(
      JSON.stringify({
        identityProvider: caller.provider,
        userId: `${caller.provider}-${caller.userDetails}`,
        userDetails: caller.userDetails,
        userRoles: ['anonymous', 'authenticated'],
      }),
    ).toString('base64');
  }
  return new HttpRequest({
    url: `https://localhost/api${path}`,
    method,
    headers,
    params: options.params ?? {},
    body: options.body === undefined ? undefined : { string: JSON.stringify(options.body) },
  });
}

const ctx = new InvocationContext({ functionName: 'test', invocationId: 'test' });

async function call(
  fn: (r: HttpRequest, c: InvocationContext) => Promise<HttpResponseInit>,
  request: HttpRequest,
): Promise<{ status: number; body: any }> {
  const response = await fn(request, ctx);
  return { status: response.status ?? 200, body: response.jsonBody };
}

describe('API integration (requires the local Cosmos emulator)', () => {
  before(async () => {
    await getDatabase();
  });

  after(async () => {
    const database = await getDatabase();
    await database.delete();
  });

  describe('the allowlist gate', () => {
    it('turns away an account that was never invited', async () => {
      const res = await call(
        players.listPlayers,
        req('GET', '/players', { caller: { provider: 'aad', userDetails: 'nobody@example.com' } }),
      );
      assert.equal(res.status, 403);
    });

    it('treats ALLOWED_USERS entries as administrators without a database row', async () => {
      const res = await call(members.list, req('GET', '/members', { caller: ADMIN }));
      assert.equal(res.status, 200);
    });

    it('lets an admin invite someone, who can then use the app', async () => {
      const invited = await call(
        members.create,
        req('POST', '/members', {
          caller: ADMIN,
          body: { provider: 'aad', identifier: 'Coach@Club.io', role: 'organizer' },
        }),
      );
      assert.equal(invited.status, 201);
      assert.equal(invited.body.id, 'aad:coach@club.io');

      const res = await call(players.listPlayers, req('GET', '/players', { caller: ORGANIZER }));
      assert.equal(res.status, 200);
    });

    it('scopes an invite to one provider', async () => {
      // coach@club.io is invited on Microsoft; the same string on GitHub is
      // a different account and must not inherit the invitation.
      const res = await call(
        players.listPlayers,
        req('GET', '/players', { caller: { provider: 'github', userDetails: 'coach@club.io' } }),
      );
      assert.equal(res.status, 403);
    });

    it('admits a GitHub account invited by username', async () => {
      const before = await call(players.listPlayers, req('GET', '/players', { caller: GITHUB_ORGANIZER }));
      assert.equal(before.status, 403);

      await call(
        members.create,
        req('POST', '/members', {
          caller: ADMIN,
          body: { provider: 'github', identifier: 'OctoCat', role: 'organizer' },
        }),
      );

      const after = await call(players.listPlayers, req('GET', '/players', { caller: GITHUB_ORGANIZER }));
      assert.equal(after.status, 200);
    });

    it('revokes access immediately when the invite is removed', async () => {
      const temp: Caller = { provider: 'github', userDetails: 'tempuser' };
      await call(
        members.create,
        req('POST', '/members', {
          caller: ADMIN,
          body: { provider: 'github', identifier: 'tempuser', role: 'organizer' },
        }),
      );
      assert.equal(
        (await call(players.listPlayers, req('GET', '/players', { caller: temp }))).status,
        200,
      );

      await call(
        members.remove,
        req('DELETE', '/members/github:tempuser', {
          caller: ADMIN,
          params: { id: 'github:tempuser' },
        }),
      );

      // No sign-out needed: the check runs per request, not from a session cookie.
      assert.equal(
        (await call(players.listPlayers, req('GET', '/players', { caller: temp }))).status,
        403,
      );
    });

    it('rejects an invite whose identifier does not fit the provider', async () => {
      const res = await call(
        members.create,
        req('POST', '/members', {
          caller: ADMIN,
          body: { provider: 'aad', identifier: 'not-an-email', role: 'organizer' },
        }),
      );
      assert.equal(res.status, 400);
      assert.match(res.body.error, /email address/i);
    });

    it('rejects an unknown provider', async () => {
      const res = await call(
        members.create,
        req('POST', '/members', {
          caller: ADMIN,
          body: { provider: 'twitter', identifier: 'someone', role: 'organizer' },
        }),
      );
      assert.equal(res.status, 400);
    });
  });

  describe('authorization', () => {
    it('rejects anonymous writes with 401', async () => {
      const res = await call(
        players.createPlayer,
        req('POST', '/players', { caller: ANON, body: { name: 'X', gender: 'M', grade: 'C' } }),
      );
      assert.equal(res.status, 401);
    });

    it('rejects a signed-in outsider with 403, not 401', async () => {
      const res = await call(
        players.createPlayer,
        req('POST', '/players', { caller: OUTSIDER, body: { name: 'X', gender: 'M', grade: 'C' } }),
      );
      assert.equal(res.status, 403);
      assert.match(res.body.error, /not on the allowlist/i);
    });

    it('keeps reads private by default', async () => {
      assert.equal(
        (await call(players.listPlayers, req('GET', '/players', { caller: ANON }))).status,
        401,
      );
      assert.equal(
        (await call(players.listPlayers, req('GET', '/players', { caller: OUTSIDER }))).status,
        403,
      );
    });

    it('opens reads to anyone when PUBLIC_READ is on', async () => {
      process.env.PUBLIC_READ = 'true';
      try {
        const res = await call(players.listPlayers, req('GET', '/players', { caller: ANON }));
        assert.equal(res.status, 200);
      } finally {
        delete process.env.PUBLIC_READ;
      }
    });

    it('still gates writes when PUBLIC_READ is on', async () => {
      process.env.PUBLIC_READ = 'true';
      try {
        const res = await call(
          players.createPlayer,
          req('POST', '/players', { caller: OUTSIDER, body: { name: 'X', gender: 'M', grade: 'C' } }),
        );
        assert.equal(res.status, 403);
      } finally {
        delete process.env.PUBLIC_READ;
      }
    });

    it('does not let an organizer manage the allowlist', async () => {
      const res = await call(members.list, req('GET', '/members', { caller: ORGANIZER }));
      assert.equal(res.status, 403);
      assert.match(res.body.error, /administrator/i);
    });

    it('lets an admin see the allowlist, including bootstrap entries', async () => {
      const res = await call(members.list, req('GET', '/members', { caller: ADMIN }));
      assert.equal(res.status, 200);
      const boss = res.body.members.find((m: any) => m.identifier === 'boss@club.io');
      assert.ok(boss, 'bootstrap admin is listed');
      assert.equal(boss.readOnly, true, 'bootstrap entries cannot be edited through the app');
    });

    it('promotes an invited organizer to admin', async () => {
      await call(
        members.create,
        req('POST', '/members', {
          caller: ADMIN,
          body: { provider: 'github', identifier: 'promoteme', role: 'organizer' },
        }),
      );
      const promoted = await call(
        members.update,
        req('PATCH', '/members/github:promoteme', {
          caller: ADMIN,
          params: { id: 'github:promoteme' },
          body: { role: 'admin' },
        }),
      );
      assert.equal(promoted.status, 200);
      assert.equal(promoted.body.role, 'admin');

      const asAdmin = await call(
        members.list,
        req('GET', '/members', { caller: { provider: 'github', userDetails: 'promoteme' } }),
      );
      assert.equal(asAdmin.status, 200);
    });

    it('refuses to let an admin remove their own access', async () => {
      const selfCaller: Caller = { provider: 'github', userDetails: 'promoteme' };
      const res = await call(
        members.remove,
        req('DELETE', '/members/github:promoteme', {
          caller: selfCaller,
          params: { id: 'github:promoteme' },
        }),
      );
      assert.equal(res.status, 400);
      assert.match(res.body.error, /your own access/i);
    });

    it('rejects a duplicate invite', async () => {
      const res = await call(
        members.create,
        req('POST', '/members', {
          caller: ADMIN,
          body: { provider: 'aad', identifier: 'coach@club.io', role: 'organizer' },
        }),
      );
      assert.equal(res.status, 409);
    });

    it('reports the gate state through /api/me', async () => {
      const anon = await call(me.me, req('GET', '/me', { caller: ANON }));
      assert.deepEqual(
        { a: anon.body.authenticated, l: anon.body.allowlisted },
        { a: false, l: false },
      );
      assert.deepEqual(anon.body.providers, ['aad', 'github'], 'Google is off by default');

      const outsider = await call(me.me, req('GET', '/me', { caller: OUTSIDER }));
      assert.equal(outsider.body.authenticated, true);
      assert.equal(outsider.body.allowlisted, false, 'signed in is not the same as allowed in');

      const admin = await call(me.me, req('GET', '/me', { caller: ADMIN }));
      assert.equal(admin.body.allowlisted, true);
      assert.equal(admin.body.isAdmin, true);

      const organizer = await call(me.me, req('GET', '/me', { caller: ORGANIZER }));
      assert.equal(organizer.body.allowlisted, true);
      assert.equal(organizer.body.isAdmin, false);
    });

    it('advertises Google once it is switched on', async () => {
      process.env.AUTH_PROVIDERS = 'aad,github,google';
      try {
        const res = await call(me.me, req('GET', '/me', { caller: ANON }));
        assert.deepEqual(res.body.providers, ['aad', 'github', 'google']);
      } finally {
        delete process.env.AUTH_PROVIDERS;
      }
    });
  });

  describe('a full conference, end to end', () => {
    const ids: Record<string, string> = {};
    let conferenceId = '';

    it('creates the roster', async () => {
      const roster: Array<[string, 'M' | 'F', string]> = [
        ['Red Man One', 'M', 'A'], ['Red Man Two', 'M', 'B'],
        ['Red Woman One', 'F', 'A'], ['Red Woman Two', 'F', 'B'],
        ['Blue Man One', 'M', 'A'], ['Blue Man Two', 'M', 'B'],
        ['Blue Woman One', 'F', 'A'], ['Blue Woman Two', 'F', 'B'],
      ];
      for (const [name, gender, grade] of roster) {
        const res = await call(
          players.createPlayer,
          req('POST', '/players', { caller: ORGANIZER, body: { name, gender, grade } }),
        );
        assert.equal(res.status, 201);
        ids[name] = res.body.id;
      }
      const list = await call(players.listPlayers, req('GET', '/players', { caller: ORGANIZER }));
      assert.equal(list.body.length, 8);
    });

    it('creates a conference and assigns the two teams', async () => {
      const created = await call(
        conferences.createConference,
        req('POST', '/conferences', {
          caller: ORGANIZER,
          body: {
            name: 'Integration club day',
            date: '2026-12-20',
            courts: 2,
            scheduleConfig: { MD: 2, WD: 2, XD: 2 },
          },
        }),
      );
      assert.equal(created.status, 201);
      conferenceId = created.body.id;

      const assigned = await call(
        conferences.updateConference,
        req('PATCH', `/conferences/${conferenceId}`, {
          caller: ORGANIZER,
          params: { id: conferenceId },
          body: {
            teams: {
              red: { playerIds: [ids['Red Man One'], ids['Red Man Two'], ids['Red Woman One'], ids['Red Woman Two']] },
              blue: { playerIds: [ids['Blue Man One'], ids['Blue Man Two'], ids['Blue Woman One'], ids['Blue Woman Two']] },
            },
          },
        }),
      );
      assert.equal(assigned.status, 200);
      assert.equal(assigned.body.teams.red.playerIds.length, 4);
    });

    it('refuses to put the same player on both teams', async () => {
      const res = await call(
        conferences.updateConference,
        req('PATCH', `/conferences/${conferenceId}`, {
          caller: ORGANIZER,
          params: { id: conferenceId },
          body: {
            teams: {
              red: { playerIds: [ids['Red Man One']] },
              blue: { playerIds: [ids['Red Man One']] },
            },
          },
        }),
      );
      assert.equal(res.status, 400);
      assert.match(res.body.error, /both the red and blue team/i);
    });

    it('generates the running order', async () => {
      const res = await call(
        schedule.generate,
        req('POST', `/conferences/${conferenceId}/schedule`, {
          caller: ORGANIZER,
          params: { conferenceId },
          body: { seed: 7 },
        }),
      );
      assert.equal(res.status, 200);
      assert.equal(res.body.matches.length, 6);
      assert.deepEqual(res.body.skipped, []);
      assert.deepEqual(
        res.body.matches.map((m: any) => m.type).sort(),
        ['MD', 'MD', 'WD', 'WD', 'XD', 'XD'],
      );
    });

    it('records scores and ranks the teams by match wins', async () => {
      const list = await call(
        matchesApi.listMatches,
        req('GET', `/conferences/${conferenceId}/matches`, {
          caller: ORGANIZER,
          params: { conferenceId },
        }),
      );
      const matches = list.body;
      assert.equal(matches.length, 6);

      // Red takes four, blue takes two.
      const results = [
        [21, 15], [21, 18], [21, 12], [21, 19], [15, 21], [17, 21],
      ];
      for (let i = 0; i < matches.length; i++) {
        const [red, blue] = results[i];
        const res = await call(
          matchesApi.updateMatch,
          req('PATCH', `/conferences/${conferenceId}/matches/${matches[i].id}`, {
            caller: ORGANIZER,
            params: { conferenceId, matchId: matches[i].id },
            body: { score: { red, blue } },
          }),
        );
        assert.equal(res.status, 200);
        assert.equal(res.body.status, 'completed');
        assert.equal(res.body.winner, red > blue ? 'red' : 'blue');
      }

      const table = await call(
        stats.conferenceStandings,
        req('GET', `/conferences/${conferenceId}/standings`, {
          caller: ORGANIZER,
          params: { conferenceId },
        }),
      );
      assert.equal(table.body.standings.red.matchesWon, 4);
      assert.equal(table.body.standings.blue.matchesWon, 2);
      assert.equal(table.body.standings.leader, 'red');
      assert.equal(table.body.standings.completed, 6);
      assert.equal(table.body.players.length, 8, 'every player has a record');
    });

    it('rejects a tied score', async () => {
      const list = await call(
        matchesApi.listMatches,
        req('GET', `/conferences/${conferenceId}/matches`, {
          caller: ORGANIZER,
          params: { conferenceId },
        }),
      );
      const match = list.body[0];
      const res = await call(
        matchesApi.updateMatch,
        req('PATCH', `/conferences/${conferenceId}/matches/${match.id}`, {
          caller: ORGANIZER,
          params: { conferenceId, matchId: match.id },
          body: { score: { red: 21, blue: 21 } },
        }),
      );
      assert.equal(res.status, 400);
      assert.match(res.body.error, /tie/i);
    });

    it('refuses to rebuild a schedule that has results without replace', async () => {
      const res = await call(
        schedule.generate,
        req('POST', `/conferences/${conferenceId}/schedule`, {
          caller: ORGANIZER,
          params: { conferenceId },
          body: {},
        }),
      );
      assert.equal(res.status, 409);
      assert.match(res.body.error, /replace=true/);
    });

    it('rejects a line-up that breaks the discipline rules', async () => {
      const list = await call(
        matchesApi.listMatches,
        req('GET', `/conferences/${conferenceId}/matches`, {
          caller: ORGANIZER,
          params: { conferenceId },
        }),
      );
      const md = list.body.find((m: any) => m.type === 'MD');
      const res = await call(
        matchesApi.updateMatch,
        req('PATCH', `/conferences/${conferenceId}/matches/${md.id}`, {
          caller: ORGANIZER,
          params: { conferenceId, matchId: md.id },
          body: { red: [ids['Red Man One'], ids['Red Woman One']] },
        }),
      );
      assert.equal(res.status, 400);
      assert.match(res.body.error, /two men/i);
    });

    it('rejects borrowing a player from the other team', async () => {
      const list = await call(
        matchesApi.listMatches,
        req('GET', `/conferences/${conferenceId}/matches`, {
          caller: ORGANIZER,
          params: { conferenceId },
        }),
      );
      const md = list.body.find((m: any) => m.type === 'MD');
      const res = await call(
        matchesApi.updateMatch,
        req('PATCH', `/conferences/${conferenceId}/matches/${md.id}`, {
          caller: ORGANIZER,
          params: { conferenceId, matchId: md.id },
          body: { red: [ids['Red Man One'], ids['Blue Man One']] },
        }),
      );
      assert.equal(res.status, 400);
      assert.match(res.body.error, /not on the red team/i);
    });

    it('balances a roster into two comparable teams', async () => {
      const res = await call(
        schedule.balance,
        req('POST', `/conferences/${conferenceId}/balance`, {
          caller: ORGANIZER,
          params: { conferenceId },
          body: { seed: 3 },
        }),
      );
      assert.equal(res.status, 200);
      assert.equal(res.body.teams.red.length, 4);
      assert.equal(res.body.teams.blue.length, 4);
    });

    it('deletes the conference and its match records together', async () => {
      const res = await call(
        conferences.deleteConference,
        req('DELETE', `/conferences/${conferenceId}`, {
          caller: ORGANIZER,
          params: { id: conferenceId },
        }),
      );
      assert.equal(res.status, 204);

      const left = await call(
        matchesApi.listMatches,
        req('GET', `/conferences/${conferenceId}/matches`, {
          caller: ORGANIZER,
          params: { conferenceId },
        }),
      );
      assert.equal(left.body.length, 0);
    });
  });
});
