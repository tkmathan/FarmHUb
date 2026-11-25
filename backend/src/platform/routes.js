import express from 'express';
import { query } from '../database.js';
import { newToken, normalizeMobile, tokenDigest } from '../auth/credentials.js';
import { requireAuthentication } from '../auth/routes.js';
import { applicationOrigin, createRateLimiter, validCsrf, validOrigin } from '../auth/request-security.js';

const router = express.Router();
const parseJson = express.json({ limit: '8kb', strict: true, type: 'application/json' });
const rate = createRateLimiter();
const uuid = (value) => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const errors = {
  INVALID: [400, 'Check the information you entered.'],
  FORBIDDEN: [403, 'Platform access or permission is required.'],
  NOT_FOUND: [404, 'This record was not found.'],
  CONFLICT: [409, 'This operation is unavailable in the current state.'],
};
class InvalidRequest extends Error {}
const check = (condition) => { if (!condition) throw new InvalidRequest(); };
const replyError = (response, code, status, message) => response.status(status).json({ error: { code, message } });

function allowedKeys(input, keys) {
  check(input && typeof input === 'object' && !Array.isArray(input));
  check(Object.keys(input).every(key => keys.includes(key)));
}

function text(value, limit) {
  check(typeof value === 'string');
  const clean = value.trim();
  check(clean.length > 0 && clean.length <= limit && !/[\u0000-\u001f\u007f]/u.test(clean));
  return clean;
}

function positive(value, max, fallback) {
  if (value === undefined) return fallback;
  check(typeof value === 'string' && /^\d{1,6}$/.test(value));
  const number = Number(value);
  check(number >= 1 && number <= max);
  return number;
}

function date(value) {
  check(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value));
  const parsed = new Date(value + 'T00:00:00Z');
  check(Number.isFinite(+parsed) && parsed.toISOString().startsWith(value));
  return parsed.toISOString();
}

const filters = {
  organizations: ['search','status'], users: ['search','status'],
  invitations: ['organizationId','status'], audit: ['organizationId','userId','event','from','to'],
};
const statuses = {
  organizations: ['pending','active','suspended','archived'],
  users: ['active','disabled'], invitations: ['pending','accepted','revoked','expired'],
};
const profileKeys = ['name','type','country','currency','email'];
const writeKeys = {
  create_organization: [...profileKeys,'mobile','requestId'],
  edit_organization: profileKeys,
  suspend: ['confirmed','reason'], reactivate: ['confirmed'],
  replace_invitation: ['confirmed','mobile'], revoke_invitation: ['confirmed'],
  deactivate_user: ['confirmed'], reactivate_user: ['confirmed'],
  recover_user: ['confirmed','verified','reference','reason'],
};

function inputFor(request, action) {
  const input = {};
  if (request.params.id !== undefined) {
    check(uuid(request.params.id));
    input.id = request.params.id;
  }
  if (filters[action]) {
    const q = request.query;
    allowedKeys(q, [...filters[action],'page','limit']);
    const page = positive(q.page,10001,1);
    input.limit = positive(q.limit,100,25);
    input.offset = (page-1)*input.limit;
    for (const key of filters[action]) {
      if (q[key] === undefined) continue;
      if (key === 'organizationId' || key === 'userId') check(uuid(q[key]));
      if (key === 'status') check(statuses[action].includes(q[key]));
      if (key === 'event') check(typeof q[key] === 'string' && /^[a-z_]{1,60}$/.test(q[key]));
      input[key] = key === 'from' || key === 'to' ? date(q[key]) : text(q[key],100);
    }
    if (input.from && input.to) check(input.from < input.to);
  } else if (writeKeys[action]) {
    allowedKeys(request.query,[]);
    const body = request.body;
    allowedKeys(body,writeKeys[action]);
    check(Object.keys(body).length > 0);
    for (const key of writeKeys[action]) {
      if (body[key] === undefined) continue;
      if (key === 'name') input.name = text(body.name,160);
      if (key === 'type') { check(['individual','company'].includes(body.type)); input.type = body.type; }
      if (key === 'country' || key === 'currency') {
        const value = text(body[key],3).toUpperCase();
        check((key === 'country' ? /^[A-Z]{2}$/ : /^[A-Z]{3}$/).test(value)); input[key] = value;
      }
      if (key === 'email') {
        const email = body.email === null ? null : text(body.email,254);
        check(email === null || /^[^\s@]+@[^\s@]+$/.test(email)); input.email = email;
      }
      if (key === 'mobile') { input.mobile = normalizeMobile(body.mobile); check(input.mobile); }
      if (key === 'requestId') { check(uuid(body.requestId)); input.requestId = body.requestId; }
      if (key === 'reason') input.reason = text(body.reason,240);
      if (key === 'reference') {
        check(typeof body.reference === 'string' && /^[A-Za-z0-9_-]{6,80}$/.test(body.reference));
        input.reference = body.reference;
      }
      if (key === 'confirmed' || key === 'verified') { check(body[key] === true); input[key] = true; }
    }
    if (action === 'create_organization') check(input.name && input.type && input.mobile && input.requestId);
    if (writeKeys[action].includes('confirmed')) check(input.confirmed);
    if (action === 'suspend') check(input.reason);
    if (action === 'replace_invitation') check(input.mobile);
    if (action === 'recover_user') check(input.verified && input.reason && input.reference);
  } else {
    allowedKeys(request.query,[]);
  }
  return input;
}

