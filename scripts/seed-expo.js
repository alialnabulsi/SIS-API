'use strict';

const { join } = require('node:path');
const bcrypt = require('bcrypt');
const { getPool, closePool } = require('../src/config/database');
const { currentPeriod, identities, periods, populations } = require('./expo/data');
const { SeedError, assertSeed, createWriter, readReference } = require('./expo/database');
const { decodeKey, passwordFor, prepareManifests } = require('./expo/manifest');
const { seedAcademics } = require('./expo/academics');

const hashRounds = 12;

async function existingAccounts(client, accounts, lock = false) {
  const { rows } = await client.query(
    'SELECT user_id, email, first_name, last_name, account_status, password_hash FROM sis_user ' +
    'WHERE upper(user_id) = ANY($1::varchar[]) OR lower(email) = ANY($2::varchar[])' +
    (lock ? ' FOR UPDATE' : ''),
    [accounts.map((account) => account.sisId), accounts.map((account) => account.email)]
  );
  const byId = new Map(accounts.map((account) => [account.sisId, account]));
  for (const row of rows) {
    const account = byId.get(row.user_id);
    assertSeed(account && row.email === account.email && row.first_name === account.firstName &&
      row.last_name === account.lastName && row.account_status === 'active',
    'An existing SIS ID or email collides with an Expo identity.');
  }
  return new Map(rows.map((row) => [row.user_id, row.password_hash]));
}

async function validateRoles(client) {
  const { rows } = await client.query('SELECT role_code, category FROM sis_role ORDER BY role_code');
  const expected = new Map(populations.map(([role, category]) => [role, category]));
  assertSeed(rows.length === expected.size && rows.every((row) => expected.get(row.role_code) === row.category),
    'SIS role definitions differ from the reviewed Expo population.');
}

async function seedAccounts(client, writer, accounts, existing, hashes) {
  const locked = await existingAccounts(client, accounts, true);
  assertSeed(locked.size === existing.size && [...locked].every(([id, hash]) => existing.get(id) === hash),
    'Expo identities changed during preflight. Rerun to validate the current state.');
  const { rows: assignments } = await client.query(
    'SELECT user_id, role_code FROM sis_user_role WHERE user_id = ANY($1::varchar[])',
    [[...locked.keys()]]
  );
  const roles = new Map(accounts.map((account) => [account.sisId, account.roles[0]]));
  assertSeed(assignments.length === locked.size && assignments.every(
    ({ user_id, role_code }) => roles.get(user_id) === role_code
  ), 'Existing Expo identities have unexpected SIS roles.');

  await writer.ensure('sis_user', ['user_id'], accounts.map((account) => ({
    user_id: account.sisId, email: account.email, first_name: account.firstName,
    last_name: account.lastName, password_hash: hashes.get(account.sisId), account_status: 'active',
  })));
  await writer.ensure('sis_user_role', ['user_id', 'role_code'], accounts.map((account) => ({
    user_id: account.sisId, role_code: account.roles[0],
  })));
}

async function main() {
  require('dotenv').config({ quiet: true });
  const [mode, ...extra] = process.argv.slice(2);
  assertSeed(['--dry-run', '--apply'].includes(mode) && !extra.length,
    'Usage: npm run seed:expo -- --dry-run or npm run seed:expo -- --apply');
  const dryRun = mode === '--dry-run';
  const database = process.env.EXPO_SEED_CONFIRM;
  assertSeed(database && database === database.trim(), 'Set EXPO_SEED_CONFIRM to the exact target database name.');
  const output = process.env.EXPO_SEED_OUTPUT ?? 'expo-2026';
  assertSeed(/^[a-zA-Z0-9_-]{1,60}$/.test(output), 'EXPO_SEED_OUTPUT must be a simple directory name.');
  const directory = join(__dirname, '..', '.expo-private', output);
  const roots = {
    member: decodeKey(process.env.EXPO_SEED_MEMBER_KEY, 'EXPO_SEED_MEMBER_KEY'),
    operator: decodeKey(process.env.EXPO_SEED_OPERATOR_KEY, 'EXPO_SEED_OPERATOR_KEY'),
  };
  assertSeed(!roots.member.equals(roots.operator), 'Use independent member and operator keys.');

  const client = await getPool().connect();
  let transaction = false;
  let committed = false;
  let files;
  try {
    const { rows: [target] } = await client.query('SELECT current_database() AS name');
    assertSeed(target.name === database, 'The connected database differs from EXPO_SEED_CONFIRM.');
    await client.query('SET search_path = public, pg_catalog');
    await validateRoles(client);
    const accounts = identities().map((identity) => ({
      ...identity, password: passwordFor(identity, roots), academic: null,
    }));
    assertSeed(new Set(accounts.map((account) => account.password)).size === accounts.length,
      'Expo password uniqueness check failed.');
    const existing = await existingAccounts(client, accounts);
    const hashes = new Map();
    // Keep the costly password work outside the write transaction, with bounded workers.
    let position = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (position < accounts.length) {
        const account = accounts[position];
        position += 1;
        const hash = existing.get(account.sisId);
        if (hash) {
          assertSeed(await bcrypt.compare(account.password, hash),
            'An existing Expo identity has a different credential. Restore the original seed keys or resolve the collision.');
        }
        hashes.set(account.sisId, hash || await bcrypt.hash(account.password, hashRounds));
      }
    }));

    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    transaction = true;
    await client.query("SET LOCAL lock_timeout = '5s'");
    const { rows: [{ locked }] } = await client.query(
      'SELECT pg_try_advisory_xact_lock(1678020264, 1) AS locked'
    );
    assertSeed(locked, 'An Expo seed is already running for this database.');
    await validateRoles(client);
    const writer = createWriter(client);
    const references = await readReference(client, writer);
    await seedAccounts(client, writer, accounts, existing, hashes);
    const academic = await seedAcademics(client, writer, references, accounts);
    files = await prepareManifests(directory, database, roots, accounts, dryRun);
    await client.query(dryRun ? 'ROLLBACK' : 'COMMIT');
    transaction = false;
    committed = !dryRun;
    await files.publish();

    const period = periods[currentPeriod];
    console.log(JSON.stringify({
      mode: dryRun ? 'dry-run (rolled back)' : 'applied',
      database, period: period.term + ' ' + period.year,
      population: Object.fromEntries(populations.map(([role, , , trial, background]) => [role, { trial, background }])),
      publicReservations: accounts.filter((account) => account.publicReservationEligible).length,
      academic, inserted: writer.counts,
      verification: 'identity ownership, role definitions, manifest consistency and academic integrity passed',
      ...(dryRun ? {} : { manifests: '.expo-private/' + output + '/' }),
    }, null, 2));
  } catch (error) {
    if (transaction) await client.query('ROLLBACK').catch(() => {});
    if (committed) {
      throw new SeedError('Database committed. Manifest publication failed. Rerun --apply with the same keys and output directory.');
    }
    throw error;
  } finally {
    await files?.discard();
    client.release();
  }
}

main().catch((error) => {
  if (error instanceof SeedError) console.error('Expo seed: ' + error.message);
  else console.error('Expo seed failed (' + (error.code || error.name) + '). Check SIS schema, database permissions and configuration.');
  process.exitCode = 1;
}).finally(closePool);
