import { APP_NAME } from './branding.js';

let csrf;

export class AuthError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

async function call(path, options = {}, namespace = '/api/v1/auth') {
  const response = await fetch(namespace + path, {
    cache: 'no-store', credentials: 'same-origin', ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new AuthError(body.error?.message || `Could not reach ${APP_NAME}. Try again.`, body.error?.code);
  }
  return body.data;
}

export function currentUser() {
  return call('/me');
}

async function write(path, body, method, namespace) {
  csrf ??= call('/csrf').then((data) => data.token).catch((error) => {
    csrf = undefined;
    throw error;
  });
  try {
    return await call(path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': await csrf },
      body: JSON.stringify(body),
    }, namespace);
  } catch (error) {
    if (error.code === 'CSRF_REJECTED') csrf = undefined;
    throw error;
  }
}

export function postAuth(path, body) {
  return write(path, body, 'POST');
}

export function platformRequest(path, method = 'GET', body) {
  const namespace = '/api/v1/platform';
  return method === 'GET' ? call(path, {}, namespace) : write(path, body, method, namespace);
}

export function organizationRequest(path, method = 'GET', body, options = {}) {
  const namespace = '/api/v1/organizations';
  return method === 'GET' ? call(path, options, namespace) : write(path, body, method, namespace);
}
