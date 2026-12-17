import { clean, getContainer } from './cosmos';
import { HttpError } from './http';
import { Conference, MatchType, Player, TeamColor } from './types';

/** Loads the given players, keyed by id. Missing ids are simply absent. */
export async function loadPlayers(ids: string[]): Promise<Map<string, Player>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();

  const container = await getContainer('players');
  const parameters = unique.map((id, i) => ({ name: `@p${i}`, value: id }));
  const { resources } = await container.items
    .query<Player>({
      query: `SELECT * FROM c WHERE c.id IN (${parameters.map((p) => p.name).join(',')})`,
      parameters,
    })
    .fetchAll();
  return new Map(resources.map((p) => [p.id, clean(p)]));
}

export async function loadRoster(
  conference: Conference,
): Promise<Record<TeamColor, Player[]>> {
  const all = await loadPlayers([
    ...conference.teams.red.playerIds,
    ...conference.teams.blue.playerIds,
  ]);
  const pick = (ids: string[]) => ids.map((id) => all.get(id)).filter((p): p is Player => !!p);
  return { red: pick(conference.teams.red.playerIds), blue: pick(conference.teams.blue.playerIds) };
}

const TYPE_LABEL: Record<MatchType, string> = {
  MD: "men's doubles",
  WD: "women's doubles",
  XD: 'mixed doubles',
};

/**
 * Checks that a side is made of two players from the right team whose genders
 * fit the discipline.
 */
export function assertValidSide(
  ids: string[],
  color: TeamColor,
  type: MatchType,
  conference: Conference,
  players: Map<string, Player>,
): void {
  const roster = new Set(conference.teams[color].playerIds);
  const resolved: Player[] = [];

  for (const id of ids) {
    const player = players.get(id);
    if (!player) throw new HttpError(400, `Unknown player id: ${id}`);
    if (!roster.has(id)) {
      throw new HttpError(400, `${player.name} is not on the ${color} team for this conference`);
    }
    resolved.push(player);
  }

  if (type === 'MD' && resolved.some((p) => p.gender !== 'M')) {
    throw new HttpError(400, `${TYPE_LABEL.MD} requires two men on each side`);
  }
  if (type === 'WD' && resolved.some((p) => p.gender !== 'F')) {
    throw new HttpError(400, `${TYPE_LABEL.WD} requires two women on each side`);
  }
  if (type === 'XD' && resolved[0].gender === resolved[1].gender) {
    throw new HttpError(400, `${TYPE_LABEL.XD} requires one man and one woman on each side`);
  }
}
