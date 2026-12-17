import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Empty, ErrorNote, Loading } from '../components/Feedback';
import { api } from '../lib/api';
import { nameLookup, winRate } from '../lib/format';

export default function Leaderboard() {
  const stats = useQuery({ queryKey: ['leaderboard'], queryFn: api.leaderboard });
  const players = useQuery({ queryKey: ['players', true], queryFn: () => api.listPlayers(true) });

  const nameOf = useMemo(() => nameLookup(players.data ?? []), [players.data]);
  const rows = stats.data ?? [];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Leaderboard</h1>
          <p className="sub">Every completed match across every conference.</p>
        </div>
      </div>

      <ErrorNote error={stats.error} />

      <div className="card">
        <div className="card-head">
          <h2>All-time records</h2>
          <span className="small muted">{rows.length} players with results</span>
        </div>
        {stats.isLoading || players.isLoading ? (
          <Loading rows={5} />
        ) : !rows.length ? (
          <Empty title="No results yet" hint="Record some match scores and they will show up here." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th className="num">#</th>
                  <th>Player</th>
                  <th className="num">Played</th>
                  <th className="num">Won</th>
                  <th className="num">Lost</th>
                  <th className="num">Win rate</th>
                  <th className="num">Points for</th>
                  <th className="num">Points +/−</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((stat, index) => {
                  const diff = stat.pointsFor - stat.pointsAgainst;
                  return (
                    <tr key={stat.playerId}>
                      <td className="num muted">{index + 1}</td>
                      <td>
                        <strong>{nameOf(stat.playerId)}</strong>
                      </td>
                      <td className="num">{stat.played}</td>
                      <td className="num">{stat.won}</td>
                      <td className="num">{stat.lost}</td>
                      <td className="num">{winRate(stat.won, stat.played)}</td>
                      <td className="num">{stat.pointsFor}</td>
                      <td className="num">{diff > 0 ? `+${diff}` : diff}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
