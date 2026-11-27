import express from 'express';
import { newToken, normalizeMobile, tokenDigest } from '../auth/credentials.js';
import { requireAuthentication } from '../auth/routes.js';
import { applicationOrigin, createRateLimiter, validCsrf, validOrigin } from '../auth/request-security.js';
import { query } from '../database.js';

const router = express.Router();
const parseJson = express.json({ limit: '8kb', strict: true, type: 'application/json' });
const rate = createRateLimiter();
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const units = ['acre', 'cent', 'hectare', 'm2', 'ft2'];
const listActions = new Set(['farms','members','roles','assignable_roles','assignment_farms','invitations','audit']);
const issuanceFragments = new Map([['issue_invitation', 'invite'], ['recover_member', 'reset']]);
const farmFields = ['name', 'area', 'areaUnit', 'locality', 'district', 'region', 'country', 'latitude', 'longitude', 'timezone'];
const errors = {
  INVALID: [400, 'Check the information you entered.'],
  SIGN_IN_REQUIRED: [401, 'Sign in to continue.'],
  FORBIDDEN: [403, 'This organization or action is unavailable to your account.'],
  NOT_FOUND: [404, 'This record was not found.'],
  CONFLICT: [409, 'This action is unavailable in the current state.'],
  DUPLICATE_FIELD: [409, 'An active field already uses this name.'],
  FIELD_LINKED: [409, 'This field has linked records and cannot be deleted.'],
  FIELD_ACTIVE_CULTIVATION: [409, 'Complete or discontinue the active crops on this field before archiving it.'],
  DUPLICATE_CROP: [409, 'An active crop already uses this name.'],
  CROP_UNAVAILABLE: [409, 'Choose an active crop.'],
  FIELD_UNAVAILABLE: [409, 'Choose an active field.'],
  CULTIVATION_LINKED: [409, 'This crop has linked records and cannot be deleted.'],
  CROP_CREATE_FORBIDDEN: [403, 'Choose a registered crop name or ask an administrator to grant permission to add new names.'],
  FIELD_CREATE_FORBIDDEN: [403, 'Choose a registered field or ask an administrator to grant permission to add fields.'],
  PLANTING_DATE_REQUIRED: [400, 'Enter a sowing or planting date for a new crop.'],
  INVALID_AREA: [400, 'Enter a positive area within the supported range and precision.'],
};
class InvalidRequest extends Error {}
function check(condition) {
  if (!condition) throw new InvalidRequest();
}
function fail(response, code, [status, message] = errors[code]) {
  return response.status(status).json({ error: { code, message } });
}
function checkKeys(value, keys) {
  check(value && typeof value === 'object' && !Array.isArray(value));
  check(Object.keys(value).every((key) => keys.includes(key)));
}
function clean(value, max) {
  check(typeof value === 'string');
  const result = value.trim();
  check(result.length > 0 && result.length <= max && !/[\u0000-\u001f\u007f]/u.test(result));
  return result;
}
function integer(value, max, fallback) {
  if (value === undefined) return fallback;
  check(typeof value === 'string' && /^\d{1,6}$/.test(value));
  const number = Number(value);
  check(number >= 1 && number <= max);
  return number;
}
function validateFarm(body, create) {
  checkKeys(body, create ? [...farmFields, 'requestId'] : farmFields);
  check(Object.keys(body).length > 0);
  const input = {};
  if (create) {
    check(typeof body.requestId === 'string' && uuid.test(body.requestId));
    input.requestId = body.requestId;
    input.name = clean(body.name, 160);
  }
  for (const field of farmFields) {
    const value = body[field];
    if (value === undefined) continue;
    switch (field) {
      case 'name':
        input.name = clean(value, 160);
        break;
      case 'area':
        check(value === null || (typeof value === 'string' && /^\d{1,15}(?:\.\d{1,9})?$/.test(value)));
        input.area = value;
        break;
      case 'areaUnit':
        check(units.includes(value));
        input.areaUnit = value;
        break;
      case 'country':
        input.country = clean(value, 2).toUpperCase();
        check(/^[A-Z]{2}$/.test(input.country));
        try {
          const display = new Intl.DisplayNames('en', {type: 'region', fallback: 'none'});
          check(display.of(input.country) && !['ZZ', 'XA', 'XB'].includes(input.country));
        } catch { throw new InvalidRequest(); }
        break;
      case 'timezone':
        input.timezone = clean(value, 100);
        try { new Intl.DateTimeFormat('en', {timeZone: input.timezone}); } catch { throw new InvalidRequest(); }
        break;
      case 'latitude':
      case 'longitude':
        check(value === null || (typeof value === 'string' && /^-?\d{1,3}(?:\.\d{1,6})?$/.test(value) &&
          Math.abs(Number(value)) <= (field === 'latitude' ? 90 : 180)));
        input[field] = value;
        break;
      default:
        input[field] = value === null ? null : clean(value, 120);
    }
  }
  check(('latitude' in input) === ('longitude' in input) && (input.latitude === null) === (input.longitude === null));
  return input;
}
function inputFor(request, action) {
  check(uuid.test(request.params.organizationId));
  const id = request.params.id;
  if (id !== undefined) check(uuid.test(id));
  if (listActions.has(action)) {
    const keys = ['page','limit'];
    if (['farms','members'].includes(action)) keys.push('status','search');
    if (action === 'assignment_farms') keys.push('status');
    if (action === 'roles') keys.push('templates');
    checkKeys(request.query, keys);
    const limit = integer(request.query.limit, 100, 25);
    const page = integer(request.query.page, 10001, 1);
    const status = request.query.status;
    if (status !== undefined) check((action === 'members' ? ['active','inactive'] : ['active','archived']).includes(status));
    const {templates} = request.query;
    check(templates === undefined || templates === 'true');
    const search = request.query.search === undefined ? undefined : clean(request.query.search, 100);
    return {limit, offset: (page - 1) * limit, status, search, templates: templates === 'true'};
  }
  checkKeys(request.query, []);
  if (action === 'create_farm' || action === 'edit_farm')
    return { id, ...validateFarm(request.body, action === 'create_farm') };
  if (action === 'archive_farm' || action === 'restore_farm') {
    checkKeys(request.body, ['confirmed']);
    check(request.body.confirmed === true);
    return {id, confirmed: true};
  }
  if (action === 'edit_organization') {
    const body = request.body;
    checkKeys(body, ['name', 'email']);
    check(Object.keys(body).length > 0);
    const input = {};
    if ('name' in body) input.name = clean(body.name, 160);
    if ('email' in body) {
      input.email = body.email === null ? null : clean(body.email, 254);
      check(input.email === null || /^[^\s@]+@[^\s@]+$/.test(input.email));
    }
    return input;
  }
  if (['edit_member','reactivate_member','deactivate_member','revoke_invitation','issue_invitation'].includes(action)) {
    const body = request.body;
    const invitation = action === 'issue_invitation';
    const assignment = invitation || ['edit_member','reactivate_member'].includes(action);
    checkKeys(body, invitation ? ['mobile','roleId','farmIds','confirmed'] :
      assignment ? ['roleId','farmIds','confirmed'] : ['confirmed']);
    check(body.confirmed === true || (invitation && body.confirmed === undefined));
    if (!assignment) return {id, confirmed: true};
    check(typeof body.roleId === 'string' && uuid.test(body.roleId));
    check(Array.isArray(body.farmIds) && body.farmIds.length <= 100 &&
      body.farmIds.every((farm) => typeof farm === 'string' && uuid.test(farm)));
    check(new Set(body.farmIds.map((farm) => farm.toLowerCase())).size === body.farmIds.length);
    const input = {id, roleId: body.roleId, farmIds: body.farmIds, confirmed: body.confirmed};
    if (invitation) {
      input.mobile = normalizeMobile(body.mobile);
      check(input.mobile);
    }
    return input;
  }
  if (action === 'recover_member') {
    const body = request.body;
    checkKeys(body, ['confirmed','verified','reference']);
    check(body.confirmed === true && body.verified === true);
    check(typeof body.reference === 'string' && /^[A-Za-z0-9_-]{6,80}$/.test(body.reference));
    return {id, confirmed: true, verified: true, reference: body.reference};
  }
  if (action === 'create_role' || action === 'edit_role') {
    const body = request.body;
    checkKeys(body, action === 'create_role' ? ['templateId','name','permissions'] : ['name','permissions']);
    check(Object.keys(body).length > 0);
    const input = {id};
    if ('name' in body || action === 'create_role') input.name = clean(body.name,100);
    if (action === 'create_role') {
      check(typeof body.templateId === 'string' && uuid.test(body.templateId));
      input.templateId = body.templateId;
    }
    if ('permissions' in body) {
      check(Array.isArray(body.permissions) && body.permissions.length <= 50 &&
        body.permissions.every((code) => typeof code === 'string' && /^[a-z][a-z0-9_.]{1,95}$/.test(code)));
      check(new Set(body.permissions).size === body.permissions.length);
      input.permissions = body.permissions;
    }
    return input;
  }
  return {id};
}

