import pg from 'pg';
import { connectionSettings, DatabaseConfigurationError } from '../src/database-config.js';
import { closeDatabase, query, withTransaction } from '../src/database.js';

const identityQuery = `
  SELECT current_database() AS database,
         current_setting('server_version') AS version,
         current_setting('statement_timeout') AS statement_timeout,
         current_user = 'farmdesk_app' AS runtime_role,
         EXISTS (SELECT FROM pg_roles WHERE rolname = 'farmdesk_app') AS runtime_role_exists,
         r.rolsuper AS superuser, r.rolcreaterole AS create_role,
         r.rolcreatedb AS create_database, r.rolbypassrls AS bypass_rls,
         pg_has_role(d.datdba, 'MEMBER') AS database_owner_or_member,
         has_database_privilege(current_database(), 'CREATE') AS database_create,
         has_database_privilege(current_database(), 'TEMPORARY') AS database_temporary,
         has_schema_privilege('public', 'CREATE') AS public_schema_create,
         has_schema_privilege('public', 'USAGE') AS public_schema_usage,
         EXISTS (
           SELECT FROM pg_roles elevated
           WHERE (elevated.rolsuper OR elevated.rolcreaterole OR elevated.rolcreatedb
                  OR elevated.rolbypassrls OR elevated.rolname = 'neon_superuser')
             AND pg_has_role(elevated.oid, 'MEMBER')
         ) AS elevated_role_or_membership,
         EXISTS (
           SELECT FROM pg_namespace AS n
           WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
             AND has_schema_privilege(n.oid, 'CREATE')
         ) AS application_schema_create
  FROM pg_roles AS r
  JOIN pg_database AS d ON d.datname = current_database()
  WHERE r.rolname = current_user
`;

async function inspect(runQuery, settings, label) {
  const { rows: [identity] } = await runQuery(identityQuery);
  if (identity.database !== settings.database) throw new Error('Database identity mismatch.');
  console.log(label + ' verified TLS: ' + JSON.stringify(identity));
}

async function verifyTransactions() {
  const marker = 'farmdesk-milestone-4';
  await withTransaction(async (transactionQuery) => {
    const { rows: [first] } = await transactionQuery(
      "SELECT pg_backend_pid() AS pid, set_config('farmdesk.verification', $1, true) AS marker",
      [marker],
    );
    const { rows: [second] } = await transactionQuery(
      "SELECT pg_backend_pid() AS pid, current_setting('farmdesk.verification') AS marker",
    );
    if (first.pid !== second.pid || second.marker !== marker) throw new Error('Transaction verification failed.');
  });

  const expected = new Error('Intentional verification rollback');
  try {
    await withTransaction(async (transactionQuery) => {
      await transactionQuery("SELECT set_config('farmdesk.verification', $1, true)", [marker]);
      throw expected;
    });
    throw new Error('Expected rollback.');
  } catch (error) {
    if (error !== expected) throw error;
  }
  const { rows: [result] } = await query(
    "SELECT current_setting('farmdesk.verification', true) IS DISTINCT FROM $1 AS released",
    [marker],
  );
  if (!result.released) throw new Error('Transaction state leaked.');
  console.log('Parameterized query, transaction commit and rollback, and subsequent checkout succeeded.');
}

const action = process.argv[2];
let client;
try {
  if (action === '--direct') {
    const direct = connectionSettings(true);
    const runtime = connectionSettings();
    if (runtime.database !== direct.database || runtime.endpoint !== direct.endpoint) {
      throw new DatabaseConfigurationError('Pooled and direct URLs point to different targets.');
    }
    client = new pg.Client(direct.config);
    client.on('error', () => console.error('Unexpected direct database connection error.'));
    await client.connect();
    await client.query("SELECT set_config('statement_timeout', $1, false)", [String(direct.statementTimeout)]);
    await inspect(client.query.bind(client), direct, 'Direct');
  } else if (!action || action === '--transactions') {
    await inspect(query, connectionSettings(), 'Pooled');
    if (action === '--transactions') await verifyTransactions();
  } else {
    throw new DatabaseConfigurationError('Use db:check, db:check -- --direct, or db:check -- --transactions.');
  }
} catch (error) {
  const code = typeof error.code === 'string' && /^(?:E[A-Z0-9_]{2,35}|[0-9A-Z]{5})$/.test(error.code)
    ? ' (' + error.code + ')'
    : '';
  console.error(error instanceof DatabaseConfigurationError ? error.message : 'Database verification failed' + code + '.');
  process.exitCode = 1;
} finally {
  try {
    if (client) await client.end();
    await closeDatabase();
  } catch {
    console.error('Could not close the verification connection cleanly.');
    process.exitCode = 1;
  }
}