router.use((request,response,next) => {
  response.set({ 'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff' });
  if (request.method === 'POST' || request.method === 'PATCH') {
    if (!validOrigin(request) || !validCsrf(request)) return replyError(response,'CSRF_REJECTED',403,'Refresh the page and try again.');
    if (!request.is('application/json')) return replyError(response,'UNSUPPORTED_MEDIA_TYPE',415,'Send JSON for this request.');
    const result=rate('platform-ip',request.ip,60);
    if (!result.allowed) {
      response.set('Retry-After',String(result.retry));
      return replyError(response,'RATE_LIMITED',429,'Too many attempts. Try again later.');
    }
    return parseJson(request,response,next);
  }
  return next();
});
router.use(requireAuthentication);

const issuing = new Set(['create_organization','replace_invitation','recover_user']);
function handler(action) {
  return async (request,response) => {
    const input=inputFor(request,action);
    if (writeKeys[action]) {
      const result=rate('platform-actor',request.auth.actor,40);
      if (!result.allowed) {
        response.set('Retry-After',String(result.retry));
        return replyError(response,'RATE_LIMITED',429,'Too many attempts. Try again later.');
      }
    }
    const token=issuing.has(action)?newToken():null;
    const { rows: [{ result }] }=await query('SELECT farmdesk.platform_request($1,$2,$3,$4) AS result',
      [request.auth.session,action,input,tokenDigest(token)]);
    if (result.error) return replyError(response,result.error,...errors[result.error]);
    if (filters[action]) return response.json({data:{items:result.slice(0,input.limit),hasMore:result.length>input.limit}});
    if (token && result.created) {
      result.link = applicationOrigin() + '/#' + (action === 'recover_user'?'reset=':'invite=') + token;
    }
    return response.status(action==='create_organization' && result.created ? 201 : 200).json({data:result});
  };
}

for (const [method,path,action] of [
  ['get','/overview','overview'],
  ['get','/organizations','organizations'], ['post','/organizations','create_organization'],
  ['get','/organizations/:id','organization'], ['patch','/organizations/:id','edit_organization'],
  ['post','/organizations/:id/suspend','suspend'], ['post','/organizations/:id/reactivate','reactivate'],
  ['post','/organizations/:id/owner-invitation','replace_invitation'],
  ['get','/users','users'], ['get','/users/:id','user'],
  ['post','/users/:id/deactivate','deactivate_user'], ['post','/users/:id/reactivate','reactivate_user'],
  ['post','/users/:id/password-recovery','recover_user'],
  ['get','/invitations','invitations'], ['post','/invitations/:id/revoke','revoke_invitation'],
  ['get','/audit-events','audit'],
]) router[method](path,handler(action));

router.use((_request,response)=>replyError(response,'NOT_FOUND',...errors.NOT_FOUND));
router.use((error,_request,response,next)=>{
  if (response.headersSent) return next(error);
  if (error.status===413) return replyError(response,'REQUEST_TOO_LARGE',413,'Request body is too large.');
  if (error instanceof InvalidRequest || error.status===400 || ['23502','23503','23514','22P02'].includes(error.code))
    return replyError(response,'INVALID',...errors.INVALID);
  console.error('Platform request failed.');
  return replyError(response,'PLATFORM_UNAVAILABLE',503,'Platform administration is temporarily unavailable.');
});

export default router;