router.use((request, response, next) => {
  response.set({'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff'});
  if (!['POST', 'PATCH'].includes(request.method)) return next();
  if (!validOrigin(request) || !validCsrf(request))
    return fail(response, 'CSRF_REJECTED', [403, 'Refresh the page and try again.']);
  if (!request.is('application/json')) return fail(response, 'UNSUPPORTED_MEDIA_TYPE', [415, 'Send JSON for this request.']);
  const result = rate('tenant-ip', request.ip, 60);
  if (!result.allowed) {
    response.set('Retry-After', String(result.retry));
    return fail(response, 'RATE_LIMITED', [429, 'Too many attempts. Try again later.']);
  }
  return parseJson(request, response, next);
});
router.use(requireAuthentication);

function allowMutation(request, response) {
  if (request.method === 'GET') return true;
  const limit = rate('tenant-actor', request.auth.actor, 40);
  if (limit.allowed) return true;
  response.set('Retry-After', String(limit.retry));
  fail(response, 'RATE_LIMITED', [429, 'Too many attempts. Try again later.']);
  return false;
}

function handler(action) {
  return async (request, response) => {
    const input = inputFor(request, action);
    if (!allowMutation(request, response)) return;
    const fragment = issuanceFragments.get(action);
    let link;
    if (fragment) {
      if (!process.env.AUTH_ORIGIN) {
        return fail(response, 'ISSUANCE_UNAVAILABLE', [503, 'Link issuance is unavailable. Contact your administrator.']);
      }
      const origin = applicationOrigin();
      const token = newToken();
      input.digest = tokenDigest(token).toString('hex');
      link = origin + '/#' + fragment + '=' + token;
    }
    const {rows: [{result}]} = await query('SELECT farmdesk.tenant_request($1,$2,$3,$4) AS result',
      [request.auth.session, request.params.organizationId, action, input]);
    if (result.error) return fail(response, result.error);
    if (fragment) {
      if (result.created !== true) throw new Error('Issuance did not complete.');
      return response.status(201).json({data: {id: result.id, expiresAt: result.expiresAt, link}});
    }
    const data = listActions.has(action) ? {items: result.slice(0, input.limit), hasMore: result.length > input.limit} : result;
    return response.status(action === 'create_farm' && result.created ? 201 : 200).json({data});
  };
}

