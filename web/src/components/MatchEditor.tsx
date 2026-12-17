import { useMemo, useState } from 'react';
import Modal from './Modal';
import { ErrorNote } from './Feedback';
import { Conference, MATCH_TYPES, MATCH_TYPE_LABEL, Match, MatchType, Player, TeamColor } from '../lib/types';

interface Props {
  conference: Conference;
  players: Player[];
  match: Match | null;
  busy: boolean;
  error: unknown;
  onClose: () => void;
  onSave: (data: { type: MatchType; red: string[]; blue: string[]; court?: number }) => void;
}

/** The genders each slot of a side may take, per discipline. */
function slotGenders(type: MatchType): ['M' | 'F', 'M' | 'F'] {
  if (type === 'MD') return ['M', 'M'];
  if (type === 'WD') return ['F', 'F'];
  return ['M', 'F'];
}

export default function MatchEditor({
  conference,
  players,
  match,
  busy,
  error,
  onClose,
  onSave,
}: Props) {
  const [type, setType] = useState<MatchType>(match?.type ?? 'MD');
  const [sides, setSides] = useState<Record<TeamColor, [string, string]>>({
    red: [match?.red[0] ?? '', match?.red[1] ?? ''],
    blue: [match?.blue[0] ?? '', match?.blue[1] ?? ''],
  });
  const [court, setCourt] = useState(String(match?.court ?? ''));

  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);

  const teamPlayers = (color: TeamColor): Player[] =>
    conference.teams[color].playerIds
      .map((id) => byId.get(id))
      .filter((p): p is Player => !!p);

  function options(color: TeamColor, slot: 0 | 1): Player[] {
    const wanted = slotGenders(type)[slot];
    const taken = sides[color][slot === 0 ? 1 : 0];
    return teamPlayers(color).filter((p) => p.gender === wanted && p.id !== taken);
  }

  function changeType(next: MatchType) {
    setType(next);
    // A line-up valid for one discipline usually isn't valid for another, so
    // clear the picks rather than silently submitting an illegal pair.
    setSides({ red: ['', ''], blue: ['', ''] });
  }

  function pick(color: TeamColor, slot: 0 | 1, id: string) {
    const next: [string, string] = [...sides[color]] as [string, string];
    next[slot] = id;
    setSides({ ...sides, [color]: next });
  }

  const complete = (['red', 'blue'] as const).every(
    (color) => sides[color][0] && sides[color][1] && sides[color][0] !== sides[color][1],
  );

  function submit() {
    if (!complete) return;
    onSave({
      type,
      red: [...sides.red],
      blue: [...sides.blue],
      court: court === '' ? undefined : Number(court),
    });
  }

  const sidePicker = (color: TeamColor) => (
    <div key={color}>
      <span
        className={`badge ${color}`}
        style={{ marginBottom: '0.45rem', display: 'inline-flex' }}
      >
        {conference.teams[color].name}
      </span>
      {([0, 1] as const).map((slot) => {
        const list = options(color, slot);
        return (
          <label className="field" key={slot} style={{ marginTop: '0.4rem' }}>
            <span>
              {slotGenders(type)[slot] === 'M' ? 'Man' : 'Woman'} {type === 'XD' ? '' : slot + 1}
            </span>
            <select value={sides[color][slot]} onChange={(event) => pick(color, slot, event.target.value)}>
              <option value="">Select a player…</option>
              {list.map((player) => (
                <option key={player.id} value={player.id}>
                  {player.name} ({player.grade})
                </option>
              ))}
            </select>
            {list.length === 0 ? (
              <span className="small muted">
                No eligible {slotGenders(type)[slot] === 'M' ? 'men' : 'women'} on this team.
              </span>
            ) : null}
          </label>
        );
      })}
    </div>
  );

  return (
    <Modal
      title={match ? `Edit match ${match.order}` : 'Add match'}
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={submit} disabled={!complete || busy}>
            {busy ? 'Saving…' : 'Save match'}
          </button>
        </>
      }
    >
      <ErrorNote error={error} />
      <div className="grid cols-2">
        <label className="field">
          <span>Discipline</span>
          <select value={type} onChange={(event) => changeType(event.target.value as MatchType)}>
            {MATCH_TYPES.map((value) => (
              <option key={value} value={value}>
                {MATCH_TYPE_LABEL[value]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Court</span>
          <input
            type="number"
            min={1}
            max={conference.courts}
            placeholder="Optional"
            value={court}
            onChange={(event) => setCourt(event.target.value)}
          />
        </label>
      </div>
      <div className="grid cols-2">{(['red', 'blue'] as const).map(sidePicker)}</div>
    </Modal>
  );
}
