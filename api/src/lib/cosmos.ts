import './bootstrap';
import { Container, CosmosClient, Database } from '@azure/cosmos';

const DATABASE_ID = process.env.COSMOS_DATABASE || 'minton';

export const CONTAINERS = {
  players: { id: 'players', partitionKey: '/id' },
  conferences: { id: 'conferences', partitionKey: '/id' },
  matches: { id: 'matches', partitionKey: '/conferenceId' },
  members: { id: 'members', partitionKey: '/id' },
} as const;

let clientPromise: Promise<Database> | null = null;

function createClient(): CosmosClient {
  const connectionString = process.env.COSMOS_CONNECTION_STRING;
  if (!connectionString) {
    throw new Error('COSMOS_CONNECTION_STRING is not configured');
  }
  // The Cosmos DB emulator ships a self-signed certificate.
  if (process.env.COSMOS_ALLOW_INSECURE === 'true') {
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  }
  return new CosmosClient(connectionString);
}

/**
 * Returns the database handle, creating the database and containers on first
 * use. The promise is cached so the create-if-not-exists calls happen once per
 * worker process rather than once per request.
 */
export function getDatabase(): Promise<Database> {
  if (!clientPromise) {
    clientPromise = (async () => {
      const client = createClient();
      const { database } = await client.databases.createIfNotExists({ id: DATABASE_ID });
      for (const spec of Object.values(CONTAINERS)) {
        await database.containers.createIfNotExists({
          id: spec.id,
          partitionKey: { paths: [spec.partitionKey] },
        });
      }
      return database;
    })().catch((err) => {
      // Don't cache a failed bootstrap — the next request should retry.
      clientPromise = null;
      throw err;
    });
  }
  return clientPromise;
}

export async function getContainer(name: keyof typeof CONTAINERS): Promise<Container> {
  const database = await getDatabase();
  return database.container(CONTAINERS[name].id);
}

/** Strips the Cosmos system properties (_rid, _etag, …) from a stored item. */
export function clean<T extends object>(item: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(item)) {
    if (!key.startsWith('_')) out[key] = value;
  }
  return out as T;
}
