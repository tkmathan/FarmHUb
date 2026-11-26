import { fork } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { isPrivateDevelopmentAddress } from '../backend/src/auth/request-security.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const childScript = fileURLToPath(import.meta.url);

if (process.argv[2] === '--vite-child') await startFrontend();
else startDevelopment();

async function startFrontend() {
  const { createServer } = await import('vite');
  const { FARMDESK_WEB_HOST: host, FARMDESK_WEB_PORT: port, FARMDESK_WEB_HOSTS: hosts } = process.env;
  const allowed = new Set(hosts.split(','));
  const mobile = resolve(root, 'apps/mobile');
  const server = await createServer({
    root: mobile,
    envDir: false,
    server: {
      host,
      port: Number(port),
      strictPort: true,
      fs: { allow: [mobile, resolve(root, 'node_modules')] },
    },
    plugins: [{
      name: 'farmhub-development-hosts',
      configureServer(vite) {
        vite.middlewares.use((request, response, next) => {
          if (allowed.has(request.headers.host)) return next();
          response.writeHead(403).end('Untrusted development host');
        });
      },
    }],
  });
  let closing = false;
  async function stop() {
    if (closing) return;
    closing = true;
    await server.close();
    if (process.connected) process.disconnect();
  }
  process.on('disconnect', stop);
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  await server.listen();
  process.send?.('listening');
}

function startDevelopment() {
  const lan = process.argv[2] === '--lan';
  const backendPort = portNumber(process.env.FARMDESK_DEV_API_PORT ?? '3000');
  const frontendPort = portNumber(process.env.FARMDESK_DEV_WEB_PORT ?? '5173');
  if (backendPort === frontendPort) throw new Error('Use different ports for the API and frontend.');

  const local = 'http://localhost:' + frontendPort;
  const addresses = [...new Set(Object.values(networkInterfaces()).flat()
    .filter((entry) => !entry.internal && isPrivateDevelopmentAddress(entry.address))
    .map((entry) => entry.address))];
  const lanHost = process.env.FARMDESK_LAN_HOST ?? (addresses.length === 1 ? addresses[0] : undefined);
  if (lan && (!lanHost || !addresses.includes(lanHost))) {
    throw new Error('Set FARMDESK_LAN_HOST to a private IPv4 address on your Wi-Fi adapter. Available: ' +
      (addresses.join(', ') || 'none'));
  }
  const lanUrl = lan ? 'http://' + lanHost + ':' + frontendPort : undefined;
  const origin = lanUrl ?? local;
  if (process.env.AUTH_ORIGIN && process.env.AUTH_ORIGIN !== origin) {
    throw new Error('AUTH_ORIGIN must match ' + origin + ' for this startup mode.');
  }

  const frontendEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|COMSPEC)$/i.test(name)));
  const backendEnv = { ...frontendEnv, ...Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    /^(DATABASE_URL|DB_POOL_(MIN|MAX)|DB_(IDLE|CONNECTION|STATEMENT)_TIMEOUT_MS|NODE_TLS_REJECT_UNAUTHORIZED)$/i.test(name))),
    NODE_ENV: 'development', PORT: String(backendPort), AUTH_ORIGIN: origin, FARMDESK_DEV_LAN: lan ? '1' : '0' };
  Object.assign(frontendEnv, {
    NODE_ENV: 'development',
    FARMDESK_API_TARGET: 'http://127.0.0.1:' + backendPort,
    FARMDESK_WEB_HOST: lan ? '0.0.0.0' : '127.0.0.1',
    FARMDESK_WEB_PORT: String(frontendPort),
    FARMDESK_WEB_HOSTS: [local, lanUrl].filter(Boolean).map((url) => new URL(url).host).join(','),
  });

  const backend = fork(resolve(root, 'backend/src/server.js'), [], {
    cwd: resolve(root, 'backend'), execArgv: ['--env-file-if-exists=.env'], env: backendEnv, silent: true,
  });
  const frontend = fork(childScript, ['--vite-child'], {cwd: root, env: frontendEnv, silent: true});
  let stopping = false;
  let exited = 0;
  let deadline;
  function stop(code = 0) {
    if (stopping) return;
    stopping = true;
    process.exitCode = code;
    for (const child of [frontend, backend]) if (child.connected) child.disconnect();
    deadline = setTimeout(() => {
      for (const child of [frontend, backend]) if (child.exitCode === null && child.signalCode === null) child.kill();
    }, 12_000);
    deadline.unref();
  }
  for (const [label, child] of [['backend',backend],['mobile',frontend]]) {
    for (const [source, destination] of [[child.stdout,process.stdout],[child.stderr,process.stderr]]) {
      createInterface({input: source}).on('line', (line) => destination.write('[' + label + '] ' + line + '\n'));
    }
    child.on('error', () => { console.error('[' + label + '] Startup failed.'); stop(1); });
    child.on('close', (code) => {
      if (!stopping) stop(code ?? 1);
      if (++exited === 2) clearTimeout(deadline);
    });
  }
  frontend.on('message', (message) => {
    if (message !== 'listening' || stopping) return;
    console.log('[mobile] Local: ' + local);
    if (lanUrl) console.log('[mobile] LAN (private Wi-Fi only): ' + lanUrl);
    console.log('[backend] Trusted link origin: ' + origin);
  });
  process.on('SIGINT', () => stop());
  process.on('SIGTERM', () => stop());
}

function portNumber(value) {
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) throw new Error('Invalid development port.');
  return port;
}
