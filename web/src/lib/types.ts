export type Gender = 'M' | 'F';
export type TeamColor = 'red' | 'blue';
export type MatchType = 'MD' | 'WD' | 'XD';
export type ConferenceStatus = 'draft' | 'active' | 'completed';

export const GRADES = ['S', 'A', 'B', 'C', 'D', 'E', 'F'] as const;
export type Grade = (typeof GRADES)[number];

export const MATCH_TYPES: MatchType[] = ['MD', 'WD', 'XD'];

export const MATCH_TYPE_LABEL: Record<MatchType, string> = {
  MD: "Men's doubles",
  WD: "Women's doubles",
  XD: 'Mixed doubles',
};

export const MATCH_TYPE_SHORT: Record<MatchType, string> = {
  MD: 'MD',
  WD: 'WD',
  XD: 'XD',
};

export interface Player {
  id: string;
  name: string;
  gender: Gender;
  grade: Grade;
  active: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConferenceTeam {
  name: string;
  playerIds: string[];
}

export interface ScheduleConfig {
  MD: number;
  WD: number;
  XD: number;
}

export interface Conference {
  id: string;
  name: string;
  date: string;
  venue?: string;
  courts: number;
  status: ConferenceStatus;
  teams: Record<TeamColor, ConferenceTeam>;
  scheduleConfig: ScheduleConfig;
  createdAt: string;
  updatedAt: string;
}

export interface MatchScore {
  red: number;
  blue: number;
}

export interface Match {
  id: string;
  conferenceId: string;
  order: number;
  type: MatchType;
  court?: number;
  red: string[];
  blue: string[];
  score?: MatchScore;
  winner?: TeamColor;
  status: 'scheduled' | 'completed';
  createdAt: string;
  updatedAt: string;
}

export interface TeamStanding {
  matchesWon: number;
  matchesLost: number;
  pointsFor: number;
  pointsAgainst: number;
}

export interface Standings {
  red: TeamStanding;
  blue: TeamStanding;
  completed: number;
  total: number;
  leader: TeamColor | 'tie' | null;
}

export interface PlayerStats {
  playerId: string;
  played: number;
  won: number;
  lost: number;
  pointsFor: number;
  pointsAgainst: number;
}

export interface StandingsResponse {
  conferenceId: string;
  teams: Record<TeamColor, ConferenceTeam>;
  standings: Standings;
  players: PlayerStats[];
}

export interface GenerateResponse {
  matches: Match[];
  skipped: Array<{ type: MatchType; reason: string }>;
}

export const PROVIDERS = ['aad', 'github', 'google'] as const;
export type Provider = (typeof PROVIDERS)[number];

export const PROVIDER_LABEL: Record<Provider, string> = {
  aad: 'Microsoft',
  github: 'GitHub',
  google: 'Google',
};

/** What each provider reports as the account identifier. */
export const PROVIDER_IDENTIFIER: Record<Provider, 'email' | 'username'> = {
  aad: 'email',
  github: 'username',
  google: 'email',
};

export interface Me {
  authenticated: boolean;
  /** True only for people on the allowlist — this is what gates the app. */
  allowlisted: boolean;
  isAdmin: boolean;
  /** When true, club data is readable without signing in. */
  publicRead: boolean;
  /** Sign-in options this deployment offers. */
  providers: Provider[];
  userId?: string;
  userDetails?: string;
  identityProvider?: Provider;
  displayName?: string;
}

export type MemberRole = 'organizer' | 'admin';

export interface Member {
  id: string;
  /** Null for a bare bootstrap entry that is not tied to one provider. */
  provider: Provider | null;
  identifier: string;
  role: MemberRole;
  displayName?: string;
  note?: string;
  addedBy: string;
  addedAt: string;
  lastSeenAt?: string;
  /** Bootstrap entries from app settings cannot be edited through the app. */
  readOnly: boolean;
}

export interface MemberList {
  members: Member[];
  bootstrapCount: number;
}
