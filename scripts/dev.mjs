import { fork, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { parseEnv } from 'node:util';
import { lanAddress } from './dev-lan.mjs';
import { createPreview, loadPreviewAssets } from './dev-preview.mjs';
import { checkCloudflared, cloudflared, tunnelEmail, watchTunnel } from './dev-tunnel.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const childScript = fileURLToPath(import.meta.url);
const mode = process.argv[2];

if (mode === '--vite-child') await startFrontend();
else if (mode === '--build-child') {
  const cancelBuild = () => process.exit(1);
  process.once('disconnect', cancelBuild);
  const { build } = await import('vite');
  await build({
    root: resolve(root, 'apps/mobile'),
    envDir: false,
    publicDir: false,
    build: { outDir: process.argv[3], sourcemap: false },
  });
  process.off('disconnect', cancelBuild);
  if (process.connected) process.disconnect();
} else await startDevelopment();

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

async function startDevelopment() {
  const lan = mode === '--lan';
  const tunnel = mode === '--tunnel';
  const controller = new AbortController();
  const { signal } = controller;
  const children = [];
  let preview;
  let temporaryDir;
  let failure;

  function stop(error) {
    if (signal.aborted) return;
    failure = error;
    preview?.disable();
    controller.abort();
  }

  function own(label, child, { transient = false, logs = true } = {}) {
    const entry = { child, done: false };
    children.push(entry);
    entry.exited = new Promise((resolve) => {
      child.once('exit', finish);
      child.once('error', () => {
        stop(new Error('[' + label + '] Process communication failed.'));
        if (!child.pid) finish(null);
      });
      function finish(code) {
        entry.done = true;
        if (!transient || code !== 0) stop(new Error('[' + label + '] Process stopped (exit ' + (code ?? 'unknown') + ').'));
        resolve(code);
      }
    });
    if (logs) {
      for (const [source, destination] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
        createInterface({ input: source }).on('line', (line) => destination.write('[' + label + '] ' + line + '\n'));
      }
    }
    return entry;
  }

  function waitFor(promise, label, timeout = 20_000) {
    return new Promise((resolve, reject) => {
      const deadline = setTimeout(() => finish(reject, new Error(label + ' timed out.')), timeout);
      const abort = () => finish(reject, signal.reason);
      function finish(complete, result) {
        clearTimeout(deadline);
        signal.removeEventListener('abort', abort);
        complete(result);
      }
      promise.then((result) => finish(resolve, result), (error) => finish(reject, error));
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
    });
  }

  function listening(child) {
    return new Promise((resolve) => child.on('message', (message) => {
      if (message === 'listening') resolve();
    }));
  }

  const interrupt = () => stop();
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  try {
    const backendPort = portNumber(process.env.FARMDESK_DEV_API_PORT ?? '3000');
    const frontendPort = portNumber(process.env.FARMDESK_DEV_WEB_PORT ?? '5173');
    if (backendPort === frontendPort) throw new Error('Use different ports for the API and frontend.');

    const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
      /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|COMSPEC)$/i.test(name)));
    const lanHost = lan ? await lanAddress(signal) : undefined;
    signal.throwIfAborted();
    const local = 'http://localhost:' + frontendPort;
    const lanUrl = lanHost ? 'http://' + lanHost + ':' + frontendPort : undefined;
    let origin = lanUrl ?? local;

    if (tunnel) {
      const release = await checkCloudflared(baseEnv, signal);
      console.log('[tunnel] cloudflared ' + release + ' supports --allowed-mail.');
      if (process.env.AUTH_ORIGIN) throw new Error('Unset AUTH_ORIGIN for dev:tunnel. The launcher configures the generated HTTPS origin.');
      const email = await tunnelEmail(await configuredTunnelEmail(), signal);
      temporaryDir = await mkdtemp(join(tmpdir(), 'farmhub-preview-'));
      const dist = join(temporaryDir, 'dist');
      const config = join(temporaryDir, 'cloudflared.yml');
      await writeFile(config, '{}\n');
      signal.throwIfAborted();
      const build = own('build', fork(childScript, ['--build-child', dist], {
        cwd: root, env: { ...baseEnv, NODE_ENV: 'production' }, execArgv: [], silent: true,
      }), { transient: true });
      await waitFor(build.exited, 'Mobile build', 90_000);
      const assets = await loadPreviewAssets(dist);
      signal.throwIfAborted();
      preview = createPreview(assets, backendPort);
      preview.server.on('error', (error) => stop(new Error('[preview] Could not listen on port ' + frontendPort + ' (' + error.code + ').')));
      await waitFor(new Promise((resolve) => preview.server.listen(frontendPort, '127.0.0.1', resolve)), 'Preview listener');
      const child = spawn(cloudflared, ['tunnel', '--config', config, '--no-autoupdate',
        '--metrics', '127.0.0.1:0', '--url', 'http://127.0.0.1:' + frontendPort, '--allowed-mail', email], {
        env: baseEnv, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
      });
      own('tunnel', child, { logs: false });
      console.log('[tunnel] Waiting for the email-protected Cloudflare connection.');
      origin = await waitFor(watchTunnel(child, signal, stop), 'Protected tunnel', 46_000);
    }

    if (process.env.AUTH_ORIGIN && process.env.AUTH_ORIGIN !== origin) {
      throw new Error('AUTH_ORIGIN must match ' + origin + ' for this startup mode.');
    }
    const backendEnv = { ...baseEnv, ...Object.fromEntries(Object.entries(process.env).filter(([name]) =>
      /^(DATABASE_URL|DB_POOL_(MIN|MAX)|DB_(IDLE|CONNECTION|STATEMENT)_TIMEOUT_MS|NODE_TLS_REJECT_UNAUTHORIZED)$/i.test(name))),
      NODE_ENV: 'development', PORT: String(backendPort), AUTH_ORIGIN: origin,
      FARMDESK_DEV_LAN: lan ? '1' : '0', FARMDESK_PREVIEW_HOST: tunnel ? new URL(origin).host : '',
    };
    const backend = own('backend', fork(resolve(root, 'backend/src/server.js'), [], {
      cwd: resolve(root, 'backend'), execArgv: ['--env-file-if-exists=.env'], env: backendEnv, silent: true,
    })).child;
    await waitFor(listening(backend), 'Backend listener');

    if (tunnel) {
      const host = new URL(origin).host;
      await probe(backendPort, host, '/api/v1/ready', signal);
      signal.throwIfAborted();
      preview.enable(origin);
      await probe(frontendPort, host, '/api/v1/health', signal);
    } else {
      const frontend = own('mobile', fork(childScript, ['--vite-child'], { cwd: root, execArgv: [], silent: true,
        env: { ...baseEnv, NODE_ENV: 'development', FARMDESK_API_TARGET: 'http://127.0.0.1:' + backendPort,
          FARMDESK_WEB_HOST: lanHost ?? '127.0.0.1', FARMDESK_WEB_PORT: String(frontendPort),
          FARMDESK_WEB_HOSTS: (lan ? [origin] : [local, 'http://127.0.0.1:' + frontendPort])
            .map((url) => new URL(url).host).join(','),
        },
      })).child;
      await waitFor(listening(frontend), 'Mobile listener');
      await probe(frontendPort, new URL(origin).host, '/api/v1/health', signal, lanHost);
    }
    console.log('[mobile] ' + (tunnel ? 'Protected HTTPS preview' : lan ? 'Private LAN development' : 'Local development'));
    console.log('[mobile] Frontend listener: ' + (lanHost ?? '127.0.0.1') + ':' + frontendPort);
    console.log('[mobile] Open ' + origin);
    if (tunnel) console.log('[tunnel] Cloudflare email PIN required, followed by FarmHub sign-in.');
    else console.log('[mobile] FarmHub sign-in required for protected routes.');
    console.log('[mobile] Press Ctrl+C to stop.');
    await new Promise((resolve) => {
      if (signal.aborted) resolve();
      else signal.addEventListener('abort', resolve, { once: true });
    });
  } catch (error) {
    if (!signal.aborted) stop(error);
  } finally {
    preview?.server.close();
    preview?.server.closeAllConnections();
    for (const { child, done } of children) {
      if (done) continue;
      if (child.connected) child.disconnect();
      else child.kill();
    }
    const deadline = setTimeout(() => {
      for (const { child, done } of children) if (!done) child.kill();
    }, 12_000);
    await Promise.all(children.map(({ exited }) => exited));
    clearTimeout(deadline);
    if (temporaryDir) {
      try {
        await rm(temporaryDir, { recursive: true, force: true, maxRetries: 3 });
      } catch {
        failure ??= new Error('Could not remove the temporary preview build.');
      }
    }
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
    if (failure) {
      console.error(failure.message);
      process.exitCode = 1;
    }
  }
}

async function configuredTunnelEmail() {
  if (process.env.FARMDESK_TUNNEL_EMAIL !== undefined) return process.env.FARMDESK_TUNNEL_EMAIL;
  try {
    return parseEnv(await readFile(resolve(root, '.env.local'), 'utf8')).FARMDESK_TUNNEL_EMAIL;
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('Could not read the root .env.local configuration.');
    return undefined;
  }
}

function probe(port, host, path, signal, address = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const req = request({
      host: address, port, path, headers: { host }, signal: AbortSignal.any([signal, AbortSignal.timeout(18_000)]),
    }, (response) => {
      response.resume();
      if (response.statusCode === 200) resolve();
      else reject(new Error(path + ' readiness check returned HTTP ' + response.statusCode + '.'));
    });
    req.on('error', () => reject(new Error(path + ' readiness check failed.')));
    req.end();
  });
}

function portNumber(value) {
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) throw new Error('Invalid development port.');
  return port;
}
