import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useMemo, useState } from 'react';
import { Empty, ErrorNote, Loading } from '../components/Feedback';
import Modal from '../components/Modal';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Gender, GRADES, Grade, Player } from '../lib/types';

interface Draft {
  name: string;
  gender: Gender;
  grade: Grade;
  notes: string;
  active: boolean;
}

const BLANK: Draft = { name: '', gender: 'M', grade: 'C', notes: '', active: true };

export default function Players() {
  const queryClient = useQueryClient();
  const { canEdit } = useAuth();
  const [includeInactive, setIncludeInactive] = useState(false);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Player | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);

  const players = useQuery({
    queryKey: ['players', includeInactive],
    queryFn: () => api.listPlayers(includeInactive),
  });

  const save = useMutation({
    mutationFn: (value: Draft) => {
      const payload = {
        name: value.name,
        gender: value.gender,
        grade: value.grade,
        notes: value.notes || undefined,
        active: value.active,
      };
      return editing ? api.updatePlayer(editing.id, payload) : api.createPlayer(payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['players'] });
      closeForm();
    },
  });

  const deactivate = useMutation({
    mutationFn: (player: Player) =>
      player.active
        ? api.deactivatePlayer(player.id)
        : api.updatePlayer(player.id, { active: true }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['players'] }),
  });

  function openNew() {
    setEditing(null);
    setDraft({ ...BLANK });
  }

  function openEdit(player: Player) {
    setEditing(player);
    setDraft({
      name: player.name,
      gender: player.gender,
      grade: player.grade,
      notes: player.notes ?? '',
      active: player.active,
    });
  }

  function closeForm() {
    setEditing(null);
    setDraft(null);
    save.reset();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft) save.mutate(draft);
  }

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = players.data ?? [];
    return term ? list.filter((p) => p.name.toLowerCase().includes(term)) : list;
  }, [players.data, search]);

  const counts = useMemo(() => {
    const list = players.data ?? [];
    return {
      men: list.filter((p) => p.gender === 'M' && p.active).length,
      women: list.filter((p) => p.gender === 'F' && p.active).length,
    };
  }, [players.data]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Players</h1>
          <p className="sub">
            {counts.men} men and {counts.women} women on the active roster.
          </p>
        </div>
        <div className="row">
          <input
            style={{ width: '14rem' }}
            placeholder="Search players…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <button className="primary" onClick={openNew} disabled={!canEdit}>
            Add player
          </button>
        </div>
      </div>

      {!canEdit ? (
        <div className="alert info">Viewing in read-only mode — sign in with an invited account to edit the roster.</div>
      ) : null}
      <ErrorNote error={players.error ?? deactivate.error} />

      <div className="card">
        <div className="card-head">
          <h2>Roster</h2>
          <label className="row small muted" style={{ gap: '0.4rem' }}>
            <input
              type="checkbox"
              style={{ width: 'auto' }}
              checked={includeInactive}
              onChange={(event) => setIncludeInactive(event.target.checked)}
            />
            Show inactive
          </label>
        </div>

        {players.isLoading ? (
          <Loading rows={4} />
        ) : !visible.length ? (
          <Empty
            title={search ? 'No players match that search' : 'No players yet'}
            hint={search ? undefined : 'Add your club members to start building conferences.'}
          />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Gender</th>
                  <th>Grade</th>
                  <th>Notes</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {visible.map((player) => (
                  <tr key={player.id} style={{ opacity: player.active ? 1 : 0.55 }}>
                    <td>
                      <strong>{player.name}</strong>{' '}
                      {!player.active ? <span className="badge">inactive</span> : null}
                    </td>
                    <td>
                      <span className={`badge ${player.gender === 'M' ? 'blue' : 'red'}`}>
                        {player.gender === 'M' ? 'Men' : 'Women'}
                      </span>
                    </td>
                    <td className="mono">{player.grade}</td>
                    <td className="small muted">{player.notes ?? '—'}</td>
                    <td className="num">
                      <div className="row end">
                        <button className="sm ghost" onClick={() => openEdit(player)} disabled={!canEdit}>
                          Edit
                        </button>
                        <button
                          className="sm ghost"
                          onClick={() => deactivate.mutate(player)}
                          disabled={!canEdit || deactivate.isPending}
                        >
                          {player.active ? 'Deactivate' : 'Reactivate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {draft ? (
        <Modal
          title={editing ? `Edit ${editing.name}` : 'Add player'}
          onClose={closeForm}
          footer={
            <>
              <button onClick={closeForm}>Cancel</button>
              <button className="primary" onClick={submit} disabled={save.isPending || !draft.name.trim()}>
                {save.isPending ? 'Saving…' : 'Save'}
              </button>
            </>
          }
        >
          <form onSubmit={submit} style={{ display: 'grid', gap: '0.9rem' }}>
            <ErrorNote error={save.error} />
            <label className="field">
              <span>Name</span>
              <input
                autoFocus
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </label>
            <div className="grid cols-2">
              <label className="field">
                <span>Gender</span>
                <select
                  value={draft.gender}
                  onChange={(event) => setDraft({ ...draft, gender: event.target.value as Gender })}
                >
                  <option value="M">Men</option>
                  <option value="F">Women</option>
                </select>
              </label>
              <label className="field">
                <span>Grade</span>
                <select
                  value={draft.grade}
                  onChange={(event) => setDraft({ ...draft, grade: event.target.value as Grade })}
                >
                  {GRADES.map((grade) => (
                    <option key={grade} value={grade}>
                      {grade}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="small muted" style={{ marginTop: '-0.4rem' }}>
              S is the strongest grade and F the newest beginner. Grades drive team balancing and
              match-ups.
            </p>
            <label className="field">
              <span>Notes</span>
              <input
                value={draft.notes}
                placeholder="Optional — availability, preferred side, …"
                onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
              />
            </label>
            <button type="submit" hidden />
          </form>
        </Modal>
      ) : null}
    </>
  );
}
