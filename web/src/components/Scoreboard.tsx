import { ConferenceTeam, Standings, TeamColor } from '../lib/types';

interface Props {
  teams: Record<TeamColor, ConferenceTeam>;
  standings: Standings;
}

export default function Scoreboard({ teams, standings }: Props) {
  const redWins = standings.red.matchesWon;
  const blueWins = standings.blue.matchesWon;
  const decided = redWins + blueWins;
  const redShare = decided ? (redWins / decided) * 100 : 50;

  const verdict =
    standings.completed === 0
      ? 'No results recorded yet'
      : standings.leader === 'tie'
        ? 'Level on match wins'
        : `${teams[standings.leader as TeamColor].name} leads by ${Math.abs(redWins - blueWins)}`;

  return (
    <div className="card-body">
      <div className="scoreboard">
        <div className="side red">
          <div className="name">{teams.red.name}</div>
          <div className="wins">{redWins}</div>
          <div className="small muted mono">
            {standings.red.pointsFor} pts for · {standings.red.pointsAgainst} against
          </div>
        </div>
        <div className="vs">WINS</div>
        <div className="side blue">
          <div className="name">{teams.blue.name}</div>
          <div className="wins">{blueWins}</div>
          <div className="small muted mono">
            {standings.blue.pointsFor} pts for · {standings.blue.pointsAgainst} against
          </div>
        </div>
      </div>

      <div className="progress" style={{ marginTop: '1rem' }}>
        <div className="fill-red" style={{ width: `${redShare}%` }} />
        <div className="fill-blue" style={{ width: `${100 - redShare}%` }} />
      </div>

      <div className="row" style={{ marginTop: '0.6rem' }}>
        <span className="small muted">{verdict}</span>
        <span className="spacer" />
        <span className="small muted mono">
          {standings.completed} of {standings.total} matches played
        </span>
      </div>
    </div>
  );
}
