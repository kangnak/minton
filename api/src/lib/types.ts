export type Gender = 'M' | 'F';
export type TeamColor = 'red' | 'blue';
export type MatchType = 'MD' | 'WD' | 'XD';
export type ConferenceStatus = 'draft' | 'active' | 'completed';

export const GRADES = ['S', 'A', 'B', 'C', 'D', 'E', 'F'] as const;
export type Grade = (typeof GRADES)[number];

/** Numeric weight per grade, used by the team balancer. S is strongest. */
export const GRADE_WEIGHT: Record<Grade, number> = {
  S: 7, A: 6, B: 5, C: 4, D: 3, E: 2, F: 1,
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

/** Number of matches of each type to generate. */
export interface ScheduleConfig {
  MD: number;
  WD: number;
  XD: number;
}

export interface Conference {
  id: string;
  name: string;
  /** ISO date (YYYY-MM-DD). A conference is always a single day. */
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
  /** 1-based position in the day's running order. */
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
