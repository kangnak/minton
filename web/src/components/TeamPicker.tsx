import { Player, TeamColor } from '../lib/types';

interface Props {
  players: Player[];
  teams: Record<TeamColor, string[]>;
  disabled?: boolean;
  onChange: (teams: Record<TeamColor, string[]>) => void;
  names: Record<TeamColor, string>;
}

/**
 * Three-state roster picker: every active player is either unassigned, red, or
 * blue. Clicking a chip cycles it through red → blue → unassigned.
 */
export default function TeamPicker({ players, teams, disabled, onChange, names }: Props) {
  const assignment = new Map<string, TeamColor>();
  for (const color of ['red', 'blue'] as const) {
    for (const id of teams[color]) assignment.set(id, color);
  }

  function cycle(id: string) {
    if (disabled) return;
    const current = assignment.get(id);
    const next: Record<TeamColor, string[]> = {
      red: teams.red.filter((p) => p !== id),
      blue: teams.blue.filter((p) => p !== id),
    };
    if (current === undefined) next.red = [...next.red, id];
    else if (current === 'red') next.blue = [...next.blue, id];
    onChange(next);
  }

  function setAll(color: TeamColor | null) {
    if (disabled) return;
    if (color === null) onChange({ red: [], blue: [] });
    else onChange({ red: color === 'red' ? players.map((p) => p.id) : [], blue: color === 'blue' ? players.map((p) => p.id) : [] });
  }

  const unassigned = players.filter((p) => !assignment.has(p.id));

  const panel = (color: TeamColor) => {
    const members = teams[color]
      .map((id) => players.find((p) => p.id === id))
      .filter((p): p is Player => !!p);
    const men = members.filter((p) => p.gender === 'M').length;
    return (
      <div className={`team-panel ${color}`} key={color}>
        <header>
          <span>{names[color]}</span>
          <span className="small">
            {members.length} · {men}M / {members.length - men}W
          </span>
        </header>
        <ul>
          {members.length === 0 ? (
            <li className="muted small">Nobody assigned yet</li>
          ) : (
            members.map((player) => (
              <li key={player.id}>
                <span className={`badge ${player.gender === 'M' ? 'blue' : 'red'}`}>
                  {player.gender}
                </span>
                <span>{player.name}</span>
                <span className="small muted">{player.grade}</span>
                <span className="spacer" />
                <button className="ghost sm" onClick={() => cycle(player.id)} disabled={disabled}>
                  {color === 'red' ? '→ blue' : '✕'}
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    );
  };

  return (
    <div>
      <div className="roster">{(['red', 'blue'] as const).map(panel)}</div>

      <div className="row" style={{ marginTop: '1rem', marginBottom: '0.5rem' }}>
        <h3>Available players</h3>
        <span className="small muted">Click to assign — red, then blue, then back out.</span>
        <span className="spacer" />
        <button className="ghost sm" onClick={() => setAll(null)} disabled={disabled}>
          Clear all
        </button>
      </div>

      {unassigned.length === 0 ? (
        <p className="small muted">Everyone on the active roster is assigned.</p>
      ) : (
        <div className="chip-list">
          {unassigned.map((player) => (
            <button key={player.id} className="chip" onClick={() => cycle(player.id)} disabled={disabled}>
              {player.name}
              <span className="g">
                {player.gender}
                {player.grade}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
