import { Grade, Player, TeamColor } from './types';

export function formatDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function todayIso(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

/** Maps player ids to names, falling back to a marker for removed players. */
export function nameLookup(players: Player[]): (id: string) => string {
  const byId = new Map(players.map((p) => [p.id, p.name]));
  return (id: string) => byId.get(id) ?? 'Unknown player';
}

export function winRate(won: number, played: number): string {
  if (!played) return '—';
  return `${Math.round((won / played) * 100)}%`;
}

export function gradeLabel(grade: Grade): string {
  return `Grade ${grade}`;
}

export const OTHER: Record<TeamColor, TeamColor> = { red: 'blue', blue: 'red' };
