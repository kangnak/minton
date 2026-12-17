import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Empty, ErrorNote, Loading } from '../components/Feedback';
import Modal from '../components/Modal';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDate, todayIso } from '../lib/format';
import { Conference, ConferenceStatus } from '../lib/types';

const STATUS_BADGE: Record<ConferenceStatus, string> = {
  draft: 'badge',
  active: 'badge accent',
  completed: 'badge green',
};

interface Draft {
  name: string;
  date: string;
  venue: string;
  courts: number;
  MD: number;
  WD: number;
  XD: number;
}

function blankDraft(): Draft {
  const date = todayIso();
  return { name: `Club day ${date}`, date, venue: '', courts: 2, MD: 4, WD: 4, XD: 4 };
}

export default function Conferences() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { canEdit } = useAuth();
  const [draft, setDraft] = useState<Draft | null>(null);

  const conferences = useQuery({ queryKey: ['conferences'], queryFn: api.listConferences });

  const create = useMutation({
    mutationFn: (value: Draft) =>
      api.createConference({
        name: value.name,
        date: value.date,
        venue: value.venue || undefined,
        courts: value.courts,
        scheduleConfig: { MD: value.MD, WD: value.WD, XD: value.XD },
      }),
    onSuccess: (conference: Conference) => {
      queryClient.invalidateQueries({ queryKey: ['conferences'] });
      setDraft(null);
      navigate(`/conferences/${conference.id}`);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft) create.mutate(draft);
  }

  const list = conferences.data ?? [];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Conferences</h1>
          <p className="sub">One conference is one day of red-versus-blue doubles.</p>
        </div>
        <button className="primary" onClick={() => setDraft(blankDraft())} disabled={!canEdit}>
          New conference
        </button>
      </div>

      {!canEdit ? (
        <div className="alert info">
          Viewing in read-only mode — sign in with an invited account to create conferences and
          record results.
        </div>
      ) : null}
      <ErrorNote error={conferences.error} />

      {conferences.isLoading ? (
        <div className="card">
          <Loading rows={4} />
        </div>
      ) : !list.length ? (
        <div className="card">
          <Empty
            title="No conferences yet"
            hint="Create one to pick teams, generate a schedule, and record scores."
          />
        </div>
      ) : (
        <div className="grid cols-2">
          {list.map((conference) => {
            const total =
              conference.scheduleConfig.MD +
              conference.scheduleConfig.WD +
              conference.scheduleConfig.XD;
            const players =
              conference.teams.red.playerIds.length + conference.teams.blue.playerIds.length;
            return (
              <Link
                key={conference.id}
                to={`/conferences/${conference.id}`}
                className="card"
                style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}
              >
                <div className="card-head">
                  <h2>{conference.name}</h2>
                  <span className={STATUS_BADGE[conference.status]}>{conference.status}</span>
                </div>
                <div className="card-body">
                  <p className="small muted">
                    {formatDate(conference.date)}
                    {conference.venue ? ` · ${conference.venue}` : ''}
                  </p>
                  <div className="row" style={{ marginTop: '0.7rem' }}>
                    <span className="badge red">
                      {conference.teams.red.name} · {conference.teams.red.playerIds.length}
                    </span>
                    <span className="badge blue">
                      {conference.teams.blue.name} · {conference.teams.blue.playerIds.length}
                    </span>
                    <span className="spacer" />
                    <span className="small muted">
                      {players} players · {total} matches
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {draft ? (
        <Modal
          title="New conference"
          onClose={() => setDraft(null)}
          footer={
            <>
              <button onClick={() => setDraft(null)}>Cancel</button>
              <button
                className="primary"
                onClick={submit}
                disabled={create.isPending || !draft.name.trim()}
              >
                {create.isPending ? 'Creating…' : 'Create'}
              </button>
            </>
          }
        >
          <form onSubmit={submit} style={{ display: 'grid', gap: '0.9rem' }}>
            <ErrorNote error={create.error} />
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
                <span>Date</span>
                <input
                  type="date"
                  value={draft.date}
                  onChange={(event) => setDraft({ ...draft, date: event.target.value })}
                />
              </label>
              <label className="field">
                <span>Courts</span>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={draft.courts}
                  onChange={(event) => setDraft({ ...draft, courts: Number(event.target.value) })}
                />
              </label>
            </div>
            <label className="field">
              <span>Venue</span>
              <input
                value={draft.venue}
                placeholder="Optional"
                onChange={(event) => setDraft({ ...draft, venue: event.target.value })}
              />
            </label>
            <div>
              <span
                className="small muted"
                style={{ display: 'block', marginBottom: '0.4rem', fontWeight: 600 }}
              >
                Matches to schedule
              </span>
              <div className="grid cols-3">
                {(['MD', 'WD', 'XD'] as const).map((key) => (
                  <label className="field" key={key}>
                    <span>
                      {key === 'MD' ? "Men's" : key === 'WD' ? "Women's" : 'Mixed'}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={draft[key]}
                      onChange={(event) => setDraft({ ...draft, [key]: Number(event.target.value) })}
                    />
                  </label>
                ))}
              </div>
            </div>
            <button type="submit" hidden />
          </form>
        </Modal>
      ) : null}
    </>
  );
}
