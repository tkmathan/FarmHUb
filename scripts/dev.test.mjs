import assert from 'node:assert/strict';
import { once, EventEmitter } from 'node:events';
import { fork, spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { selectLanAddress } from './dev-lan.mjs';
import { createPreview, loadPreviewAssets } from './dev-preview.mjs';
import { checkCloudflared, tunnelEmail, validateEmail, validateTunnelOrigin, watchTunnel } from './dev-tunnel.mjs';

const wifi = { name: 'Wi-Fi', address: '192.168.1.8', up: true, physical: true, type: 'Wireless80211' };
const ethernet = { ...wifi, name: 'Ethernet', address: '172.20.1.6', type: 'Ethernet' };
const second = { ...wifi, name: 'Second Wi-Fi', address: '10.0.1.8' };
const virtual = ['WSL', 'Hyper-V', 'Docker', 'VirtualBox', 'VMware'].map((name) =>
  ({ ...ethernet, name, physical: false }));
const vpn = { ...ethernet, description: 'VPN adapter' };

test('LAN prefers physical Wi-Fi to Ethernet and excludes virtual, VPN and down adapters', async () => {
  for (const adapter of [...virtual, vpn, { ...second, up: false }]) {
    assert.equal(await selectLanAddress([wifi, adapter, ethernet]), wifi.address);
    await assert.rejects(selectLanAddress([adapter]), /No active physical/);
  }
  assert.equal(await selectLanAddress([wifi]), wifi.address);
  assert.equal(await selectLanAddress([ethernet]), ethernet.address);
});

test('LAN ambiguity requires selection or a validated override', async () => {
  await assert.rejects(selectLanAddress([wifi, second]), /FARMDESK_LAN_HOST/);
  assert.equal(await selectLanAddress([wifi, second], { choose(options) {
    assert.match(options[1], /Second Wi-Fi \(10\.0\.1\.8\)/);
    return '2';
  } }), second.address);
  assert.equal(await selectLanAddress([wifi, ethernet], { override: ethernet.address }), ethernet.address);
  await assert.rejects(selectLanAddress([wifi, vpn], { override: vpn.address }), /eligible/);
  await assert.rejects(selectLanAddress([wifi], { override: '169.254.1.2' }), /eligible/);
  await assert.rejects(selectLanAddress(null, { fallback: [wifi.address] }), /unavailable/);
  await assert.rejects(selectLanAddress(null, { fallback: [wifi.address], override: second.address }), /eligible/);
  assert.equal(await selectLanAddress(null, { fallback: [wifi.address], override: wifi.address }), wifi.address);
});

test('tunnel executable probes and explicit email fail closed', async () => {
  const signal = new AbortController().signal;
  await assert.rejects(checkCloudflared({}, signal, async () => {
    throw Object.assign(new Error(), { code: 'ENOENT' });
  }), /not found/);
  const fake = async (_binary, args) => ({
    stdout: args[0] === '--version' ? 'cloudflared version 2026.11.2' : '', stderr: '',
  });
  await assert.rejects(checkCloudflared({}, signal, fake), /does not advertise/);
  await assert.rejects(checkCloudflared({}, signal, async (_binary, args) => ({
    stdout: args[0] === '--version' ? 'cloudflared version 2026.10.6' : ' --allowed-mail value',
    stderr: '',
  })), /security fix/);
  assert.equal(await checkCloudflared({}, signal, async (binary, args) =>
    args[0] === 'tunnel' ? { stdout: '  --allowed-mail value', stderr: '' } : fake(binary, args)), '2026.11.2');
  for (const email of ['', 'no-at', '*@example.test', 'a@example.test,b@example.test', 'a@example.test\n']) {
    await assert.rejects(tunnelEmail(email, signal), /one valid email/);
  }
  assert.equal(validateEmail('tester+android@example.test'), 'tester+android@example.test');
});

const origin = 'https://example-test.trycloudflare.com';
test('only exact canonical HTTPS Quick Tunnel origins are accepted', () => {
  assert.equal(validateTunnelOrigin(origin), origin);
  for (const invalid of [origin + '/', origin + ':443', origin + '.example.test', 'http://example-test.trycloudflare.com',
    'https://trycloudflare.com', 'https://a.b.trycloudflare.com', 'https://user@example-test.trycloudflare.com']) {
    assert.throws(() => validateTunnelOrigin(invalid), /invalid/);
  }
});

function tunnelOutput() {
  return Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
}

test('tunnel requires a protected banner and registered connection, then rejects conflicting output', async () => {
  const child = tunnelOutput();
  const controller = new AbortController();
  let failure;
  const ready = watchTunnel(child, controller.signal, (error) => { failure = error; });
  child.stderr.write('INF | Your protected quick Tunnel has been created! |\n');
  child.stderr.write('INF | ' + origin + ' |\n');
  child.stderr.write('INF Registered tunnel connection\n');
  assert.equal(await ready, origin);
  child.stderr.write('INF | https://other.trycloudflare.com |\n');
  assert.match(failure.message, /conflicting/);
  child.emit('close');
});

test('tunnel rejects public announcements, malformed URLs, timeout and abort', async () => {
  for (const [lines, expected] of [
    ['INF | Your quick Tunnel has been created! |\n', /public tunnel/],
    ['INF | Your protected quick Tunnel has been created! |\nINF | https://wrong.example.test |\n', /invalid/],
    ['', /Timed out/],
  ]) {
    const child = tunnelOutput();
    const controller = new AbortController();
    const ready = watchTunnel(child, controller.signal, () => {}, 20);
    child.stderr.write(lines);
    await assert.rejects(ready, expected);
    child.emit('close');
  }
  const child = tunnelOutput();
  const controller = new AbortController();
  const ready = watchTunnel(child, controller.signal, () => {});
  controller.abort();
  await assert.rejects(ready, { name: 'AbortError' });
  child.emit('close');
  const exited = tunnelOutput();
  const starting = watchTunnel(exited, new AbortController().signal, () => {});
  exited.emit('close');
  await assert.rejects(starting, /stopped before/);
});

test('the standalone preview build emits loadable production assets and reports build errors', async (t) => {
  const dist = await mkdtemp(join(tmpdir(), 'farmhub-build-test-'));
  t.after(() => rm(dist, { recursive: true, force: true }));
  const output = join(dist, 'output');
  async function build(path) {
    const child = fork('scripts/dev.mjs', ['--build-child', path], {
      execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    const [code] = await once(child, 'exit');
    return code;
  }
  assert.equal(await build(output), 0);
  assert.ok((await loadPreviewAssets(output)).size > 1);
  const invalid = join(dist, 'file');
  await writeFile(invalid, 'A file cannot be a directory');
  assert.equal(await build(join(invalid, 'output')), 1);
});

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

function get(port, path, options = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, ...options, headers: {
      host: new URL(origin).host, ...options.headers,
    } }, (result) => {
      result.resume();
      result.on('end', () => resolve(result));
    });
    req.on('error', reject);
    req.end(options.body);
  });
}

