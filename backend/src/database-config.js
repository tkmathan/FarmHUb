export class DatabaseConfigurationError extends Error {}

const positiveInteger = (name, fallback, minimum = 1) => {
  const value = process.env[name] ?? String(fallback);
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < minimum || number > 2_147_483_647) {
    throw new DatabaseConfigurationError(name + ' must be an integer in the supported range.');
  }
  return number;
};

export function connectionSettings(direct = false) {
  const key = direct ? 'DATABASE_URL_DIRECT' : 'DATABASE_URL';
  try {
    const url = new URL(process.env[key]);
    const database = decodeURIComponent(url.pathname.slice(1));
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname.endsWith('.neon.tech')
        || !url.username || !url.password || !database || database.includes('/') || url.hash
        || url.hostname.includes('-pooler.') === direct || process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
      throw new Error();
    }
    const options = [...url.searchParams.keys()];
    if (new Set(options).size !== options.length
        || options.some((option) => !['sslmode', 'channel_binding', 'sslnegotiation'].includes(option))
        || !['require', 'verify-full'].includes(url.searchParams.get('sslmode'))
        || ![null, 'require', 'prefer'].includes(url.searchParams.get('channel_binding'))
        || ![null, 'postgres', 'direct'].includes(url.searchParams.get('sslnegotiation'))) {
      throw new Error();
    }
    // Keep certificate and hostname verification explicit across pg versions.
    url.searchParams.set('sslmode', 'verify-full');
    return {
      database,
      hostname: url.hostname,
      statementTimeout: positiveInteger('DB_STATEMENT_TIMEOUT_MS', 10_000),
      endpoint: url.hostname.replace('-pooler.', '.') + ':' + (url.port || '5432'),
      config: {
        connectionString: url.href,
        enableChannelBinding: url.searchParams.has('channel_binding'),
        connectionTimeoutMillis: positiveInteger('DB_CONNECTION_TIMEOUT_MS', 15_000),
      },
    };
  } catch (error) {
    if (error instanceof DatabaseConfigurationError) throw error;
    throw new DatabaseConfigurationError(key + ' must be a valid ' + (direct ? 'direct' : 'pooled') + ' Neon URL with verified TLS.');
  }
}

export function poolSettings() {
  const max = positiveInteger('DB_POOL_MAX', 5);
  const min = positiveInteger('DB_POOL_MIN', 0, 0);
  if (min > max) throw new DatabaseConfigurationError('DB_POOL_MIN cannot exceed DB_POOL_MAX.');
  return { max, min, idleTimeoutMillis: positiveInteger('DB_IDLE_TIMEOUT_MS', 30_000) };
}
