import { createHash, timingSafeEqual } from 'node:crypto';
import { isIPv4 } from 'node:net';
import { newToken, tokenDigest } from './credentials.js';

const defaults = ['http://localhost:5173', 'http://127.0.0.1:5173'];
const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

export function isPrivateDevelopmentAddress(host) {
  if (!isIPv4(host)) return false;
  const [first, second] = host.split('.').map(Number);
  return first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168);
}

function settings() {
  const origin = process.env.AUTH_ORIGIN;
  const production = process.env.NODE_ENV === 'production';
  if (!origin && !production) return { origins: defaults, secure: false };
  const url = new URL(origin);
  const lanHttp = process.env.NODE_ENV === 'development' && process.env.FARMDESK_DEV_LAN === '1'
    && url.protocol === 'http:' && isPrivateDevelopmentAddress(url.hostname);
  const localHttp = !production && url.protocol === 'http:' && (localHosts.has(url.hostname) || lanHttp);
  if (origin !== url.origin || (!localHttp && url.protocol !== 'https:')) {
    throw new Error('AUTH_ORIGIN must be a canonical HTTPS origin or a local development HTTP origin.');
  }
  const loopback = 'http://localhost' + (url.port ? ':' + url.port : '');
  return { origins: lanHttp ? [origin, loopback] : [origin], secure: !localHttp };
}

export function applicationOrigin() {
  return settings().origins[0];
}

function cookieNames() {
  return settings().secure ? { session: '__Host-farmdesk_session', csrf: '__Host-farmdesk_csrf' }
    : { session: 'farmdesk_session', csrf: 'farmdesk_csrf' };
}

function readCookie(request, name) {
  const values = (request.headers.cookie ?? '').split(';').map((part) => part.trim())
    .filter((part) => part.startsWith(name + '=')).map((part) => part.slice(name.length + 1));
  return values.length === 1 ? values[0] : undefined;
}

function cookieOptions() {
  return { httpOnly: true, secure: settings().secure, sameSite: 'lax', path: '/' };
}

export function sessionDigest(request) {
  return tokenDigest(readCookie(request, cookieNames().session));
}

export function setSession(response, token, expiry) {
  response.cookie(cookieNames().session, token, { ...cookieOptions(), expires: new Date(expiry) });
}

export function clearSession(response) {
  response.clearCookie(cookieNames().session, cookieOptions());
}

export function csrfToken(request, response) {
  const existing = readCookie(request, cookieNames().csrf);
  if (tokenDigest(existing)) return existing;
  const token = newToken();
  response.cookie(cookieNames().csrf, token, cookieOptions());
  return token;
}

export function validOrigin(request) {
  return settings().origins.includes(request.get('origin'));
}

export function validCsrf(request) {
  const cookie = tokenDigest(readCookie(request, cookieNames().csrf));
  const header = tokenDigest(request.get('x-csrf-token'));
  return Boolean(cookie && header && timingSafeEqual(cookie, header));
}

export function createRateLimiter({ windowMs = 15 * 60_000, capacity = 8_192, now = Date.now } = {}) {
  const buckets = new Map();
  return (group, key, limit) => {
    const time = now();
    const id = group + ':' + createHash('sha256').update(key).digest('base64url');
    let bucket = buckets.get(id);
    if (!bucket || bucket.until <= time) {
      if (buckets.size >= capacity) {
        for (const [entry, value] of buckets) if (value.until <= time) buckets.delete(entry);
        if (buckets.size >= capacity) return { allowed: false, retry: Math.ceil(windowMs / 1000) };
      }
      bucket = { attempts: 0, until: time + windowMs };
      buckets.set(id, bucket);
    }
    bucket.attempts++;
    return { allowed: bucket.attempts <= limit, retry: Math.max(1, Math.ceil((bucket.until - time) / 1000)) };
  };
}