router.get('/', async (request,response) => {
  checkKeys(request.query, ['page','limit']);
  const limit = integer(request.query.limit,100,25);
  const page = integer(request.query.page,10001,1);
  const {rows: [{result}]} = await query('SELECT farmdesk.tenant_organizations($1,$2,$3) AS result',
    [request.auth.session,limit + 1,(page - 1) * limit]);
  if (result === null) return fail(response,'SIGN_IN_REQUIRED');
  return response.json({data:{items:result.slice(0,limit),hasMore:result.length > limit}});
});

function fieldInput(request, action) {
  const {organizationId, farmId, fieldId} = request.params;
  check(uuid.test(organizationId) && uuid.test(farmId) && (!fieldId || uuid.test(fieldId)));
  if (action === 'list') {
    checkKeys(request.query, ['status', 'limit', 'page']);
    const {status = 'active'} = request.query;
    check(['active', 'archived'].includes(status));
    const limit = integer(request.query.limit, 100, 25);
    const page = integer(request.query.page, 10001, 1);
    return {status, limit, offset: (page - 1) * limit};
  }
  checkKeys(request.query, []);
  if (request.method === 'GET') return {id: fieldId};
  const body = request.body;
  if (['archive', 'restore', 'delete'].includes(action)) {
    checkKeys(body, ['confirmed', 'revision']);
    check(body.confirmed === true);
  } else {
    checkKeys(body, ['name', 'area', 'areaUnit', 'tenure', 'notes', action === 'create' ? 'requestId' : 'revision']);
  }
  if (action !== 'create') check(Number.isInteger(body.revision) && body.revision >= 1 && body.revision < 2147483647);
  if (body.confirmed === true) return {id: fieldId, revision: body.revision, confirmed: true};
  if (action === 'create') check(typeof body.requestId === 'string' && uuid.test(body.requestId));
  check(units.includes(body.areaUnit) && ['owned', 'leased', 'managed'].includes(body.tenure));
  if (action === 'create' || 'area' in body) {
    check(typeof body.area === 'string' && /^\d{1,15}(?:\.\d{1,9})?$/.test(body.area));
  }
  check(body.notes == null || (typeof body.notes === 'string' && body.notes.length <= 2000 &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(body.notes)));
  return {id: fieldId || body.requestId, revision: body.revision, name: clean(body.name, 160),
    area: body.area, areaUnit: body.areaUnit, tenure: body.tenure, notes: body.notes?.trim() || null};
}

