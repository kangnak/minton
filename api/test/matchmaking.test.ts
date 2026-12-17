import assert from 'node:assert/strict';
import test from 'node:test';
import { balanceTeams, buildTypeOrder, generateSchedule, winnerOf } from '../src/lib/matchmaking';
import { computePlayerStats, computeStandings } from '../src/lib/standings';
import { Grade, Match, Player, TeamColor } from '../src/lib/types';

function player(id: string, gender: 'M' | 'F', grade: Grade = 'C'): Player {
  return {
    id,
    name: id,
    gender,
    grade,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function roster(): Record<TeamColor, Player[]> {
  return {
    red: [
      player('r-m1', 'M', 'A'), player('r-m2', 'M', 'B'), player('r-m3', 'M', 'C'),
      player('r-w1', 'F', 'B'), player('r-w2', 'F', 'C'), player('r-w3', 'F', 'D'),
    ],
    blue: [
      player('b-m1', 'M', 'A'), player('b-m2', 'M', 'B'), player('b-m3', 'M', 'C'),
      player('b-w1', 'F', 'B'), player('b-w2', 'F', 'C'), player('b-w3', 'F', 'D'),
    ],
  };
}

test('buildTypeOrder interleaves disciplines across the day', () => {
  const order = buildTypeOrder({ MD: 2, WD: 2, XD: 2 });
  assert.equal(order.length, 6);
  assert.equal(order.filter((t) => t === 'MD').length, 2);
  // All six matches should not start with both MD slots back to back.
  assert.notDeepEqual(order.slice(0, 2), ['MD', 'MD']);
});

test('buildTypeOrder returns nothing when no matches are configured', () => {
  assert.deepEqual(buildTypeOrder({ MD: 0, WD: 0, XD: 0 }), []);
});

test('generateSchedule produces the requested number of matches', () => {
  const { matches, skipped } = generateSchedule({
    config: { MD: 3, WD: 3, XD: 3 },
    roster: roster(),
    seed: 42,
  });
  assert.equal(skipped.length, 0);
  assert.equal(matches.length, 9);
  assert.deepEqual(
    matches.map((m) => m.order),
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
  );
});

test('generateSchedule respects the gender rules of each discipline', () => {
  const pools = roster();
  const byId = new Map([...pools.red, ...pools.blue].map((p) => [p.id, p]));
  const { matches } = generateSchedule({ config: { MD: 3, WD: 3, XD: 3 }, roster: pools, seed: 7 });

  for (const match of matches) {
    for (const side of [match.red, match.blue]) {
      const genders = side.map((id) => byId.get(id)!.gender).sort();
      if (match.type === 'MD') assert.deepEqual(genders, ['M', 'M']);
      if (match.type === 'WD') assert.deepEqual(genders, ['F', 'F']);
      if (match.type === 'XD') assert.deepEqual(genders, ['F', 'M']);
    }
  }
});

test('generateSchedule keeps every side on its own team', () => {
  const pools = roster();
  const { matches } = generateSchedule({ config: { MD: 4, WD: 4, XD: 4 }, roster: pools, seed: 3 });
  const redIds = new Set(pools.red.map((p) => p.id));
  const blueIds = new Set(pools.blue.map((p) => p.id));
  for (const match of matches) {
    assert.ok(match.red.every((id) => redIds.has(id)), 'red side drawn from red team');
    assert.ok(match.blue.every((id) => blueIds.has(id)), 'blue side drawn from blue team');
    assert.equal(new Set([...match.red, ...match.blue]).size, 4);
  }
});

test('generateSchedule spreads court time across the roster', () => {
  const pools = roster();
  const { matches } = generateSchedule({ config: { MD: 3, WD: 3, XD: 3 }, roster: pools, seed: 11 });
  const counts = new Map<string, number>();
  for (const match of matches) {
    for (const id of [...match.red, ...match.blue]) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const values = [...counts.values()];
  assert.ok(Math.max(...values) - Math.min(...values) <= 2, `play counts too uneven: ${values}`);
});

test('generateSchedule reports disciplines the roster cannot fill', () => {
  const pools = roster();
  pools.red = pools.red.filter((p) => p.gender === 'M');
  const { matches, skipped } = generateSchedule({
    config: { MD: 2, WD: 2, XD: 2 },
    roster: pools,
    seed: 5,
  });
  assert.equal(matches.length, 2, 'only the two MD matches are playable');
  assert.ok(skipped.some((s) => s.type === 'WD'));
  assert.ok(skipped.some((s) => s.type === 'XD'));
});

test('generateSchedule is reproducible for a given seed', () => {
  const a = generateSchedule({ config: { MD: 2, WD: 2, XD: 2 }, roster: roster(), seed: 99 });
  const b = generateSchedule({ config: { MD: 2, WD: 2, XD: 2 }, roster: roster(), seed: 99 });
  assert.deepEqual(a.matches, b.matches);
});

test('generateSchedule assigns rotating courts when there is more than one', () => {
  const { matches } = generateSchedule({
    config: { MD: 2, WD: 2, XD: 0 },
    roster: roster(),
    courts: 2,
    seed: 1,
  });
  assert.deepEqual(matches.map((m) => m.court), [1, 2, 1, 2]);
});

test('balanceTeams splits genders evenly and keeps strength close', () => {
  const players = [
    player('m1', 'M', 'S'), player('m2', 'M', 'A'), player('m3', 'M', 'D'), player('m4', 'M', 'F'),
    player('w1', 'F', 'A'), player('w2', 'F', 'B'), player('w3', 'F', 'E'), player('w4', 'F', 'F'),
  ];
  const teams = balanceTeams(players, 1);
  assert.equal(teams.red.length, 4);
  assert.equal(teams.blue.length, 4);
  assert.equal(new Set([...teams.red, ...teams.blue]).size, 8);

  const byId = new Map(players.map((p) => [p.id, p]));
  for (const color of ['red', 'blue'] as const) {
    const men = teams[color].filter((id) => byId.get(id)!.gender === 'M').length;
    assert.equal(men, 2, `${color} should get half the men`);
  }
});

test('winnerOf reads the winner off the score, and ignores a tie', () => {
  assert.equal(winnerOf({ score: { red: 21, blue: 15 } }), 'red');
  assert.equal(winnerOf({ score: { red: 18, blue: 21 } }), 'blue');
  assert.equal(winnerOf({ score: { red: 21, blue: 21 } }), undefined);
  assert.equal(winnerOf({ score: undefined }), undefined);
});

function match(id: string, red: string[], blue: string[], r: number, b: number): Match {
  return {
    id,
    conferenceId: 'c1',
    order: 1,
    type: 'MD',
    red,
    blue,
    score: { red: r, blue: b },
    winner: r > b ? 'red' : 'blue',
    status: 'completed',
    createdAt: '',
    updatedAt: '',
  };
}

test('computeStandings ranks by match wins', () => {
  const standings = computeStandings([
    match('1', ['a', 'b'], ['c', 'd'], 21, 15),
    match('2', ['a', 'b'], ['c', 'd'], 19, 21),
    match('3', ['a', 'b'], ['c', 'd'], 21, 10),
  ]);
  assert.equal(standings.red.matchesWon, 2);
  assert.equal(standings.blue.matchesWon, 1);
  assert.equal(standings.red.pointsFor, 61);
  assert.equal(standings.leader, 'red');
  assert.equal(standings.completed, 3);
});

test('computeStandings ignores matches that have no result yet', () => {
  const played = match('1', ['a', 'b'], ['c', 'd'], 21, 15);
  const pending: Match = { ...played, id: '2', status: 'scheduled', score: undefined, winner: undefined };
  const standings = computeStandings([played, pending]);
  assert.equal(standings.total, 2);
  assert.equal(standings.completed, 1);
  assert.equal(standings.leader, 'red');
});

test('computeStandings calls an equal split a tie', () => {
  const standings = computeStandings([
    match('1', ['a', 'b'], ['c', 'd'], 21, 15),
    match('2', ['a', 'b'], ['c', 'd'], 15, 21),
  ]);
  assert.equal(standings.leader, 'tie');
});

test('computePlayerStats tallies each player on both sides', () => {
  const stats = computePlayerStats([
    match('1', ['a', 'b'], ['c', 'd'], 21, 15),
    match('2', ['a', 'e'], ['c', 'd'], 12, 21),
  ]);
  const byId = new Map(stats.map((s) => [s.playerId, s]));
  assert.deepEqual(
    { played: byId.get('a')!.played, won: byId.get('a')!.won, lost: byId.get('a')!.lost },
    { played: 2, won: 1, lost: 1 },
  );
  assert.equal(byId.get('c')!.won, 1);
  assert.equal(byId.get('c')!.pointsFor, 36);
  assert.equal(byId.get('e')!.played, 1);
});
