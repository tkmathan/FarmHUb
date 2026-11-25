import { query, withTransaction } from '../database.js';
import { newToken, normalizeMobile, tokenDigest } from './credentials.js';
import { hashPassword, verifyPassword } from './password.js';

export async function authenticate(mobile, password, previousSession) {
  const identity = (await query('SELECT * FROM farmdesk.auth_password_identity($1)', [mobile])).rows[0];
  const verification = await verifyPassword(password, identity?.password_hash);
  if (!identity || !verification.valid) {
    await query('SELECT farmdesk.auth_login_failed()');
    return null;
  }
  const token = newToken();
  const upgrade = verification.upgrade ? await hashPassword(password) : null;
  const { rows: [{ expiry }] } = await query('SELECT farmdesk.auth_open_session($1,$2,$3,$4,$5) AS expiry',
    [identity.id, identity.password_hash, upgrade, tokenDigest(token), previousSession]);
  return expiry ? { token, expiry } : null;
}

export async function getActor(session) {
  if (!session) return null;
  return (await query('SELECT farmdesk.auth_actor($1) AS actor', [session])).rows[0].actor;
}

export async function getIdentity(session) {
  if (!session) return null;
  return (await query('SELECT farmdesk.auth_me($1) AS identity', [session])).rows[0].identity;
}

export async function revokeSessions(session, all) {
  if (!session) return false;
  return (await query('SELECT farmdesk.auth_revoke_sessions($1,$2) AS revoked', [session, all])).rows[0].revoked;
}

export async function changePassword(session, current, replacement) {
  const { rows: [{ hash }] } = await query('SELECT farmdesk.auth_current_password($1) AS hash', [session]);
  if (!(await verifyPassword(current, hash)).valid) return false;
  const next = await hashPassword(replacement);
  return (await query('SELECT farmdesk.auth_change_password($1,$2,$3) AS changed', [session, hash, next])).rows[0].changed;
}

export async function validateInvitation(token) {
  return (await query('SELECT farmdesk.auth_validate_invitation($1) AS invitation', [token])).rows[0].invitation;
}

export async function acceptInvitation(token, session, password) {
  const invitation = await validateInvitation(token);
  if (!invitation) return null;
  if (invitation.requiresLogin && !session) return { result: 'sign_in' };
  const hash = password === undefined ? null : await hashPassword(password);
  const rotated = newToken();
  try {
    const { rows: [{ result }] } = await query('SELECT farmdesk.auth_accept_invitation($1,$2,$3,$4) AS result',
      [token, session, hash, tokenDigest(rotated)]);
    return result?.expiresAt ? { ...result, rotated } : result;
  } catch (error) {
    if (['22023', '23505'].includes(error.code)) return null;
    throw error;
  }
}

export async function resetPassword(token, password) {
  const { rows: [{ available }] } = await query('SELECT farmdesk.auth_reset_available($1) AS available', [token]);
  if (!available) return false;
  const next = await hashPassword(password);
  return (await query('SELECT farmdesk.auth_consume_reset($1,$2) AS consumed', [token, next])).rows[0].consumed;
}

// Internal operations for a future authenticated administration interface.
// Return raw token once to the authorized caller for private fragment-link delivery.
export async function issueInvitation(session, { kind, organizationId, roleId, mobileNumber, name, organizationType }) {
  const mobile = normalizeMobile(mobileNumber);
  if (!session || !mobile) return null;
  const token = newToken();
  const { rows: [{ allowed }] } = await query('SELECT farmdesk.auth_issue_invitation($1,$2,$3,$4,$5,$6,$7,$8) AS allowed',
    [session, tokenDigest(token), kind, organizationId ?? null, roleId ?? null, mobile, name ?? null, organizationType ?? null]);
  return allowed ? token : null;
}

export async function issuePasswordReset(session, userId, verificationReference) {
  if (!session || typeof verificationReference !== 'string' || !/^[A-Za-z0-9_-]{6,80}$/.test(verificationReference)) return null;
  const token = newToken();
  const { rows: [{ allowed }] } = await query('SELECT farmdesk.auth_issue_reset($1,$2,$3,$4) AS allowed',
    [session, userId, tokenDigest(token), verificationReference]);
  return allowed ? token : null;
}

export async function revokeInvitation(session, id) {
  return (await query('SELECT farmdesk.auth_revoke_invitation($1,$2) AS revoked', [session, id])).rows[0].revoked;
}

export async function revokePasswordReset(session, id) {
  return (await query('SELECT farmdesk.auth_revoke_reset($1,$2) AS revoked', [session, id])).rows[0].revoked;
}

// For future protected operations, the server supplies the required permission
// and receives a query function bound to the same verified transaction.
export async function withAuthorizedWorkspace(session, organizationId, farmId, permission, operation) {
  if (!session) return null;
  return withTransaction(async (transactionQuery) => {
    const { rows: [{ actor }] } = await transactionQuery(
      'SELECT farmdesk.auth_workspace_actor($1,$2,$3,$4) AS actor',
      [session, organizationId, farmId ?? null, permission],
    );
    if (!actor) return null;
    await transactionQuery("SELECT set_config('farmdesk.organization_id',$1,true), set_config('farmdesk.user_id',$2,true)",
      [organizationId, actor]);
    return operation(transactionQuery, actor);
  });
}