const fieldsPath = '/:organizationId/farms/:farmId/fields';
for (const [method, path, action] of [
  ['get', '', 'list'], ['get', '/summary', 'summary'], ['get', '/:fieldId', 'detail'],
  ['post', '', 'create'], ['patch', '/:fieldId', 'update'],
  ['post', '/:fieldId/archive', 'archive'], ['post', '/:fieldId/restore', 'restore'],
  ['post', '/:fieldId/delete', 'delete'],
]) router[method](fieldsPath + path, async (request, response) => {
  const input = fieldInput(request, action);
  if (!allowMutation(request, response)) return;
  const {organizationId, farmId} = request.params;
  const {rows: [{result}]} = await query('SELECT farmdesk.field_request($1,$2,$3,$4,$5) AS result',
    [request.auth.session, organizationId, farmId, action, input]);
  if (result.error) return fail(response, result.error);
  const data = action === 'list' ? {items: result.slice(0, input.limit), hasMore: result.length > input.limit} : result;
  return response.status(action === 'create' && result.created ? 201 : 200).json({data});
});

const cropPath = '/:organizationId/crops';
const cultivationPath = '/:organizationId/farms/:farmId/cultivations';
const cropLists = new Set(['crop_list', 'cultivation_list', 'cultivation_fields', 'cultivation_crops']);

