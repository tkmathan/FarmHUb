import express from 'express';
import * as service from './service.js';
import { normalizeMobile, tokenDigest } from './credentials.js';
import { HashCapacityError, validPassword } from './password.js';
import {
  clearSession, createRateLimiter, csrfToken, sessionDigest, setSession, validCsrf, validOrigin,
} from './request-security.js';

const router = express.Router();
const checkLimit = createRateLimiter();
const json = express.json({ limit: '8kb', strict: true, type: 'application/json' });
const failure = (response, status, code, message) => response.status(status).json({ error: { code, message } });
const ok = (response, data = { success: true }) => response.json({ data });
const invalid = (response) => failure(response, 400, 'INVALID_REQUEST', 'Check the information you entered.');
const unavailableLink = (response) => failure(response, 400, 'LINK_UNAVAILABLE', 'This link is invalid, expired, or unavailable.');
const signedOut = (response) => failure(response, 401, 'SIGN_IN_REQUIRED', 'Sign in to continue.');
const invalidCredentials = (response) => failure(response, 401, 'INVALID_CREDENTIALS', 'The mobile number or password is incorrect.');

function fields(body, required, optional = []) {
  return body && typeof body === 'object' && !Array.isArray(body)
    && required.every((name) => Object.hasOwn(body, name))
    && Object.keys(body).every((name) => required.includes(name) || optional.includes(name));
}

function rate(response, key, value, maximum) {
  const result = checkLimit(key, value, maximum);
  if (!result.allowed) {
    response.set('Retry-After', String(result.retry));
    failure(response, 429, 'RATE_LIMITED', 'Too many attempts. Try again later.');
  }
  return result.allowed;
}

router.use((request, response, next) => {
  response.set({
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  if (request.method !== 'POST') return next();
  if (!validOrigin(request) || !validCsrf(request)) {
    return failure(response, 403, 'CSRF_REJECTED', 'Refresh the page and try again.');
  }
  if (!request.is('application/json')) {
    return failure(response, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Send JSON for this request.');
  }
  return json(request, response, next);
});

router.get('/csrf', (request, response) => {
  if (request.get('sec-fetch-site') === 'cross-site' || (request.get('origin') && !validOrigin(request))) {
    return failure(response, 403, 'CSRF_REJECTED', 'Refresh the page and try again.');
  }
  return ok(response, { token: csrfToken(request, response) });
});

export async function requireAuthentication(request, response, next) {
  const session = sessionDigest(request);
  const actor = await service.getActor(session);
  if (!actor) return signedOut(response);
  request.auth = { actor, session };
  return next();
}

router.post('/login', async (request, response) => {
  if (!rate(response, 'login-ip', request.ip, 60)) return;
  if (!fields(request.body, ['mobileNumber', 'password']) || !validPassword(request.body.password, 1)) return invalid(response);
  const mobile = normalizeMobile(request.body.mobileNumber);
  if (!mobile) return invalidCredentials(response);
  if (!rate(response, 'login-account', mobile, 12)) return;
  const session = await service.authenticate(mobile, request.body.password, sessionDigest(request));
  if (!session) return invalidCredentials(response);
  setSession(response, session.token, session.expiry);
  return ok(response);
});

router.post('/logout', async (request, response) => {
  if (!fields(request.body, [])) return invalid(response);
  await service.revokeSessions(sessionDigest(request), false);
  clearSession(response);
  return ok(response);
});

router.post('/logout-all', requireAuthentication, async (request, response) => {
  if (!fields(request.body, [])) return invalid(response);
  await service.revokeSessions(request.auth.session, true);
  clearSession(response);
  return ok(response);
});

router.get('/me', async (request, response) => {
  const identity = await service.getIdentity(sessionDigest(request));
  return identity ? ok(response, identity) : signedOut(response);
});

router.post('/change-password', requireAuthentication, async (request, response) => {
  if (!rate(response, 'password-ip', request.ip, 30) || !rate(response, 'password-account', request.auth.actor, 8)) return;
  if (!fields(request.body, ['currentPassword', 'newPassword'])
      || !validPassword(request.body.currentPassword, 1) || !validPassword(request.body.newPassword)) return invalid(response);
  if (!(await service.changePassword(request.auth.session, request.body.currentPassword, request.body.newPassword))) {
    return invalidCredentials(response);
  }
  clearSession(response);
  return ok(response);
});

router.post('/invitations/validate', async (request, response) => {
  if (!rate(response, 'invitation-ip', request.ip, 60)) return;
  if (!fields(request.body, ['token'])) return invalid(response);
  const token = tokenDigest(request.body.token);
  const invitation = token && await service.validateInvitation(token);
  return invitation ? ok(response, invitation) : unavailableLink(response);
});

router.post('/invitations/accept', async (request, response) => {
  if (!rate(response, 'invite-accept-ip', request.ip, 30)) return;
  if (!fields(request.body, ['token'], ['password'])
      || (Object.hasOwn(request.body, 'password') && !validPassword(request.body.password))) return invalid(response);
  const token = tokenDigest(request.body.token);
  if (!token) return unavailableLink(response);
  if (!rate(response, 'invite-token', token.toString('hex'), 12)) return;
  const result = await service.acceptInvitation(token, sessionDigest(request), request.body.password);
  if (result?.result === 'sign_in') {
    return failure(response, 409, 'INVITED_ACCOUNT_REQUIRED', 'Sign in with the invited account to continue.');
  }
  if (!result) return unavailableLink(response);
  if (result.rotated) setSession(response, result.rotated, result.expiresAt);
  return ok(response, { accepted: true, signInRequired: !result.rotated });
});

router.post('/reset-password', async (request, response) => {
  if (!rate(response, 'reset-ip', request.ip, 30)) return;
  if (!fields(request.body, ['token', 'password']) || !validPassword(request.body.password)) return invalid(response);
  const token = tokenDigest(request.body.token);
  if (!token) return unavailableLink(response);
  if (!rate(response, 'reset-token', token.toString('hex'), 10)) return;
  if (!(await service.resetPassword(token, request.body.password))) return unavailableLink(response);
  // Any current browser session is discarded. The reset has already revoked all target sessions.
  clearSession(response);
  return ok(response);
});

router.use((_request, response) => failure(response, 404, 'NOT_FOUND', 'Not found.'));
router.use((error, _request, response, next) => {
  if (response.headersSent) return next(error);
  if (error instanceof HashCapacityError) {
    response.set('Retry-After', '2');
    return failure(response, 503, 'AUTH_BUSY', 'Authentication is busy. Try again shortly.');
  }
  if (error.status === 413) return failure(response, 413, 'REQUEST_TOO_LARGE', 'Request body is too large.');
  if (error.status === 415) return failure(response, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Send JSON for this request.');
  if (error.status === 400) return invalid(response);
  console.error('Authentication request failed.');
  return failure(response, 503, 'AUTH_UNAVAILABLE', 'Authentication is temporarily unavailable.');
});

export default router;
