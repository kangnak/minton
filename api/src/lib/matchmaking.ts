import { GRADE_WEIGHT, Match, MatchType, Player, ScheduleConfig, TeamColor } from './types';

/** Deterministic PRNG so a given seed always reproduces the same schedule. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * Lays the requested match counts out over the running order so the day
 * alternates between disciplines instead of playing all MD then all WD.
 */
export function buildTypeOrder(config: ScheduleConfig): MatchType[] {
  const types: MatchType[] = ['MD', 'WD', 'XD'];
  const total = types.reduce((sum, t) => sum + Math.max(0, config[t] || 0), 0);
  if (total === 0) return [];

  // Give each match of a type a fractional position in [0, 1), then sort by it.
  const slots: Array<{ type: MatchType; position: number }> = [];
  for (const type of types) {
    const count = Math.max(0, config[type] || 0);
    for (let i = 0; i < count; i++) {
      slots.push({ type, position: (i + 0.5) / count });
    }
  }
  slots.sort((a, b) => a.position - b.position || types.indexOf(a.type) - types.indexOf(b.type));
  return slots.map((s) => s.type);
}

interface Candidate {
  players: [string, string];
  cost: number;
  weight: number;
}

const REPEAT_PARTNER_PENALTY = 40;
const REPEAT_OPPONENT_PENALTY = 8;
const PLAY_COUNT_PENALTY = 10;
const GRADE_GAP_PENALTY = 3;
const CANDIDATES_PER_SIDE = 12;

function enumeratePairs(
  pool: Player[],
  playCount: Map<string, number>,
  partnerCount: Map<string, number>,
  jitter: () => number,
  mixed: boolean,
): Candidate[] {
  const candidates: Candidate[] = [];
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      const a = pool[i];
      const b = pool[j];
      if (mixed && a.gender === b.gender) continue;
      const plays = (playCount.get(a.id) ?? 0) + (playCount.get(b.id) ?? 0);
      const partnered = partnerCount.get(pairKey(a.id, b.id)) ?? 0;
      const cost =
        plays * PLAY_COUNT_PENALTY +
        partnered * REPEAT_PARTNER_PENALTY +
        jitter();
      candidates.push({
        players: [a.id, b.id],
        cost,
        weight: GRADE_WEIGHT[a.grade] + GRADE_WEIGHT[b.grade],
      });
    }
  }
  candidates.sort((x, y) => x.cost - y.cost);
  return candidates;
}

export interface GeneratedMatch {
  order: number;
  type: MatchType;
  court?: number;
  red: string[];
  blue: string[];
}

export interface GenerateOptions {
  config: ScheduleConfig;
  roster: Record<TeamColor, Player[]>;
  courts?: number;
  seed?: number;
}

export interface GenerateResult {
  matches: GeneratedMatch[];
  /** Match types that could not be filled, with the reason why. */
  skipped: Array<{ type: MatchType; reason: string }>;
}

function poolFor(players: Player[], type: MatchType): Player[] {
  if (type === 'MD') return players.filter((p) => p.gender === 'M');
  if (type === 'WD') return players.filter((p) => p.gender === 'F');
  return players;
}

function shortfall(type: MatchType, pool: Player[], color: TeamColor): string | null {
  if (type === 'XD') {
    const men = pool.filter((p) => p.gender === 'M').length;
    const women = pool.filter((p) => p.gender === 'F').length;
    if (men < 1 || women < 1) {
      return `${color} team needs at least one man and one woman for mixed doubles`;
    }
    return null;
  }
  if (pool.length < 2) {
    const label = type === 'MD' ? 'men' : 'women';
    return `${color} team needs at least two ${label} for ${type === 'MD' ? "men's" : "women's"} doubles`;
  }
  return null;
}

/**
 * Builds a running order of doubles matches between the red and blue teams,
 * spreading court time evenly and avoiding repeat partners and repeat
 * opponents where the roster allows it.
 */
