import { execFile } from 'node:child_process';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { prompt } from './dev-lan.mjs';

const run = promisify(execFile);
export const cloudflared = 'cloudflared';
const install = 'Install or upgrade the official cloudflared executable, then reopen this terminal. See https://developers.cloudflare.com/tunnel/downloads/';

export async function checkCloudflared(env, signal, execute = run) {
  let version;
  let help;
  try {
    const options = { env, signal, timeout: 8_000, windowsHide: true };
    version = await execute(cloudflared, ['--version'], options);
    help = await execute(cloudflared, ['tunnel', '--help'], options);
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    throw new Error((error.code === 'ENOENT' ? 'cloudflared was not found on PATH. ' :
      'Could not read cloudflared version and tunnel help. ') + install);
  }
  const release = /cloudflared version (\d+\.\d+\.\d+)\s/.exec(version.stdout + '\n' + version.stderr)?.[1];
  if (!release || !/(?:^|\s)--allowed-mail(?:[\s=,]|$)/m.test(help.stdout + help.stderr)) {
    throw new Error('This cloudflared executable does not advertise protected Quick Tunnels (--allowed-mail). ' + install);
  }
  const [year, month] = release.split('.').map(Number);
  if (year < 2026 || (year === 2026 && month < 11)) {
    throw new Error('Protected Quick Tunnels require cloudflared 2026.11.0 or newer for the Cloudflare Access security fix. ' + install);
  }
  return release;
}

export function validateEmail(value) {
  const [local, domain] = value.split('@');
  if (value.length > 254 || !local || local.length > 64 ||
      !/^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*$/i.test(local) ||
      !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(domain ?? '') ||
      value.split('@').length !== 2) {
    throw new Error('FARMDESK_TUNNEL_EMAIL must be one valid email address. Wildcards and lists are prohibited.');
  }
  return value;
}

export async function tunnelEmail(value, signal) {
  if (value === undefined) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      throw new Error('Set FARMDESK_TUNNEL_EMAIL privately or run dev:tunnel in an interactive terminal.');
    }
    value = await prompt('Allowed Cloudflare email address: ', signal);
  }
  return validateEmail(value);
}

export function validateTunnelOrigin(url) {
  if (!/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com$/.test(url)) {
    throw new Error('cloudflared returned an invalid Quick Tunnel origin.');
  }
  return url;
}

export function watchTunnel(child, signal, fail, timeout = 45_000) {
  return new Promise((resolve, reject) => {
    let origin;
    let protectedTunnel = false;
    let registered = false;
    const deadline = setTimeout(() => reject(new Error('Timed out waiting for a protected Cloudflare connection.')), timeout);
    const abort = () => {
      clearTimeout(deadline);
      reject(signal.reason);
    };
    signal.addEventListener('abort', abort, { once: true });
    function read(line) {
      // Ignore raw subprocess diagnostics. They can contain sensitive information.
      try {
        if (line.includes('Your quick Tunnel has been created!')) throw new Error('Cloudflare reported a public tunnel.');
        if (line.includes('Your protected quick Tunnel has been created!')) protectedTunnel = true;
        const candidate = /\|\s+(https?:\/\/[^\s|]+)\s+\|/.exec(line)?.[1];
        if (candidate && protectedTunnel) {
          const next = validateTunnelOrigin(candidate);
          if (origin && origin !== next) throw new Error('cloudflared returned conflicting Quick Tunnel origins.');
          origin = next;
        }
        if (line.includes('Registered tunnel connection')) registered = true;
        if (origin && registered) {
          clearTimeout(deadline);
          signal.removeEventListener('abort', abort);
          resolve(origin);
        }
      } catch (error) {
        clearTimeout(deadline);
        reject(error);
        fail(error);
      }
    }
    for (const stream of [child.stdout, child.stderr]) createInterface({ input: stream }).on('line', read);
    child.once('close', () => {
      clearTimeout(deadline);
      signal.removeEventListener('abort', abort);
      reject(new Error('cloudflared stopped before the protected connection was ready.'));
    });
    if (signal.aborted) abort();
  });
}