function cropInput(request, action) {
  const {organizationId, farmId, id} = request.params;
  check(uuid.test(organizationId) && (farmId === undefined || uuid.test(farmId)) && (id === undefined || uuid.test(id)));
  if (cropLists.has(action)) {
    const filtered = ['crop_list', 'cultivation_list'].includes(action);
    const suggestions = action === 'cultivation_crops';
    checkKeys(request.query, filtered ? ['status','page','limit'] : suggestions ? ['page','limit','search'] : ['page','limit']);
    const {status = 'active'} = request.query;
    check((action === 'cultivation_list' ? ['active','history'] : ['active','archived']).includes(status));
    const limit = integer(request.query.limit, 100, 25);
    const page = integer(request.query.page, 10001, 1);
    const search = request.query.search === undefined ? undefined : clean(request.query.search,160);
    return {status, limit, offset: (page - 1) * limit, search};
  }
  checkKeys(request.query, []);
  if (request.method === 'GET') return {id};
  const create = action.endsWith('_create');
  const edit = action.endsWith('_update');
  const body = request.body;
  if (!create && !edit) {
    checkKeys(body, ['confirmed','revision']);
    check(body.confirmed === true && Number.isInteger(body.revision) && body.revision >= 1 && body.revision < 2147483647);
    return {id, confirmed: true, revision: body.revision};
  }
  const master = action.startsWith('crop_');
  checkKeys(body, [create ? 'requestId' : 'revision', ...(master ? ['name','cropType']
    : ['fieldId',...(create ? ['newField'] : []),'cropName','isIntercrop','existingCrop','recurringHarvest',
      'area','areaUnit','plantedOn','expectedHarvestOn','variety','notes'])]);
  if (create) check(typeof body.requestId === 'string' && uuid.test(body.requestId));
  else check(Number.isInteger(body.revision) && body.revision >= 1 && body.revision < 2147483647);
  const identity = {id: id || body.requestId, revision: body.revision};
  if (master) {
    check(['seasonal','perennial'].includes(body.cropType));
    return {...identity, name:clean(body.name,160), cropType:body.cropType};
  }
  const inline = body.newField !== undefined;
  if (inline) check(create && body.fieldId === undefined);
  else check(typeof body.fieldId === 'string' && uuid.test(body.fieldId));
  let newField;
  if (inline) {
    const field = body.newField;
    checkKeys(field,['name','area','areaUnit','tenure']);
    check(units.includes(field.areaUnit) && ['owned','leased','managed'].includes(field.tenure));
    check(typeof field.area === 'string' && /^\d{1,15}(?:\.\d{1,9})?$/.test(field.area));
    newField = {name:clean(field.name,160),area:field.area,areaUnit:field.areaUnit,tenure:field.tenure};
  }
  for (const key of ['isIntercrop','existingCrop','recurringHarvest']) check(typeof body[key] === 'boolean');
  check(units.includes(body.areaUnit));
  if (create || 'area' in body) check(typeof body.area === 'string' && /^\d{1,15}(?:\.\d{1,9})?$/.test(body.area));
  for (const value of [body.plantedOn,body.expectedHarvestOn]) {
    if (value == null) continue;
    check(typeof value === 'string' && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value));
    const date = new Date(value);
    check(Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value);
  }
  check(body.variety == null || typeof body.variety === 'string');
  const variety = body.variety?.trim() ? clean(body.variety,160) : null;
  check(body.notes == null || (typeof body.notes === 'string' && body.notes.length <= 2000 &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(body.notes)));
  return {...identity,fieldId:body.fieldId,newField,cropName:clean(body.cropName,160),isIntercrop:body.isIntercrop,
    existingCrop:body.existingCrop,recurringHarvest:body.recurringHarvest,area:body.area,areaUnit:body.areaUnit,
    plantedOn:body.plantedOn ?? null,expectedHarvestOn:body.expectedHarvestOn ?? null,variety,notes:body.notes?.trim() || null};
}