export function generateSchedule(options: GenerateOptions): GenerateResult {
  const { config, roster, courts = 1 } = options;
  const random = mulberry32(options.seed ?? 1);
  const jitter = () => random() * 0.9;

  const playCount = new Map<string, number>();
  const partnerCount = new Map<string, number>();
  const opponentCount = new Map<string, number>();

  const matches: GeneratedMatch[] = [];
  const skipped: Array<{ type: MatchType; reason: string }> = [];
  const reported = new Set<string>();

  for (const type of buildTypeOrder(config)) {
    const redPool = poolFor(roster.red, type);
    const bluePool = poolFor(roster.blue, type);

    const problem = shortfall(type, redPool, 'red') ?? shortfall(type, bluePool, 'blue');
    if (problem) {
      if (!reported.has(problem)) {
        reported.add(problem);
        skipped.push({ type, reason: problem });
      }
      continue;
    }

    const mixed = type === 'XD';
    const redCandidates = enumeratePairs(redPool, playCount, partnerCount, jitter, mixed)
      .slice(0, CANDIDATES_PER_SIDE);
    const blueCandidates = enumeratePairs(bluePool, playCount, partnerCount, jitter, mixed)
      .slice(0, CANDIDATES_PER_SIDE);

    if (!redCandidates.length || !blueCandidates.length) {
      const reason = `No valid ${type} pairing available from the current rosters`;
      if (!reported.has(reason)) {
        reported.add(reason);
        skipped.push({ type, reason });
      }
      continue;
    }

    let best: { red: Candidate; blue: Candidate; cost: number } | null = null;
    for (const red of redCandidates) {
      for (const blue of blueCandidates) {
        let cost = red.cost + blue.cost;
        cost += Math.abs(red.weight - blue.weight) * GRADE_GAP_PENALTY;
        for (const r of red.players) {
          for (const b of blue.players) {
            cost += (opponentCount.get(pairKey(r, b)) ?? 0) * REPEAT_OPPONENT_PENALTY;
          }
        }
        if (!best || cost < best.cost) best = { red, blue, cost };
      }
    }
    if (!best) continue;

    const order = matches.length + 1;
    matches.push({
      order,
      type,
      court: courts > 1 ? ((order - 1) % courts) + 1 : undefined,
      red: [...best.red.players],
      blue: [...best.blue.players],
    });

    for (const id of [...best.red.players, ...best.blue.players]) {
      playCount.set(id, (playCount.get(id) ?? 0) + 1);
    }
    partnerCount.set(
      pairKey(best.red.players[0], best.red.players[1]),
      (partnerCount.get(pairKey(best.red.players[0], best.red.players[1])) ?? 0) + 1,
    );
    partnerCount.set(
      pairKey(best.blue.players[0], best.blue.players[1]),
      (partnerCount.get(pairKey(best.blue.players[0], best.blue.players[1])) ?? 0) + 1,
    );
    for (const r of best.red.players) {
      for (const b of best.blue.players) {
        opponentCount.set(pairKey(r, b), (opponentCount.get(pairKey(r, b)) ?? 0) + 1);
      }
    }
  }

  return { matches, skipped };
}

/**
 * Splits a roster into red and blue teams, keeping the gender mix and the
 * total skill weight of the two sides as close as possible. Players are dealt
 * out strongest-first within each gender, alternating the side that picks.
 */
export function balanceTeams(
  players: Player[],
  seed = 1,
): Record<TeamColor, string[]> {
  const random = mulberry32(seed);
  const teams: Record<TeamColor, string[]> = { red: [], blue: [] };
  const weights: Record<TeamColor, number> = { red: 0, blue: 0 };

  for (const gender of ['M', 'F'] as const) {
    const group = players
      .filter((p) => p.gender === gender)
      .map((p) => ({ player: p, tiebreak: random() }))
      .sort(
        (a, b) =>
          GRADE_WEIGHT[b.player.grade] - GRADE_WEIGHT[a.player.grade] ||
          a.tiebreak - b.tiebreak,
      );

    for (const { player } of group) {
      // Give each player to whichever side is currently lighter; when the
      // sides are level, balance the headcount instead.
      const target: TeamColor =
        weights.red === weights.blue
          ? teams.red.length <= teams.blue.length
            ? 'red'
            : 'blue'
          : weights.red < weights.blue
            ? 'red'
            : 'blue';
      teams[target].push(player.id);
      weights[target] += GRADE_WEIGHT[player.grade];
    }
  }

  return teams;
}

/** Recomputes a match's winner from its score. */
export function winnerOf(match: Pick<Match, 'score'>): TeamColor | undefined {
  if (!match.score) return undefined;
  if (match.score.red === match.score.blue) return undefined;
  return match.score.red > match.score.blue ? 'red' : 'blue';
}
