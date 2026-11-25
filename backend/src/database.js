import pg from 'pg';
import { connectionSettings, poolSettings } from './database-config.js';

let pool;
let statementTimeout;
let closing = false;
let shutdown;

function getPool() {
  if (closing) throw new Error('Database pool is shutting down.');
  if (!pool) {
    const settings = connectionSettings();
    const runtimeRole = decodeURIComponent(new URL(settings.config.connectionString).username);
    if (runtimeRole !== 'farmdesk_app') throw new Error('Runtime database access requires farmdesk_app.');
    statementTimeout = settings.statementTimeout;
    pool = new pg.Pool({ ...settings.config, ...poolSettings() });
    pool.on('error', () => console.error('Unexpected idle database connection error.'));
  }
  return pool;
}

export function query(sql, values = []) {
  return withTransaction((transactionQuery) => transactionQuery(sql, values));
}

export async function withTransaction(operation) {
  const client = await getPool().connect();
  let connectionError;
  const onError = (error) => { connectionError = error; };
  client.on('error', onError);
  const transactionQuery = (sql, values = []) => {
    if (connectionError) throw connectionError;
    return client.query(sql, values);
  };

  let discard = false;
  try {
    // The Neon transaction pooler does not reliably carry startup settings.
    // This value is parsed as a bounded integer before constructing the SQL.
    await client.query(`
      BEGIN;
      SET LOCAL statement_timeout = ${statementTimeout};
      SET LOCAL farmdesk.organization_id = '';
      SET LOCAL farmdesk.user_id = '';
    `);
    const result = await operation(transactionQuery);
    const committed = await transactionQuery('COMMIT');
    if (committed.command !== 'COMMIT') throw new Error('Database transaction did not commit.');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.removeListener('error', onError);
    client.release(discard || Boolean(connectionError));
  }
}

export function closeDatabase() {
  closing = true;
  shutdown ??= pool ? pool.end() : Promise.resolve();
  return shutdown;
}
