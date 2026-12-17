import { useEffect, useState } from 'react';
import { Match, MATCH_TYPE_LABEL, MatchScore } from '../lib/types';

interface Props {
  match: Match;
  nameOf: (id: string) => string;
  canEdit: boolean;
  busy: boolean;
  onScore: (score: MatchScore | null) => void;
  onEdit: () => void;
  onDelete: () => void;
}

const TYPE_CLASS = { MD: 'blue', WD: 'red', XD: 'accent' } as const;

export default function MatchRow({ match, nameOf, canEdit, busy, onScore, onEdit, onDelete }: Props) {
  const [entering, setEntering] = useState(false);
  const [red, setRed] = useState(String(match.score?.red ?? ''));
  const [blue, setBlue] = useState(String(match.score?.blue ?? ''));

  useEffect(() => {
    setRed(String(match.score?.red ?? ''));
    setBlue(String(match.score?.blue ?? ''));
  }, [match.score?.red, match.score?.blue]);

  const redNum = Number(red);
  const blueNum = Number(blue);
  const valid =
    red !== '' && blue !== '' && Number.isFinite(redNum) && Number.isFinite(blueNum) && redNum !== blueNum;

  function submit() {
    if (!valid) return;
    onScore({ red: redNum, blue: blueNum });
    setEntering(false);
  }

  const side = (color: 'red' | 'blue') => (
    <div className={`side ${color} ${color === 'blue' ? 'right' : ''}`}>
      {match[color].map((id) => (
        <span key={id} className={`player ${match.winner === color ? 'win' : ''}`}>
          {nameOf(id)}
        </span>
      ))}
    </div>
  );

  return (
    <div className="match">
      <span className="idx">{match.order}</span>
      <span className="type-cell">
        <span className={`badge ${TYPE_CLASS[match.type]}`} title={MATCH_TYPE_LABEL[match.type]}>
          {match.type}
        </span>
        {match.court ? <span className="small muted"> C{match.court}</span> : null}
      </span>

      {side('red')}

      <div className="result">
        {entering ? (
          <div className="score-input">
            <input
              autoFocus
              type="number"
              min={0}
              max={99}
              value={red}
              aria-label="Red score"
              onChange={(event) => setRed(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && submit()}
            />
            <span className="muted">–</span>
            <input
              type="number"
              min={0}
              max={99}
              value={blue}
              aria-label="Blue score"
              onChange={(event) => setBlue(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && submit()}
            />
          </div>
        ) : match.score ? (
          <button
            className="ghost sm mono"
            onClick={() => canEdit && setEntering(true)}
            disabled={!canEdit || busy}
            title={canEdit ? 'Edit score' : undefined}
          >
            {match.score.red} – {match.score.blue}
          </button>
        ) : (
          <button
            className="ghost sm"
            onClick={() => setEntering(true)}
            disabled={!canEdit || busy}
          >
            <span className="pending">Record</span>
          </button>
        )}
      </div>

      {side('blue')}

      <div className="actions-cell row end">
        {entering ? (
          <>
            <button className="sm primary" onClick={submit} disabled={!valid || busy}>
              Save
            </button>
            <button className="sm ghost" onClick={() => setEntering(false)}>
              Cancel
            </button>
          </>
        ) : (
          <>
            {match.score && canEdit ? (
              <button className="sm ghost" onClick={() => onScore(null)} disabled={busy} title="Clear result">
                Clear
              </button>
            ) : null}
            <button className="sm ghost" onClick={onEdit} disabled={!canEdit || busy}>
              Edit
            </button>
            <button className="sm ghost" onClick={onDelete} disabled={!canEdit || busy}>
              ✕
            </button>
          </>
        )}
      </div>
    </div>
  );
}