test('preview stays closed until enabled and securely serves the existing API and build assets', async (t) => {
  process.env.AUTH_ORIGIN = origin;
  process.env.FARMDESK_PREVIEW_HOST = new URL(origin).host;
  const { default: app } = await import('../backend/src/app.js');
  const upstream = createServer(app);
  const backendPort = await listen(upstream);
  t.after(() => upstream.close());

  const dist = await mkdtemp(join(tmpdir(), 'farmhub-preview-test-'));
  t.after(() => rm(dist, { recursive: true, force: true }));
  await mkdir(join(dist, 'assets'));
  await writeFile(join(dist, 'index.html'), '<!doctype html>');
  for (const file of ['index-abcdefgh.js', 'index-abcdefgh.js.map', 'source.jsx', 'config.json']) {
    await writeFile(join(dist, 'assets', file), 'fixture');
  }

  const preview = createPreview(await loadPreviewAssets(dist), backendPort);
  const port = await listen(preview.server);
  t.after(() => preview.server.close());
  assert.equal((await get(port, '/api/v1/auth/csrf')).statusCode, 503);
  preview.enable(origin);
  assert.equal((await get(port, '/', { headers: { host: 'wrong.example' } })).statusCode, 403);
  assert.equal((await get(backendPort, '/api/v1/health', { headers: { host: 'localhost' } })).statusCode, 403);
  const index = await get(port, '/');
  assert.equal(index.statusCode, 200);
  assert.equal(index.headers['cache-control'], 'no-store');
  assert.match((await get(port, '/assets/index-abcdefgh.js')).headers['cache-control'], /immutable/);
  for (const path of ['/src/main.jsx', '/@vite/client', '/@fs/a', '/.env', '/.git/config',
    '/database/migrations/0001.sql', '/assets/index-abcdefgh.js.map', '/assets/../.env',
    '/assets/%2e%2e/.env', '/assets/source.jsx', '/assets/config.json']) {
    assert.equal((await get(port, path)).statusCode, 404, path);
  }
  for (const path of ['/api/v1/auth/me', '/api/v1/platform/overview', '/api/v1/organizations']) {
    const denied = await get(port, path, { headers: { 'x-forwarded-host': 'wrong.example',
      'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.1', 'cf-connecting-ip': '203.0.113.1' } });
    assert.equal(denied.statusCode, 401);
    assert.equal(denied.headers['cache-control'], 'no-store');
  }
  const csrf = await get(port, '/api/v1/auth/csrf', { headers: { origin } });
  assert.equal(csrf.statusCode, 200);
  assert.equal(csrf.headers['cache-control'], 'no-store');
  const [cookie] = csrf.headers['set-cookie'];
  assert.match(cookie, /^__Host-farmdesk_csrf=/);
  assert.match(cookie, /; Secure/);
  assert.match(cookie, /; HttpOnly/);
  assert.match(cookie, /; SameSite=Lax/);
  assert.doesNotMatch(cookie, /; Domain=/i);
  const token = cookie.split(';')[0].split('=')[1];
  for (const [requestOrigin, submitted] of [['https://wrong.example', token], [origin, undefined], [origin, 'invalid']]) {
    const denied = await get(port, '/api/v1/auth/login', { method: 'POST', headers: {
      origin: requestOrigin, cookie, 'content-type': 'application/json', 'content-length': '2',
      'x-forwarded-host': new URL(origin).host,
      ...(submitted === undefined ? {} : { 'x-csrf-token': submitted }),
    }, body: '{}' });
    assert.equal(denied.statusCode, 403);
  }
  preview.disable();
  assert.equal((await get(port, '/')).statusCode, 503);
});

