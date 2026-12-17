import { Match, PlayerStats, Standings, TeamColor } from './types';

export function computeStandings(matches: Match[]): Standings {
  const standings: Standings = {
    red: { matchesWon: 0, matchesLost: 0, pointsFor: 0, pointsAgainst: 0 },
    blue: { matchesWon: 0, matchesLost: 0, pointsFor: 0, pointsAgainst: 0 },
    completed: 0,
    total: matches.length,
    leader: null,
  };

  for (const match of matches) {
    if (match.status !== 'completed' || !match.score || !match.winner) continue;
    standings.completed++;
    standings.red.pointsFor += match.score.red;
    standings.red.pointsAgainst += match.score.blue;
    standings.blue.pointsFor += match.score.blue;
    standings.blue.pointsAgainst += match.score.red;
    const loser: TeamColor = match.winner === 'red' ? 'blue' : 'red';
    standings[match.winner].matchesWon++;
    standings[loser].matchesLost++;
  }

  if (standings.completed > 0) {
    // Match wins decide the conference; points are shown but don't rank.
    if (standings.red.matchesWon > standings.blue.matchesWon) standings.leader = 'red';
    else if (standings.blue.matchesWon > standings.red.matchesWon) standings.leader = 'blue';
    else standings.leader = 'tie';
  }

  return standings;
}

export function computePlayerStats(matches: Match[]): PlayerStats[] {
  const stats = new Map<string, PlayerStats>();
  const entry = (id: string): PlayerStats => {
    let found = stats.get(id);
    if (!found) {
      found = { playerId: id, played: 0, won: 0, lost: 0, pointsFor: 0, pointsAgainst: 0 };
      stats.set(id, found);
    }
    return found;
  };

  for (const match of matches) {
    if (match.status !== 'completed' || !match.score || !match.winner) continue;
    for (const color of ['red', 'blue'] as const) {
      const scored = color === 'red' ? match.score.red : match.score.blue;
      const conceded = color === 'red' ? match.score.blue : match.score.red;
      for (const id of match[color]) {
        const s = entry(id);
        s.played++;
        s.pointsFor += scored;
        s.pointsAgainst += conceded;
        if (match.winner === color) s.won++;
        else s.lost++;
      }
    }
  }

  return [...stats.values()].sort(
    (a, b) => b.won - a.won || b.played - a.played || a.playerId.localeCompare(b.playerId),
  );
}