for (const [method, path, action] of [
  ['get', cropPath, 'crop_list'], ['post', cropPath, 'crop_create'],
  ['get', cropPath + '/:id', 'crop_detail'],
  ['patch', cropPath + '/:id', 'crop_update'], ['post', cropPath + '/:id/archive', 'crop_archive'],
  ['post', cropPath + '/:id/restore', 'crop_restore'],
  ['get', cultivationPath, 'cultivation_list'], ['post', cultivationPath, 'cultivation_create'],
  ['get', cultivationPath + '/fields', 'cultivation_fields'], ['get', cultivationPath + '/crops', 'cultivation_crops'],
  ['get', cultivationPath + '/summary', 'cultivation_summary'], ['get', cultivationPath + '/:id', 'cultivation_detail'],
  ['patch', cultivationPath + '/:id', 'cultivation_update'],
  ['post', cultivationPath + '/:id/complete', 'cultivation_complete'],
  ['post', cultivationPath + '/:id/discontinue', 'cultivation_discontinue'],
  ['post', cultivationPath + '/:id/delete', 'cultivation_delete'],
]) router[method](path, async (request, response) => {
  const input = cropInput(request, action);
  if (!allowMutation(request, response)) return;
  const {organizationId, farmId} = request.params;
  const {rows:[{result}]} = await query('SELECT farmdesk.crop_request($1,$2,$3,$4,$5) AS result',
    [request.auth.session, organizationId, farmId ?? null, action, input]);
  if (result.error) return fail(response, result.error);
  const data = cropLists.has(action) ? {items:result.slice(0,input.limit),hasMore:result.length > input.limit} : result;
  return response.status(result.created ? 201 : 200).json({data});
});

for (const [method, path, action] of [
  ['get', '/:organizationId', 'organization'],
  ['patch', '/:organizationId', 'edit_organization'],
  ['get', '/:organizationId/overview', 'overview'],
  ['get', '/:organizationId/farms', 'farms'],
  ['post', '/:organizationId/farms', 'create_farm'],
  ['get', '/:organizationId/farms/:id', 'farm'],
  ['patch', '/:organizationId/farms/:id', 'edit_farm'],
  ['post', '/:organizationId/farms/:id/archive', 'archive_farm'],
  ['post', '/:organizationId/farms/:id/restore', 'restore_farm'],
  ['get', '/:organizationId/members', 'members'],
  ['get', '/:organizationId/assignable-roles', 'assignable_roles'],
  ['get', '/:organizationId/assignment-farms', 'assignment_farms'],
  ['get', '/:organizationId/members/:id', 'member'],
  ['patch', '/:organizationId/members/:id', 'edit_member'],
  ['post', '/:organizationId/members/:id/deactivate', 'deactivate_member'],
  ['post', '/:organizationId/members/:id/reactivate', 'reactivate_member'],
  ['post', '/:organizationId/members/:id/password-recovery', 'recover_member'],
  ['get', '/:organizationId/roles', 'roles'],
  ['post', '/:organizationId/roles', 'create_role'],
  ['get', '/:organizationId/roles/:id', 'role'],
  ['patch', '/:organizationId/roles/:id', 'edit_role'],
  ['get', '/:organizationId/permissions', 'permissions'],
  ['get', '/:organizationId/invitations', 'invitations'],
  ['post', '/:organizationId/invitations', 'issue_invitation'],
  ['post', '/:organizationId/invitations/:id/revoke', 'revoke_invitation'],
  ['get', '/:organizationId/audit-events', 'audit'],
]) router[method](path, handler(action));

router.use((_request, response) => fail(response, 'NOT_FOUND'));
router.use((error, _request, response, next) => {
  if (response.headersSent) return next(error);
  if (error.code === '23514' && error.constraint === 'field_active_cultivation') return fail(response, 'FIELD_ACTIVE_CULTIVATION');
  if (error.status === 413) return fail(response, 'REQUEST_TOO_LARGE', [413, 'Request body is too large.']);
  if (error instanceof InvalidRequest || error.status === 400 ||
      ['22003', '22007', '22008', '22023', '22P02', '23502', '23514'].includes(error.code)) return fail(response, 'INVALID');
  console.error('Organization request failed.');
  return fail(response, 'TENANT_UNAVAILABLE', [503, 'Organization administration is temporarily unavailable.']);
});

export default router;
