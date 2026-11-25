import { createHash, randomBytes } from 'node:crypto';

// This validates format, not assignment or possession of the number.
export function normalizeMobile(value) {
  if (typeof value !== 'string' || value.length > 40 || !/^\+?[\d ()-]+$/.test(value.trim())) return null;
  let number = value.trim().replace(/[ ()-]/g, '');
  if (/^[6-9]\d{9}$/.test(number)) number = '+91' + number;
  if (/^0091[6-9]\d{9}$/.test(number)) number = '+' + number.slice(2);
  if (!/^\+[1-9]\d{6,14}$/.test(number)) return null;
  if (number.startsWith('+91') && !/^\+91[6-9]\d{9}$/.test(number)) return null;
  return number;
}

export function newToken() {
  return randomBytes(32).toString('base64url');
}

export function tokenDigest(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) return null;
  const bytes = Buffer.from(value, 'base64url');
  return bytes.toString('base64url') === value ? createHash('sha256').update(bytes).digest() : null;
}
