import { HttpError } from './http';
import { ConferenceStatus, Gender, GRADES, Grade, MatchType, ScheduleConfig } from './types';

export function str(value: unknown, field: string, max = 120): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new HttpError(400, `${field} is required`);
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    throw new HttpError(400, `${field} must be ${max} characters or fewer`);
  }
  return trimmed;
}

export function optionalStr(value: unknown, field: string, max = 500): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return str(value, field, max);
}

export function gender(value: unknown): Gender {
  if (value !== 'M' && value !== 'F') {
    throw new HttpError(400, 'gender must be "M" or "F"');
  }
  return value;
}

export function grade(value: unknown): Grade {
  if (typeof value !== 'string' || !(GRADES as readonly string[]).includes(value)) {
    throw new HttpError(400, `grade must be one of ${GRADES.join(', ')}`);
  }
  return value as Grade;
}

export function bool(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'boolean') throw new HttpError(400, 'Expected a boolean value');
  return value;
}

export function isoDate(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, 'date must be in YYYY-MM-DD format');
  }
  if (Number.isNaN(Date.parse(value))) {
    throw new HttpError(400, 'date is not a valid calendar date');
  }
  return value;
}

export function intInRange(value: unknown, field: string, min: number, max: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new HttpError(400, `${field} must be a whole number between ${min} and ${max}`);
  }
  return num;
}

export function status(value: unknown): ConferenceStatus {
  if (value !== 'draft' && value !== 'active' && value !== 'completed') {
    throw new HttpError(400, 'status must be draft, active, or completed');
  }
  return value;
}

export function matchType(value: unknown): MatchType {
  if (value !== 'MD' && value !== 'WD' && value !== 'XD') {
    throw new HttpError(400, 'type must be MD, WD, or XD');
  }
  return value;
}

export function scheduleConfig(value: unknown): ScheduleConfig {
  const raw = (value ?? {}) as Record<string, unknown>;
  const config: ScheduleConfig = {
    MD: intInRange(raw.MD ?? 0, 'scheduleConfig.MD', 0, 60),
    WD: intInRange(raw.WD ?? 0, 'scheduleConfig.WD', 0, 60),
    XD: intInRange(raw.XD ?? 0, 'scheduleConfig.XD', 0, 60),
  };
  if (config.MD + config.WD + config.XD > 120) {
    throw new HttpError(400, 'A conference can hold at most 120 matches');
  }
  return config;
}

export function playerIdList(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) throw new HttpError(400, `${field} must be an array of player ids`);
  const ids = value.map((v, i) => str(v, `${field}[${i}]`, 64));
  if (new Set(ids).size !== ids.length) {
    throw new HttpError(400, `${field} contains the same player more than once`);
  }
  return ids;
}

/** Validates a doubles side: exactly two distinct players. */
export function side(value: unknown, field: string): string[] {
  const ids = playerIdList(value, field);
  if (ids.length !== 2) throw new HttpError(400, `${field} must contain exactly two players`);
  return ids;
}
