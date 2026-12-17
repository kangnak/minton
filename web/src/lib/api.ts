import {
  Conference,
  GenerateResponse,
  Match,
  Me,
  Member,
  MemberList,
  MemberRole,
  Provider,
  Player,
  PlayerStats,
  StandingsResponse,
  TeamColor,
} from './types';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json', ...init?.headers } : init?.headers,
  });

  if (response.status === 401) {
    throw new ApiError(401, 'You need to sign in to do that.');
  }
  if (response.status === 403) {
    throw new ApiError(403, 'Your account is not allowed to do that.');
  }
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = await response.json();
      if (body?.error) message = body.error;
    } catch {
      // Non-JSON error body; keep the generic message.
    }
    throw new ApiError(response.status, message);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

const body = (data: unknown) => JSON.stringify(data);

export const api = {
  me: () => request<Me>('/me'),

  listPlayers: (includeInactive = false) =>
    request<Player[]>(`/players${includeInactive ? '?includeInactive=true' : ''}`),
  createPlayer: (data: Partial<Player>) =>
    request<Player>('/players', { method: 'POST', body: body(data) }),
  updatePlayer: (id: string, data: Partial<Player>) =>
    request<Player>(`/players/${id}`, { method: 'PATCH', body: body(data) }),
  deactivatePlayer: (id: string) => request<Player>(`/players/${id}`, { method: 'DELETE' }),

  listConferences: () => request<Conference[]>('/conferences'),
  getConference: (id: string) => request<Conference>(`/conferences/${id}`),
  createConference: (data: Partial<Conference>) =>
    request<Conference>('/conferences', { method: 'POST', body: body(data) }),
  updateConference: (id: string, data: Partial<Conference>) =>
    request<Conference>(`/conferences/${id}`, { method: 'PATCH', body: body(data) }),
  deleteConference: (id: string) => request<void>(`/conferences/${id}`, { method: 'DELETE' }),

  listMatches: (conferenceId: string) => request<Match[]>(`/conferences/${conferenceId}/matches`),
  createMatch: (conferenceId: string, data: Partial<Match>) =>
    request<Match>(`/conferences/${conferenceId}/matches`, { method: 'POST', body: body(data) }),
  updateMatch: (conferenceId: string, matchId: string, data: Record<string, unknown>) =>
    request<Match>(`/conferences/${conferenceId}/matches/${matchId}`, {
      method: 'PATCH',
      body: body(data),
    }),
  deleteMatch: (conferenceId: string, matchId: string) =>
    request<void>(`/conferences/${conferenceId}/matches/${matchId}`, { method: 'DELETE' }),

  generateSchedule: (conferenceId: string, options: { replace?: boolean } = {}) =>
    request<GenerateResponse>(`/conferences/${conferenceId}/schedule`, {
      method: 'POST',
      body: body(options),
    }),
  balanceTeams: (conferenceId: string, options: { playerIds?: string[]; apply?: boolean }) =>
    request<{ teams: Record<TeamColor, string[]> }>(`/conferences/${conferenceId}/balance`, {
      method: 'POST',
      body: body(options),
    }),

  listMembers: () => request<MemberList>('/members'),
  addMember: (data: {
    provider: Provider;
    identifier: string;
    role: MemberRole;
    displayName?: string;
    note?: string;
  }) => request<Member>('/members', { method: 'POST', body: body(data) }),
  updateMember: (id: string, data: { role?: MemberRole; displayName?: string; note?: string }) =>
    request<Member>(`/members/${encodeURIComponent(id)}`, { method: 'PATCH', body: body(data) }),
  removeMember: (id: string) =>
    request<void>(`/members/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  standings: (conferenceId: string) =>
    request<StandingsResponse>(`/conferences/${conferenceId}/standings`),
  leaderboard: () => request<PlayerStats[]>('/stats/players'),
};
