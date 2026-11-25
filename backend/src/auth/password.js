import * as crypto from 'node:crypto';
import { promisify } from 'node:util';

const parameters = { memory: 65_536, passes: 3, parallelism: 1, tagLength: 32 };
const dummySalt = crypto.randomBytes(16);
const dummyDigest = crypto.randomBytes(32);
const derive = typeof crypto.argon2 === 'function' ? promisify(crypto.argon2) : null;
export const hashingConcurrency = 2;
let running = 0;

export class HashCapacityError extends Error {}
export function validPassword(value, minimum = 15) {
  if (typeof value !== 'string' || value.length > 256 || !value.isWellFormed()) return false;
  const length = [...value].length;
  return length >= minimum && length <= 128;
}

async function calculate(password, salt, settings) {
  if (!derive) throw new Error('Authentication requires Node.js 24.10 or newer.');
  if (running >= hashingConcurrency) throw new HashCapacityError('Password verification is busy.');
  running++;
  try {
    return await derive('argon2id', { ...settings, message: password, nonce: salt });
  } finally {
    running--;
  }
}

export async function hashPassword(password) {
  if (!validPassword(password)) throw new TypeError('Password must contain 15 to 128 characters.');
  const salt = crypto.randomBytes(16);
  const digest = await calculate(password, salt, parameters);
  return '$argon2id$v=19$m=65536,t=3,p=1$' + salt.toString('base64').replace(/=+$/, '')
    + '$' + digest.toString('base64').replace(/=+$/, '');
}

export async function verifyPassword(password, hash) {
  if (!validPassword(password, 1)) return { valid: false, upgrade: false };
  const parts = typeof hash === 'string' && hash.match(/^\$argon2id\$v=19\$m=(\d{1,6}),t=(\d),p=(\d)\$([A-Za-z0-9+/]{22})\$([A-Za-z0-9+/]{43})$/);
  const [memory, passes, parallelism] = parts ? parts.slice(1, 4).map(Number) : [];
  const supported = parts && memory >= 8192 && memory <= 65_536 && passes >= 1 && passes <= 3 && parallelism === 1;
  const salt = supported ? Buffer.from(parts[4], 'base64') : dummySalt;
  const expected = supported ? Buffer.from(parts[5], 'base64') : dummyDigest;
  const settings = supported ? { ...parameters, memory, passes, parallelism } : parameters;
  const candidate = await calculate(password, salt, settings);
  const equal = crypto.timingSafeEqual(candidate, expected);
  const valid = Boolean(supported && equal);
  return { valid, upgrade: valid && (memory !== parameters.memory || passes !== parameters.passes) };
}
