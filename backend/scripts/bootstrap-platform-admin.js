import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import pg from 'pg';
import { connectionSettings } from '../src/database-config.js';
import { normalizeMobile } from '../src/auth/credentials.js';
import { hashPassword, validPassword } from '../src/auth/password.js';

class BootstrapInputError extends Error {}

async function promptForAdmin() {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.argv.length !== 2) {
    throw new BootstrapInputError('Use an interactive terminal with no arguments.');
  }
  let secret = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!secret) process.stdout.write(chunk);
      done();
    },
  });
  const terminal = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  const abort = new AbortController();
  terminal.once('close', () => abort.abort());
  async function ask(prompt, hidden = false) {
    secret = hidden;
    process.stdout.write(prompt);
    const [value] = await once(terminal, 'line', { signal: abort.signal });
    if (hidden) process.stdout.write('\n');
    return value;
  }
  try {
    const mobile = normalizeMobile(await ask('Platform administrator mobile number: '));
    if (!mobile) throw new BootstrapInputError('Enter a valid mobile number.');
    const password = await ask('New password (hidden): ', true);
    if (!validPassword(password)) throw new BootstrapInputError('Use a password with 15 to 128 characters.');
    const confirmation = await ask('Repeat password (hidden): ', true);
    if (password !== confirmation) throw new BootstrapInputError('The two password entries did not match.');
    if (await ask('Type BOOTSTRAP to confirm first platform administrator creation: ') !== 'BOOTSTRAP') {
      throw new BootstrapInputError('Bootstrap cancelled.');
    }
    return { mobile, hash: await hashPassword(password) };
  } finally {
    terminal.close();
  }
}

let client;
try {
  const target = connectionSettings(true);
  if (process.env.DB_MIGRATION_DATABASE !== target.database || process.env.DB_MIGRATION_ENDPOINT !== target.hostname) {
    throw new Error('Confirm the database and direct endpoint first.');
  }
  client = new pg.Client(target.config);
  client.on('error', () => console.error('The bootstrap database connection was interrupted.'));
  await client.connect();
  const { rows: [identity] } = await client.query('SELECT current_database() AS database, current_user AS role');
  if (identity.database !== target.database || identity.role === 'farmdesk_app') throw new Error('Invalid operator target.');

  const { mobile, hash } = await promptForAdmin();
  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock(624293100251)');
    const { rows: [state] } = await client.query('SELECT EXISTS(SELECT 1 FROM farmdesk.platform_admins) AS initialized');
    if (state.initialized) throw new BootstrapInputError('Platform administration has already been bootstrapped.');
    const { rows: [admin] } = await client.query(
      'INSERT INTO farmdesk.users (mobile_number,password_hash) VALUES ($1,$2) RETURNING id', [mobile, hash],
    );
    await client.query('INSERT INTO farmdesk.platform_admins (user_id) VALUES ($1)', [admin.id]);
    await client.query("INSERT INTO farmdesk.auth_events (event_type,subject_user_id) VALUES ('platform_admin_granted',$1)", [admin.id]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
  console.log('First platform administrator created and audited.');
} catch (error) {
  console.error(error instanceof BootstrapInputError
    ? 'Bootstrap stopped. ' + error.message
    : 'Bootstrap stopped. Check the confirmed target and operator privileges.');
  process.exitCode = 1;
} finally {
  if (client) await client.end().catch(() => { process.exitCode = 1; });
}
