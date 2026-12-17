import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Empty, ErrorNote, Loading } from '../components/Feedback';
import MatchEditor from '../components/MatchEditor';
import MatchRow from '../components/MatchRow';
import Scoreboard from '../components/Scoreboard';
import TeamPicker from '../components/TeamPicker';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDate, nameLookup, winRate } from '../lib/format';
import { ConferenceStatus, Match, MatchScore, MatchType, TeamColor } from '../lib/types';

export default function ConferenceDetail() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canEdit } = useAuth();

  const [teamDraft, setTeamDraft] = useState<Record<TeamColor, string[]> | null>(null);
  const [editingMatch, setEditingMatch] = useState<Match | null>(null);
  const [addingMatch, setAddingMatch] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const conference = useQuery({
    queryKey: ['conference', id],
    queryFn: () => api.getConference(id),
    enabled: !!id,
  });
  const players = useQuery({ queryKey: ['players', false], queryFn: () => api.listPlayers() });
  const matches = useQuery({
    queryKey: ['matches', id],
    queryFn: () => api.listMatches(id),
    enabled: !!id,
  });
  const standings = useQuery({
    queryKey: ['standings', id],
    queryFn: () => api.standings(id),
    enabled: !!id,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['matches', id] });
    queryClient.invalidateQueries({ queryKey: ['standings', id] });
    queryClient.invalidateQueries({ queryKey: ['conference', id] });
  };

  const saveTeams = useMutation({
    mutationFn: (teams: Record<TeamColor, string[]>) =>
      api.updateConference(id, {
        teams: {
          red: { ...conference.data!.teams.red, playerIds: teams.red },
          blue: { ...conference.data!.teams.blue, playerIds: teams.blue },
        },
      }),
    onSuccess: () => {
      setTeamDraft(null);
      refresh();
    },
  });

  const autoBalance = useMutation({
    mutationFn: async () => {
      const pool = teamDraft ?? {
        red: conference.data!.teams.red.playerIds,
        blue: conference.data!.teams.blue.playerIds,
      };
      const ids = [...pool.red, ...pool.blue];
      const result = await api.balanceTeams(id, { playerIds: ids });
      return result.teams;
    },
    onSuccess: (teams) => setTeamDraft(teams),
  });

  const generate = useMutation({
    mutationFn: (replace: boolean) => api.generateSchedule(id, { replace }),
    onSuccess: (result) => {
      setNotice(
        result.skipped.length
          ? `Scheduled ${result.matches.length} matches. ${result.skipped.map((s) => s.reason).join(' ')}`
          : `Scheduled ${result.matches.length} matches.`,
      );
      refresh();
    },
  });

  const setStatus = useMutation({
    mutationFn: (status: ConferenceStatus) => api.updateConference(id, { status }),
    onSuccess: refresh,
  });

  const scoreMatch = useMutation({
    mutationFn: ({ match, score }: { match: Match; score: MatchScore | null }) =>
      api.updateMatch(id, match.id, { score }),
    onSuccess: refresh,
  });

  const saveMatch = useMutation({
    mutationFn: (data: { type: MatchType; red: string[]; blue: string[]; court?: number }) =>
      editingMatch
        ? api.updateMatch(id, editingMatch.id, { ...data, court: data.court ?? null })
        : api.createMatch(id, data),
    onSuccess: () => {
      setEditingMatch(null);
      setAddingMatch(false);
      refresh();
    },
  });

  const removeMatch = useMutation({
    mutationFn: (match: Match) => api.deleteMatch(id, match.id),
    onSuccess: refresh,
  });

  const removeConference = useMutation({
    mutationFn: () => api.deleteConference(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['conferences'] });
      navigate('/');
    },
  });

  const nameOf = useMemo(() => nameLookup(players.data ?? []), [players.data]);

  const rosterPool = useMemo(() => {
    const active = players.data ?? [];
    if (!conference.data) return active;
    // Keep inactive players visible while they are still on a team sheet.
    const assigned = new Set([
      ...conference.data.teams.red.playerIds,
      ...conference.data.teams.blue.playerIds,
    ]);
    const extra = assigned.size
      ? (players.data ?? []).filter((p) => assigned.has(p.id))
      : [];
    const merged = new Map(active.map((p) => [p.id, p]));
    for (const player of extra) merged.set(player.id, player);
    return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [players.data, conference.data]);

  if (conference.isLoading) {
    return (
      <div className="card">
        <Loading rows={5} />
      </div>
    );
  }

  if (conference.error || !conference.data) {
    return (
      <>
        <ErrorNote error={conference.error ?? new Error('Conference not found')} />
        <button onClick={() => navigate('/')}>Back to conferences</button>
      </>
    );
  }

  const data = conference.data;
  const teams = teamDraft ?? {
    red: data.teams.red.playerIds,
    blue: data.teams.blue.playerIds,
  };
  const matchList = matches.data ?? [];
  const hasResults = matchList.some((m) => m.status === 'completed');
  const busy = scoreMatch.isPending || removeMatch.isPending || generate.isPending;

  const mutationError =
    saveTeams.error ??
    autoBalance.error ??
    generate.error ??
    scoreMatch.error ??
    removeMatch.error ??
    removeConference.error ??
    setStatus.error;

  return (
    <>
      <div className="page-head">
        <div>
          <button className="ghost sm" onClick={() => navigate('/')} style={{ marginBottom: '0.3rem' }}>
            ← Conferences
          </button>
          <h1>{data.name}</h1>
          <p className="sub">
            {formatDate(data.date)}
            {data.venue ? ` · ${data.venue}` : ''} · {data.courts} court
            {data.courts === 1 ? '' : 's'}
          </p>
        </div>
        <div className="row">
          <select
            style={{ width: 'auto' }}
            value={data.status}
            disabled={!canEdit || setStatus.isPending}
            onChange={(event) => setStatus.mutate(event.target.value as ConferenceStatus)}
          >
            <option value="draft">Draft</option>
            <option value="active">Active</option>
            <option value="completed">Completed</option>
          </select>
          <button
            className="danger"
            disabled={!canEdit || removeConference.isPending}
            onClick={() => {
              if (window.confirm(`Delete "${data.name}" and all of its match records?`)) {
                removeConference.mutate();
              }
            }}
          >
            Delete
          </button>
        </div>
      </div>

      {!canEdit ? (
        <div className="alert info">Viewing in read-only mode — sign in with an invited account to edit teams and record scores.</div>
      ) : null}
      <ErrorNote error={mutationError} />
      {notice ? (
        <div className="alert warn" onClick={() => setNotice(null)} role="status">
          {notice}
        </div>
      ) : null}

      <div className="card">
        <div className="card-head">
          <h2>Scoreboard</h2>
          <span className="small muted">Ranked by match wins</span>
        </div>
        {standings.data ? (
          <Scoreboard teams={data.teams} standings={standings.data.standings} />
        ) : (
          <Loading rows={2} />
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Teams</h2>
          <div className="row">
            <button
              className="sm"
              onClick={() => autoBalance.mutate()}
              disabled={!canEdit || autoBalance.isPending || teams.red.length + teams.blue.length < 4}
            >
              {autoBalance.isPending ? 'Balancing…' : 'Auto-balance'}
            </button>
            {teamDraft ? (
              <>
                <button className="sm ghost" onClick={() => setTeamDraft(null)}>
                  Discard
                </button>
                <button
                  className="sm primary"
                  onClick={() => saveTeams.mutate(teamDraft)}
                  disabled={saveTeams.isPending}
                >
                  {saveTeams.isPending ? 'Saving…' : 'Save teams'}
                </button>
              </>
            ) : null}
          </div>
        </div>
        <div className="card-body">
          {players.isLoading ? (
            <Loading rows={3} />
          ) : (
            <TeamPicker
              players={rosterPool}
              teams={teams}
              names={{ red: data.teams.red.name, blue: data.teams.blue.name }}
              disabled={!canEdit}
              onChange={setTeamDraft}
            />
          )}
          {teamDraft ? (
            <p className="small muted" style={{ marginTop: '0.8rem' }}>
              Unsaved changes — save before generating a schedule.
            </p>
          ) : null}
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <h2>Matches</h2>
            <span className="small muted">
              {data.scheduleConfig.MD} men's · {data.scheduleConfig.WD} women's ·{' '}
              {data.scheduleConfig.XD} mixed configured
            </span>
          </div>
          <div className="row">
            <button className="sm" onClick={() => setAddingMatch(true)} disabled={!canEdit}>
              Add match
            </button>
            <button
              className="sm primary"
              disabled={!canEdit || generate.isPending || !!teamDraft}
              onClick={() => {
                if (hasResults && !window.confirm('Rebuilding the schedule discards recorded results. Continue?')) {
                  return;
                }
                setNotice(null);
                generate.mutate(hasResults);
              }}
            >
              {generate.isPending ? 'Generating…' : matchList.length ? 'Regenerate' : 'Generate schedule'}
            </button>
          </div>
        </div>

        {matches.isLoading ? (
          <Loading rows={5} />
        ) : !matchList.length ? (
          <Empty
            title="No matches yet"
            hint="Assign both teams, then generate the day's running order."
          />
        ) : (
          <div className="card-body tight">
            {matchList.map((match) => (
              <MatchRow
                key={match.id}
                match={match}
                nameOf={nameOf}
                canEdit={canEdit}
                busy={busy}
                onScore={(score) => scoreMatch.mutate({ match, score })}
                onEdit={() => setEditingMatch(match)}
                onDelete={() => {
                  if (window.confirm(`Delete match ${match.order}?`)) removeMatch.mutate(match);
                }}
              />
            ))}
          </div>
        )}
      </div>

      {standings.data && standings.data.players.length ? (
        <div className="card">
          <div className="card-head">
            <h2>Player records</h2>
            <span className="small muted">This conference only</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Team</th>
                  <th className="num">Played</th>
                  <th className="num">Won</th>
                  <th className="num">Lost</th>
                  <th className="num">Win rate</th>
                  <th className="num">Points +/−</th>
                </tr>
              </thead>
              <tbody>
                {standings.data.players.map((stat) => {
                  const color: TeamColor | null = data.teams.red.playerIds.includes(stat.playerId)
                    ? 'red'
                    : data.teams.blue.playerIds.includes(stat.playerId)
                      ? 'blue'
                      : null;
                  const diff = stat.pointsFor - stat.pointsAgainst;
                  return (
                    <tr key={stat.playerId}>
                      <td>{nameOf(stat.playerId)}</td>
                      <td>
                        {color ? (
                          <span className={`badge ${color}`}>{data.teams[color].name}</span>
                        ) : (
                          <span className="muted small">—</span>
                        )}
                      </td>
                      <td className="num">{stat.played}</td>
                      <td className="num">{stat.won}</td>
                      <td className="num">{stat.lost}</td>
                      <td className="num">{winRate(stat.won, stat.played)}</td>
                      <td className="num">{diff > 0 ? `+${diff}` : diff}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {addingMatch || editingMatch ? (
        <MatchEditor
          conference={data}
          players={rosterPool}
          match={editingMatch}
          busy={saveMatch.isPending}
          error={saveMatch.error}
          onClose={() => {
            setAddingMatch(false);
            setEditingMatch(null);
            saveMatch.reset();
          }}
          onSave={(values) => saveMatch.mutate(values)}
        />
      ) : null}
    </>
  );
}