test('preview forwards only the required request headers and FarmHub cookies', async (t) => {
  let seen;
  const upstream = createServer((req, res) => {
    seen = req.headers;
    res.end();
  });
  const backendPort = await listen(upstream);
  t.after(() => upstream.close());
  const preview = createPreview(new Map(), backendPort);
  const port = await listen(preview.server);
  t.after(() => preview.server.close());
  preview.enable(origin);
  await get(port, '/api/v1/health', { headers: {
    origin, cookie: 'edge_cookie=fixture; __Host-farmdesk_session=fixture',
    authorization: 'Bearer fixture', 'x-forwarded-for': '203.0.113.1',
    'x-forwarded-host': 'other.example', 'x-forwarded-proto': 'https', 'cf-connecting-ip': '203.0.113.2',
  } });
  assert.equal(seen.host, new URL(origin).host);
  assert.equal(seen.origin, origin);
  assert.equal(seen.cookie, '__Host-farmdesk_session=fixture');
  for (const header of ['authorization', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'cf-connecting-ip']) {
    assert.equal(seen[header], undefined);
  }
});

test('an occupied frontend port preserves the existing listener and cleans up the owned API', { timeout: 20_000 }, async (t) => {
  const occupied = createServer((_req, res) => res.end('Owned by test'));
  const frontendPort = await listen(occupied);
  t.after(() => occupied.close());
  const reservation = createServer();
  const backendPort = await listen(reservation);
  await new Promise((resolve) => reservation.close(resolve));
  const child = spawn(process.execPath, ['scripts/dev.mjs'], {
    env: { ...process.env, AUTH_ORIGIN: '', FARMDESK_DEV_API_PORT: String(backendPort),
      FARMDESK_DEV_WEB_PORT: String(frontendPort) },
    stdio: 'ignore',
  });
  t.after(() => child.kill());
  const [code] = await once(child, 'exit');
  assert.equal(code, 1);
  await assert.rejects(get(backendPort, '/api/v1/health'), { code: 'ECONNREFUSED' });
  assert.equal((await get(frontendPort, '/')).statusCode, 200);
});
