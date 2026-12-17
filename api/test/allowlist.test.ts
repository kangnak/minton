import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bootstrapEntries,
  isBootstrapAdmin,
  memberKey,
  normalizeIdentifier,
  parseProvider,
} from '../src/lib/members';
import { HttpError } from '../src/lib/http';

function withAllowed<T>(value: string | undefined, fn: () => T): T {
  const previous = process.env.ALLOWED_USERS;
  if (value === undefined) delete process.env.ALLOWED_USERS;
  else process.env.ALLOWED_USERS = value;
  try {
    return fn();
  } finally {
    if (previous === undefined) delete process.env.ALLOWED_USERS;
    else process.env.ALLOWED_USERS = previous;
  }
}

test('memberKey namespaces an identifier by provider and lowercases both', () => {
  assert.equal(memberKey('AAD', ' Jiwon.Park@Example.COM '), 'aad:jiwon.park@example.com');
  assert.equal(memberKey('github', 'OctoCat'), 'github:octocat');
});

test('a GitHub username and an email never collide across providers', () => {
  assert.notEqual(memberKey('github', 'jiwon'), memberKey('aad', 'jiwon'));
});

test('parseProvider accepts the three supported providers and rejects others', () => {
  for (const provider of ['aad', 'github', 'google']) {
    assert.equal(parseProvider(provider), provider);
  }
  for (const bad of ['twitter', 'facebook', '', null, 7]) {
    assert.throws(() => parseProvider(bad), HttpError);
  }
});

test('email providers require an email-shaped identifier', () => {
  assert.equal(normalizeIdentifier('  Jiwon@Example.com ', 'aad'), 'jiwon@example.com');
  assert.equal(normalizeIdentifier('Someone@Gmail.com', 'google'), 'someone@gmail.com');
  assert.throws(() => normalizeIdentifier('jiwon', 'aad'), HttpError);
  assert.throws(() => normalizeIdentifier('jiwon', 'google'), HttpError);
});

test('GitHub takes a username, not an email', () => {
  assert.equal(normalizeIdentifier('OctoCat', 'github'), 'octocat');
});

test('identifiers may not contain a colon, which would forge a provider prefix', () => {
  assert.throws(() => normalizeIdentifier('github:octocat', 'github'), HttpError);
});

test('normalizeIdentifier rejects blank and non-string input', () => {
  for (const bad of ['', '   ', 42, null, undefined]) {
    assert.throws(() => normalizeIdentifier(bad, 'github'), HttpError);
  }
});

test('bootstrapEntries parses comma, semicolon, and whitespace separated lists', () => {
  withAllowed('a@x.com, github:OctoCat;c@x.com  aad:D@x.com', () => {
    assert.deepEqual(
      [...bootstrapEntries()].sort(),
      ['a@x.com', 'aad:d@x.com', 'c@x.com', 'github:octocat'],
    );
  });
});

test('bootstrapEntries is empty when the setting is missing or blank', () => {
  withAllowed(undefined, () => assert.equal(bootstrapEntries().size, 0));
  withAllowed('   ', () => assert.equal(bootstrapEntries().size, 0));
});

test('a provider-qualified bootstrap entry only matches that provider', () => {
  withAllowed('github:octocat', () => {
    assert.ok(isBootstrapAdmin('github', 'octocat'));
    assert.ok(isBootstrapAdmin('GitHub', 'OctoCat'), 'matching ignores case');
    assert.ok(!isBootstrapAdmin('aad', 'octocat'));
  });
});

test('a bare bootstrap entry matches that identifier on any provider', () => {
  withAllowed('you@club.io', () => {
    assert.ok(isBootstrapAdmin('aad', 'you@club.io'));
    assert.ok(isBootstrapAdmin('google', 'YOU@club.io'));
    assert.ok(!isBootstrapAdmin('aad', 'someone@club.io'));
  });
});

test('ALLOWED_EMAILS still works as the older name for the setting', () => {
  const previousUsers = process.env.ALLOWED_USERS;
  const previousEmails = process.env.ALLOWED_EMAILS;
  delete process.env.ALLOWED_USERS;
  process.env.ALLOWED_EMAILS = 'legacy@club.io';
  try {
    assert.ok(isBootstrapAdmin('aad', 'legacy@club.io'));
  } finally {
    if (previousUsers !== undefined) process.env.ALLOWED_USERS = previousUsers;
    if (previousEmails === undefined) delete process.env.ALLOWED_EMAILS;
    else process.env.ALLOWED_EMAILS = previousEmails;
  }
});
