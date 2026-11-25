import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';
import { connectionSettings, DatabaseConfigurationError } from '../src/database-config.js';

const directory = new URL('../../database/migrations/', import.meta.url);
const lockId = '4257394503117021';

async function readMigrations() {
  const files = (await readdir(directory)).filter((file) => /\.sql$/i.test(file)).sort();
  return Promise.all(files.map(async (filename, index) => {
    const match = /^(\d{4})_[a-z0-9]+(?:_[a-z0-9]+)*\.sql$/.exec(filename);
    if (!match || Number(match[1]) !== index + 1) {
      throw new DatabaseConfigurationError('Migration filenames must use consecutive versions starting at 0001.');
    }
    const bytes = await readFile(new URL(filename, directory));
    return {
      version: match[1],
      filename,
      checksum: createHash('sha256').update(bytes).digest('hex'),
      sql: bytes.toString('utf8'),
    };
  }));
}

async function transaction(client, operation) {
  await client.query('BEGIN');
  try {
    const result = await operation();
    if ((await client.query('COMMIT')).command !== 'COMMIT') {
      throw new Error('Migration transaction did not commit.');
    }
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

async function getPending(client, migrations) {
  const present = (await client.query("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present")).rows[0].present;
  const applied = present
    ? (await client.query('SELECT version, filename, checksum FROM public.schema_migrations ORDER BY version')).rows
    : [];

  for (const [index, row] of applied.entries()) {
    const file = migrations[index];
    if (!file || row.version !== file.version || row.filename !== file.filename || row.checksum !== file.checksum) {
      throw new DatabaseConfigurationError('Migration history differs from the checked-in files. Review before continuing.');
    }
  }
  return { present, applied: applied.length, pending: migrations.slice(applied.length) };
}

async function run(action) {
  if (!['status', 'migrate'].includes(action)) throw new DatabaseConfigurationError('Use status or migrate.');
  const migrations = await readMigrations();
  const direct = connectionSettings(true);
  if (action === 'migrate') {
    const runtime = connectionSettings();
    const expected = process.env.DB_MIGRATION_DATABASE;
    const hostname = process.env.DB_MIGRATION_ENDPOINT;
    if (!expected || expected !== direct.database || expected !== runtime.database
        || hostname !== direct.hostname || direct.endpoint !== runtime.endpoint) {
      throw new DatabaseConfigurationError('Confirm the Neon development target and set DB_MIGRATION_DATABASE and DB_MIGRATION_ENDPOINT before migrating.');
    }
  }

  const client = new pg.Client(direct.config);
  client.on('error', () => console.error('Unexpected direct database connection error.'));
  let locked = false;
  await client.connect().catch(async (error) => {
    await client.end().catch(() => {});
    throw error;
  });
  try {
    await client.query("SELECT set_config('statement_timeout', $1, false)", [String(direct.statementTimeout)]);
    if (action === 'status') {
      const { present, applied, pending } = await getPending(client, migrations);
      console.log('Tracking initialized: ' + (present ? 'yes' : 'no'));
      console.log('Applied: ' + applied + ', pending: ' + pending.length);
      for (const file of pending) console.log(file.filename);
      return;
    }

    const identity = await client.query('SELECT current_database() AS database, current_user AS role');
    if (identity.rows[0].database !== process.env.DB_MIGRATION_DATABASE || identity.rows[0].role === 'farmdesk_app') {
      throw new DatabaseConfigurationError('Connected database or migration role is unsuitable.');
    }
    locked = (await client.query('SELECT pg_try_advisory_lock($1::bigint) AS locked', [lockId])).rows[0].locked;
    if (!locked) throw new DatabaseConfigurationError('Another migration session holds the lock.');

    const { present, pending } = await getPending(client, migrations);
    if (!present) {
      await transaction(client, () => client.query(`
        CREATE TABLE public.schema_migrations (
          version text PRIMARY KEY,
          filename text NOT NULL UNIQUE,
          checksum text NOT NULL,
          applied_at timestamptz NOT NULL DEFAULT current_timestamp
        )
      `));
      console.log('Migration tracking initialized.');
    }

    for (const file of pending) {
      await transaction(client, async () => {
        await client.query(file.sql);
        await client.query(
          'INSERT INTO public.schema_migrations (version, filename, checksum) VALUES ($1, $2, $3)',
          [file.version, file.filename, file.checksum],
        );
      });
      console.log('Applied ' + file.filename);
    }
    console.log('Applied ' + pending.length + ' pending migration(s).');
  } finally {
    try {
      if (locked) await client.query('SELECT pg_advisory_unlock($1::bigint)', [lockId]);
    } finally {
      await client.end();
    }
  }
}

try {
  await run(process.argv[2]);
} catch (error) {
  console.error(error instanceof DatabaseConfigurationError ? error.message : 'Migration command failed.');
  process.exitCode = 1;
}
