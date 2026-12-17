#!/usr/bin/env node
/**
 * Seeds a roster of sample players so a fresh database has something to work
 * with. Reads COSMOS_CONNECTION_STRING from the environment, falling back to
 * api/local.settings.json.
 *
 *   node api/scripts/seed.mjs
 */
import { randomUUID, webcrypto } from 'node:crypto';
// Node 18 does not expose the Web Crypto global the Azure SDK expects.
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const { CosmosClient } = await import('@azure/cosmos');
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

function settings() {
  if (process.env.COSMOS_CONNECTION_STRING) {
    return {
      connectionString: process.env.COSMOS_CONNECTION_STRING,
      database: process.env.COSMOS_DATABASE || 'minton',
      insecure: process.env.COSMOS_ALLOW_INSECURE === 'true',
      allowedUsers: process.env.ALLOWED_USERS || process.env.ALLOWED_EMAILS || '',
    };
  }
  const raw = JSON.parse(readFileSync(join(here, '..', 'local.settings.json'), 'utf8'));
  return {
    connectionString: raw.Values.COSMOS_CONNECTION_STRING,
    database: raw.Values.COSMOS_DATABASE || 'minton',
    insecure: raw.Values.COSMOS_ALLOW_INSECURE === 'true',
    allowedUsers: raw.Values.ALLOWED_USERS || raw.Values.ALLOWED_EMAILS || '',
  };
}

const PLAYERS = [
  ['Jiwon Park', 'M', 'A'], ['Minseok Yoon', 'M', 'A'], ['Daniel Cho', 'M', 'B'],
  ['Hyunwoo Lim', 'M', 'B'], ['Tae-young Seo', 'M', 'C'], ['Arjun Mehta', 'M', 'C'],
  ['Kenji Sato', 'M', 'D'], ['Marcus Hale', 'M', 'D'], ['Sora Han', 'F', 'A'],
  ['Yeonwoo Baek', 'F', 'B'], ['Priya Nair', 'F', 'B'], ['Emma Lindqvist', 'F', 'C'],
  ['Jisoo Kwon', 'F', 'C'], ['Nadia Rahman', 'F', 'D'], ['Claire Dubois', 'F', 'D'],
  ['Mina Oh', 'F', 'E'],
];

const config = settings();
if (config.insecure) process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const client = new CosmosClient(config.connectionString);
const { database } = await client.databases.createIfNotExists({ id: config.database });
for (const spec of [
  { id: 'players', key: '/id' },
  { id: 'conferences', key: '/id' },
  { id: 'matches', key: '/conferenceId' },
  { id: 'members', key: '/id' },
]) {
  await database.containers.createIfNotExists({ id: spec.id, partitionKey: { paths: [spec.key] } });
}

const container = database.container('players');
const { resources: existing } = await container.items
  .query('SELECT c.name FROM c')
  .fetchAll();
const known = new Set(existing.map((p) => p.name));

let added = 0;
for (const [name, gender, grade] of PLAYERS) {
  if (known.has(name)) continue;
  const now = new Date().toISOString();
  await container.items.create({
    id: randomUUID(),
    name,
    gender,
    grade,
    active: true,
    createdAt: now,
    updatedAt: now,
  });
  added++;
}

console.log(`Seeded ${added} player(s); ${known.size} already present.`);

// Mirror ALLOWED_USERS into the allowlist container so the Access screen has
// real rows to show locally. In Azure those entries are admins regardless of
// whether a row exists.
const members = database.container('members');
let invited = 0;
for (const raw of config.allowedUsers.split(/[,;\s]+/)) {
  const entry = raw.trim().toLowerCase();
  if (!entry) continue;
  // Accept `provider:identifier`, or a bare email that defaults to Microsoft.
  const [head, ...rest] = entry.split(':');
  const provider = rest.length ? head : 'aad';
  const identifier = rest.length ? rest.join(':') : entry;
  if (!['aad', 'github', 'google'].includes(provider)) continue;
  const id = `${provider}:${identifier}`;
  const { resource } = await members.item(id, id).read();
  if (resource) continue;
  await members.items.create({
    id,
    provider,
    identifier,
    role: 'admin',
    addedBy: 'seed',
    addedAt: new Date().toISOString(),
  });
  invited++;
}
console.log(`Seeded ${invited} allowlist admin(s).`);
