-- This role owns the authentication entry points, but owns no data and cannot log in.
CREATE ROLE farmdesk_auth_executor NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT farmdesk_auth_executor TO CURRENT_USER WITH SET TRUE;
GRANT USAGE, CREATE ON SCHEMA farmdesk TO farmdesk_auth_executor;

ALTER TABLE farmdesk.invitations ADD CONSTRAINT invitations_seven_day_limit
    CHECK (expires_at - created_at <= interval '168 hours');
ALTER TABLE farmdesk.password_reset_tokens
    ADD COLUMN verification_reference text,
    ADD CONSTRAINT reset_verification_reference
        CHECK (status <> 'pending' OR (
            verification_reference IS NOT NULL AND verification_reference ~ '^[A-Za-z0-9_-]{6,80}$'
        )),
    ADD CONSTRAINT reset_thirty_minute_limit CHECK (expires_at - created_at <= interval '30 minutes');
ALTER TABLE farmdesk.auth_events
    DROP CONSTRAINT auth_events_event_type_check,
    ADD CONSTRAINT auth_events_event_type_check CHECK (event_type IN (
        'login_succeeded', 'login_failed', 'logout', 'session_revoked', 'password_changed',
        'invitation_issued', 'invitation_accepted', 'invitation_revoked', 'security_operation_rejected',
        'password_reset_issued', 'password_reset_completed', 'password_reset_revoked',
        'account_disabled', 'platform_admin_granted', 'platform_admin_revoked'
    ));

GRANT SELECT ON farmdesk.users, farmdesk.sessions, farmdesk.organizations,
    farmdesk.organization_memberships, farmdesk.farms, farmdesk.farm_memberships,
    farmdesk.roles, farmdesk.role_permissions, farmdesk.permissions, farmdesk.platform_admins,
    farmdesk.invitations, farmdesk.password_reset_tokens TO farmdesk_auth_executor;
GRANT INSERT (mobile_number, password_hash), UPDATE (password_hash, updated_at)
    ON farmdesk.users TO farmdesk_auth_executor;
GRANT INSERT (user_id, token_hash, created_at, expires_at), UPDATE (status, revoked_at)
    ON farmdesk.sessions TO farmdesk_auth_executor;
GRANT INSERT (owner_user_id, name, organization_type)
    ON farmdesk.organizations TO farmdesk_auth_executor;
GRANT INSERT (organization_id, scope, code, name) ON farmdesk.roles TO farmdesk_auth_executor;
GRANT INSERT (organization_id, role_id, scope, permission_code)
    ON farmdesk.role_permissions TO farmdesk_auth_executor;
GRANT INSERT (organization_id, user_id, role_id), UPDATE (role_id, status, updated_at)
    ON farmdesk.organization_memberships TO farmdesk_auth_executor;
GRANT INSERT (kind, organization_id, role_id, created_by_user_id, intended_mobile_number,
    intended_user_id, proposed_organization_name, proposed_organization_type, token_hash, created_at, expires_at),
    UPDATE (status, accepted_at, accepted_by_user_id, accepted_organization_id, revoked_at)
    ON farmdesk.invitations TO farmdesk_auth_executor;
GRANT INSERT (user_id, issued_by_user_id, token_hash, verification_reference, created_at, expires_at),
    UPDATE (status, consumed_at, revoked_at) ON farmdesk.password_reset_tokens TO farmdesk_auth_executor;
GRANT INSERT (event_type, actor_user_id, subject_user_id, organization_id)
    ON farmdesk.auth_events TO farmdesk_auth_executor;

-- The executor's policies are command-specific. The runtime has no membership
-- in this role and retains the original table grants and tenant policies.
CREATE POLICY auth_executor_s ON farmdesk.users FOR SELECT TO farmdesk_auth_executor USING (true);
CREATE POLICY auth_executor_i ON farmdesk.users FOR INSERT TO farmdesk_auth_executor WITH CHECK (true);
CREATE POLICY auth_executor_u ON farmdesk.users FOR UPDATE TO farmdesk_auth_executor USING (true) WITH CHECK (true);
CREATE POLICY auth_executor_s ON farmdesk.sessions FOR SELECT TO farmdesk_auth_executor USING (true);
CREATE POLICY auth_executor_i ON farmdesk.sessions FOR INSERT TO farmdesk_auth_executor WITH CHECK (true);
CREATE POLICY auth_executor_u ON farmdesk.sessions FOR UPDATE TO farmdesk_auth_executor USING (true) WITH CHECK (true);
CREATE POLICY auth_executor_s ON farmdesk.organizations FOR SELECT TO farmdesk_auth_executor USING (true);
CREATE POLICY auth_executor_i ON farmdesk.organizations FOR INSERT TO farmdesk_auth_executor WITH CHECK (true);
CREATE POLICY auth_executor_s ON farmdesk.organization_memberships FOR SELECT TO farmdesk_auth_executor USING (true);
CREATE POLICY auth_executor_i ON farmdesk.organization_memberships FOR INSERT TO farmdesk_auth_executor WITH CHECK (true);
CREATE POLICY auth_executor_u ON farmdesk.organization_memberships FOR UPDATE TO farmdesk_auth_executor USING (true) WITH CHECK (true);
CREATE POLICY auth_executor_s ON farmdesk.farms FOR SELECT TO farmdesk_auth_executor USING (true);
CREATE POLICY auth_executor_s ON farmdesk.farm_memberships FOR SELECT TO farmdesk_auth_executor USING (true);
CREATE POLICY auth_executor_s ON farmdesk.roles FOR SELECT TO farmdesk_auth_executor USING (true);
CREATE POLICY auth_executor_i ON farmdesk.roles FOR INSERT TO farmdesk_auth_executor WITH CHECK (true);
CREATE POLICY auth_executor_s ON farmdesk.role_permissions FOR SELECT TO farmdesk_auth_executor USING (true);
CREATE POLICY auth_executor_i ON farmdesk.role_permissions FOR INSERT TO farmdesk_auth_executor WITH CHECK (true);
CREATE POLICY auth_executor_s ON farmdesk.platform_admins FOR SELECT TO farmdesk_auth_executor USING (true);
CREATE POLICY auth_executor_s ON farmdesk.invitations FOR SELECT TO farmdesk_auth_executor USING (true);
CREATE POLICY auth_executor_i ON farmdesk.invitations FOR INSERT TO farmdesk_auth_executor WITH CHECK (true);
CREATE POLICY auth_executor_u ON farmdesk.invitations FOR UPDATE TO farmdesk_auth_executor USING (true) WITH CHECK (true);
CREATE POLICY auth_executor_s ON farmdesk.password_reset_tokens FOR SELECT TO farmdesk_auth_executor USING (true);
CREATE POLICY auth_executor_i ON farmdesk.password_reset_tokens FOR INSERT TO farmdesk_auth_executor WITH CHECK (true);
CREATE POLICY auth_executor_u ON farmdesk.password_reset_tokens FOR UPDATE TO farmdesk_auth_executor USING (true) WITH CHECK (true);
CREATE POLICY auth_executor_i ON farmdesk.auth_events FOR INSERT TO farmdesk_auth_executor WITH CHECK (true);

CREATE UNIQUE INDEX password_reset_tokens_one_pending_idx
    ON farmdesk.password_reset_tokens (user_id) WHERE status = 'pending';

CREATE FUNCTION farmdesk.auth_actor(p_token bytea) RETURNS uuid
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT s.user_id FROM farmdesk.sessions AS s
    JOIN farmdesk.users AS u ON u.id = s.user_id AND u.status = 'active'
    WHERE s.token_hash = p_token AND s.status = 'active' AND s.expires_at > clock_timestamp();
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_actor(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_actor(bytea) TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_actor(bytea) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_password_identity(p_mobile text) RETURNS TABLE (id uuid, password_hash text)
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT u.id, u.password_hash FROM farmdesk.users AS u
    WHERE u.mobile_number = p_mobile AND u.status = 'active';
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_password_identity(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_password_identity(text) TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_password_identity(text) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_login_failed() RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    INSERT INTO farmdesk.auth_events (event_type) VALUES ('login_failed');
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_login_failed() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_login_failed() TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_login_failed() OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_open_session(p_user uuid, p_expected text, p_upgrade text, p_token bytea, p_previous bytea) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    started timestamptz;
BEGIN
    PERFORM pg_advisory_xact_lock(624293100251);
    IF NOT EXISTS (SELECT 1 FROM farmdesk.users
        WHERE id = p_user AND status = 'active' AND password_hash = p_expected FOR UPDATE) THEN
        INSERT INTO farmdesk.auth_events (event_type) VALUES ('login_failed');
        RETURN NULL;
    END IF;
    started := clock_timestamp();
    IF p_upgrade IS NOT NULL THEN
        UPDATE farmdesk.users SET password_hash = p_upgrade, updated_at = started WHERE id = p_user;
    END IF;
    UPDATE farmdesk.sessions SET status = 'revoked', revoked_at = started
        WHERE token_hash = p_previous AND status = 'active';
    INSERT INTO farmdesk.sessions (user_id, token_hash, created_at, expires_at)
        VALUES (p_user, p_token, started, started + interval '720 hours');
    INSERT INTO farmdesk.auth_events (event_type, actor_user_id, subject_user_id)
        VALUES ('login_succeeded', p_user, p_user);
    RETURN started + interval '720 hours';
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_open_session(uuid, text, text, bytea, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_open_session(uuid, text, text, bytea, bytea) TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_open_session(uuid, text, text, bytea, bytea) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_revoke_sessions(p_token bytea, p_all boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    actor uuid;
BEGIN
    PERFORM pg_advisory_xact_lock(624293100251);
    actor := farmdesk.auth_actor(p_token);
    IF actor IS NULL THEN RETURN false; END IF;
    UPDATE farmdesk.sessions SET status = 'revoked', revoked_at = clock_timestamp()
        WHERE user_id = actor AND status = 'active' AND (p_all OR token_hash = p_token);
    INSERT INTO farmdesk.auth_events (event_type, actor_user_id, subject_user_id)
        VALUES (CASE WHEN p_all THEN 'session_revoked' ELSE 'logout' END, actor, actor);
    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_revoke_sessions(bytea, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_revoke_sessions(bytea, boolean) TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_revoke_sessions(bytea, boolean) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_change_password(p_token bytea, p_expected text, p_password text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    actor uuid;
BEGIN
    PERFORM pg_advisory_xact_lock(624293100251);
    actor := farmdesk.auth_actor(p_token);
    IF actor IS NULL THEN RETURN false; END IF;
    UPDATE farmdesk.users SET password_hash = p_password, updated_at = clock_timestamp()
        WHERE id = actor AND status = 'active' AND password_hash = p_expected;
    IF NOT FOUND THEN RETURN false; END IF;
    UPDATE farmdesk.sessions SET status = 'revoked', revoked_at = clock_timestamp()
        WHERE user_id = actor AND status = 'active';
    INSERT INTO farmdesk.auth_events (event_type, actor_user_id, subject_user_id)
        VALUES ('password_changed', actor, actor), ('session_revoked', actor, actor);
    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_change_password(bytea, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_change_password(bytea, text, text) TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_change_password(bytea, text, text) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_current_password(p_token bytea) RETURNS text
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT u.password_hash FROM farmdesk.users AS u WHERE u.id = farmdesk.auth_actor(p_token);
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_current_password(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_current_password(bytea) TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_current_password(bytea) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_me(p_token bytea) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    actor uuid;
BEGIN
    PERFORM pg_advisory_xact_lock_shared(624293100251);
    actor := farmdesk.auth_actor(p_token);
    IF actor IS NULL THEN RETURN NULL; END IF;
    RETURN (
        SELECT jsonb_build_object('id', u.id, 'mobileNumber', u.mobile_number, 'organizations', coalesce((
            SELECT jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'farms', coalesce((
                SELECT jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name) ORDER BY f.name, f.id)
                FROM farmdesk.farms AS f WHERE f.organization_id = o.id AND f.status = 'active' AND (
                    o.owner_user_id = actor OR EXISTS (
                        SELECT 1 FROM farmdesk.farm_memberships AS fm
                        JOIN farmdesk.roles AS fr ON fr.id = fm.role_id AND fr.status = 'active'
                        JOIN farmdesk.role_permissions AS fp ON fp.role_id = fr.id AND fp.permission_code = 'farm.profile.read'
                        WHERE fm.farm_id = f.id AND fm.user_id = actor AND fm.status = 'active'
                    )
                )
            ), '[]'::jsonb)) ORDER BY o.name, o.id)
            FROM farmdesk.organization_memberships AS m
            JOIN farmdesk.organizations AS o ON o.id = m.organization_id AND o.status = 'active'
            JOIN farmdesk.roles AS r ON r.id = m.role_id
            WHERE m.user_id = actor AND m.status = 'active' AND (
                o.owner_user_id = actor OR (r.status = 'active' AND EXISTS (
                    SELECT 1 FROM farmdesk.role_permissions AS p
                    WHERE p.role_id = r.id AND p.permission_code = 'organization.profile.read'
                ))
            )
        ), '[]'::jsonb)) FROM farmdesk.users AS u WHERE u.id = actor
    );
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_me(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_me(bytea) TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_me(bytea) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_invitation_allowed(p_issuer uuid, p_kind text, p_org uuid, p_role uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT EXISTS (SELECT 1 FROM farmdesk.users WHERE id = p_issuer AND status = 'active')
       AND CASE WHEN p_kind = 'owner_onboarding' THEN
          p_org IS NULL AND p_role IS NULL
          AND EXISTS (SELECT 1 FROM farmdesk.platform_admins WHERE user_id = p_issuer AND status = 'active')
       WHEN p_kind = 'organization_member' THEN EXISTS (
          SELECT 1 FROM farmdesk.organizations AS o
          JOIN farmdesk.roles AS target ON target.id = p_role AND target.organization_id = o.id
              AND target.scope = 'organization' AND target.status = 'active'
          JOIN farmdesk.organization_memberships AS m ON m.organization_id = o.id
              AND m.user_id = p_issuer AND m.status = 'active'
          JOIN farmdesk.roles AS r ON r.id = m.role_id
          WHERE o.id = p_org AND o.status = 'active' AND (
              o.owner_user_id = p_issuer OR (
                  r.status = 'active'
                  AND EXISTS (SELECT 1 FROM farmdesk.role_permissions
                              WHERE role_id = r.id AND permission_code = 'organization.members.manage')
                  AND NOT EXISTS (
                      SELECT 1 FROM farmdesk.role_permissions AS grant_target
                      WHERE grant_target.role_id = p_role AND NOT EXISTS (
                          SELECT 1 FROM farmdesk.role_permissions AS held
                          WHERE held.role_id = r.id AND held.permission_code = grant_target.permission_code
                      )
                  )
              )
          )
       ) ELSE false END;
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_invitation_allowed(uuid, text, uuid, uuid) FROM PUBLIC;
ALTER FUNCTION farmdesk.auth_invitation_allowed(uuid, text, uuid, uuid) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_issue_invitation(p_session bytea, p_token bytea, p_kind text, p_org uuid, p_role uuid, p_mobile text, p_name text, p_type text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    actor uuid;
    recipient uuid;
    issued timestamptz;
BEGIN
    PERFORM pg_advisory_xact_lock(624293100251);
    actor := farmdesk.auth_actor(p_session);
    IF NOT farmdesk.auth_invitation_allowed(actor, p_kind, p_org, p_role) THEN RETURN false; END IF;
    SELECT id INTO recipient FROM farmdesk.users WHERE mobile_number = p_mobile;
    IF recipient = actor AND p_kind = 'organization_member' THEN RETURN false; END IF;
    issued := clock_timestamp();
    INSERT INTO farmdesk.invitations (
        kind, organization_id, role_id, created_by_user_id, intended_mobile_number, intended_user_id,
        proposed_organization_name, proposed_organization_type, token_hash, created_at, expires_at
    ) VALUES (p_kind, p_org, p_role, actor, p_mobile, recipient, p_name, p_type, p_token, issued, issued + interval '168 hours');
    INSERT INTO farmdesk.auth_events (event_type, actor_user_id, organization_id)
        VALUES ('invitation_issued', actor, p_org);
    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_issue_invitation(bytea, bytea, text, uuid, uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_issue_invitation(bytea, bytea, text, uuid, uuid, text, text, text) TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_issue_invitation(bytea, bytea, text, uuid, uuid, text, text, text) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_revoke_invitation(p_session bytea, p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    actor uuid;
    invite farmdesk.invitations%ROWTYPE;
BEGIN
    PERFORM pg_advisory_xact_lock(624293100251);
    actor := farmdesk.auth_actor(p_session);
    SELECT * INTO invite FROM farmdesk.invitations WHERE id = p_id AND status = 'pending';
    IF NOT FOUND OR NOT farmdesk.auth_invitation_allowed(actor, invite.kind, invite.organization_id, invite.role_id)
    THEN RETURN false; END IF;
    UPDATE farmdesk.invitations SET status = 'revoked', revoked_at = clock_timestamp() WHERE id = invite.id;
    INSERT INTO farmdesk.auth_events (event_type, actor_user_id, organization_id)
        VALUES ('invitation_revoked', actor, invite.organization_id);
    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_revoke_invitation(bytea, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_revoke_invitation(bytea, uuid) TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_revoke_invitation(bytea, uuid) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_validate_invitation(p_token bytea) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT jsonb_build_object('kind', i.kind, 'requiresLogin', EXISTS (
        SELECT 1 FROM farmdesk.users WHERE mobile_number = i.intended_mobile_number
    ))
    FROM farmdesk.invitations AS i
    WHERE i.token_hash = p_token AND i.status = 'pending' AND i.expires_at > clock_timestamp()
      AND farmdesk.auth_invitation_allowed(i.created_by_user_id, i.kind, i.organization_id, i.role_id);
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_validate_invitation(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_validate_invitation(bytea) TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_validate_invitation(bytea) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_accept_invitation(p_token bytea, p_session bytea, p_password text, p_rotated bytea) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    invite farmdesk.invitations%ROWTYPE;
    recipient farmdesk.users%ROWTYPE;
    actor uuid;
    org uuid;
    membership_role uuid;
    claimed timestamptz;
    device farmdesk.sessions%ROWTYPE;
BEGIN
    PERFORM pg_advisory_xact_lock(624293100251);
    SELECT * INTO invite FROM farmdesk.invitations
        WHERE token_hash = p_token AND status = 'pending' AND expires_at > clock_timestamp()
        FOR UPDATE;
    IF NOT FOUND OR NOT farmdesk.auth_invitation_allowed(invite.created_by_user_id, invite.kind, invite.organization_id, invite.role_id)
    THEN RETURN NULL; END IF;

    actor := farmdesk.auth_actor(p_session);
    SELECT * INTO recipient FROM farmdesk.users WHERE mobile_number = invite.intended_mobile_number;
    IF FOUND THEN
        IF recipient.status <> 'active' OR (invite.intended_user_id IS NOT NULL AND recipient.id <> invite.intended_user_id)
        THEN RETURN NULL; END IF;
        IF actor IS DISTINCT FROM recipient.id THEN
            RETURN jsonb_build_object('result', 'sign_in');
        END IF;
        IF p_password IS NOT NULL THEN RETURN NULL; END IF;
    ELSE
        IF actor IS NOT NULL OR p_password IS NULL OR invite.intended_user_id IS NOT NULL THEN RETURN NULL; END IF;
        INSERT INTO farmdesk.users (mobile_number, password_hash)
            VALUES (invite.intended_mobile_number, p_password) RETURNING * INTO recipient;
    END IF;

    org := invite.organization_id;
    membership_role := invite.role_id;
    IF invite.kind = 'owner_onboarding' THEN
        INSERT INTO farmdesk.organizations (owner_user_id, name, organization_type)
            VALUES (recipient.id, invite.proposed_organization_name, invite.proposed_organization_type)
            RETURNING id INTO org;
        INSERT INTO farmdesk.roles (organization_id, scope, code, name)
            SELECT org, scope, code, name FROM farmdesk.roles WHERE organization_id IS NULL AND status = 'active';
        INSERT INTO farmdesk.role_permissions (organization_id, role_id, scope, permission_code)
            SELECT org, copy.id, copy.scope, grants.permission_code
            FROM farmdesk.roles AS copy
            JOIN farmdesk.roles AS template ON template.organization_id IS NULL
                AND template.scope = copy.scope AND template.code = copy.code
            JOIN farmdesk.role_permissions AS grants ON grants.role_id = template.id
            WHERE copy.organization_id = org;
        SELECT id INTO STRICT membership_role FROM farmdesk.roles
            WHERE organization_id = org AND scope = 'organization' AND code = 'organization_admin';
    ELSE
        IF EXISTS (
            SELECT 1 FROM farmdesk.organization_memberships
            WHERE organization_id = org AND user_id = recipient.id
                AND status = 'active' AND role_id <> membership_role
        ) THEN RETURN NULL; END IF;
    END IF;
    INSERT INTO farmdesk.organization_memberships (organization_id, user_id, role_id)
        VALUES (org, recipient.id, membership_role)
        ON CONFLICT (organization_id, user_id) DO UPDATE SET
            role_id = EXCLUDED.role_id, status = 'active', updated_at = clock_timestamp()
        WHERE farmdesk.organization_memberships.status = 'inactive';

    claimed := clock_timestamp();
    IF claimed >= invite.expires_at THEN
        RAISE EXCEPTION 'Invitation expired during acceptance' USING ERRCODE = '22023';
    END IF;
    UPDATE farmdesk.invitations SET status = 'accepted', accepted_at = claimed,
        accepted_by_user_id = recipient.id, accepted_organization_id = org WHERE id = invite.id;
    IF actor IS NOT NULL THEN
        UPDATE farmdesk.sessions SET status = 'revoked', revoked_at = claimed
            WHERE token_hash = p_session AND user_id = actor AND status = 'active' AND expires_at > claimed
            RETURNING * INTO device;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Session expired during acceptance' USING ERRCODE = '22023';
        END IF;
        INSERT INTO farmdesk.sessions (user_id, token_hash, created_at, expires_at)
            VALUES (actor, p_rotated, device.created_at, device.expires_at);
    END IF;
    INSERT INTO farmdesk.auth_events (event_type, actor_user_id, subject_user_id, organization_id)
        VALUES ('invitation_accepted', recipient.id, recipient.id, org);
    RETURN jsonb_build_object('result', 'accepted', 'expiresAt', device.expires_at);
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_accept_invitation(bytea, bytea, text, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_accept_invitation(bytea, bytea, text, bytea) TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_accept_invitation(bytea, bytea, text, bytea) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_recovery_allowed(p_actor uuid, p_user uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    memberships integer;
    sole_org uuid;
    owner_account boolean;
BEGIN
    IF p_actor IS NULL OR p_user IS NULL OR p_actor = p_user
      OR NOT EXISTS (SELECT 1 FROM farmdesk.users WHERE id = p_actor AND status = 'active')
      OR NOT EXISTS (SELECT 1 FROM farmdesk.users WHERE id = p_user AND status = 'active')
      OR EXISTS (SELECT 1 FROM farmdesk.platform_admins WHERE user_id = p_user AND status = 'active')
    THEN RETURN false; END IF;
    SELECT count(*) INTO memberships FROM farmdesk.organization_memberships WHERE user_id = p_user AND status = 'active';
    SELECT EXISTS (SELECT 1 FROM farmdesk.organizations WHERE owner_user_id = p_user AND status = 'active') INTO owner_account;
    IF owner_account OR memberships > 1 THEN
        RETURN EXISTS (SELECT 1 FROM farmdesk.platform_admins WHERE user_id = p_actor AND status = 'active');
    END IF;
    IF memberships <> 1 THEN RETURN false; END IF;
    SELECT organization_id INTO sole_org FROM farmdesk.organization_memberships WHERE user_id = p_user AND status = 'active';
    RETURN EXISTS (
        SELECT 1 FROM farmdesk.organizations AS o
        JOIN farmdesk.organization_memberships AS issuer ON issuer.organization_id = o.id
            AND issuer.user_id = p_actor AND issuer.status = 'active'
        JOIN farmdesk.roles AS issuer_role ON issuer_role.id = issuer.role_id
        JOIN farmdesk.organization_memberships AS target ON target.organization_id = o.id
            AND target.user_id = p_user AND target.status = 'active'
        JOIN farmdesk.roles AS target_role ON target_role.id = target.role_id AND target_role.status = 'active'
        WHERE o.id = sole_org AND o.status = 'active' AND (
            (o.owner_user_id = p_actor AND (
                target_role.code = 'organization_admin' OR EXISTS (
                    SELECT 1 FROM farmdesk.role_permissions
                    WHERE role_id = target_role.id AND permission_code = 'organization.members.manage'
                )
            )) OR (
                issuer_role.status = 'active' AND target_role.code <> 'organization_admin'
                AND EXISTS (SELECT 1 FROM farmdesk.role_permissions WHERE role_id = issuer_role.id
                    AND permission_code = 'organization.members.manage')
                AND NOT EXISTS (SELECT 1 FROM farmdesk.role_permissions WHERE role_id = target_role.id
                    AND permission_code IN ('organization.members.manage', 'organization.roles.manage'))
            )
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_recovery_allowed(uuid, uuid) FROM PUBLIC;
ALTER FUNCTION farmdesk.auth_recovery_allowed(uuid, uuid) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_issue_reset(p_session bytea, p_user uuid, p_token bytea, p_reference text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    actor uuid;
    issued timestamptz;
BEGIN
    PERFORM pg_advisory_xact_lock(624293100251);
    actor := farmdesk.auth_actor(p_session);
    IF NOT farmdesk.auth_recovery_allowed(actor, p_user)
        OR p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9_-]{6,80}$'
    THEN
        INSERT INTO farmdesk.auth_events (event_type, actor_user_id) VALUES ('security_operation_rejected', actor);
        RETURN false;
    END IF;
    issued := clock_timestamp();
    UPDATE farmdesk.password_reset_tokens SET status = 'revoked', revoked_at = issued
        WHERE user_id = p_user AND status = 'pending';
    INSERT INTO farmdesk.password_reset_tokens
        (user_id, issued_by_user_id, token_hash, verification_reference, created_at, expires_at)
        VALUES (p_user, actor, p_token, p_reference, issued, issued + interval '30 minutes');
    INSERT INTO farmdesk.auth_events (event_type, actor_user_id, subject_user_id)
        VALUES ('password_reset_issued', actor, p_user);
    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_issue_reset(bytea, uuid, bytea, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_issue_reset(bytea, uuid, bytea, text) TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_issue_reset(bytea, uuid, bytea, text) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_revoke_reset(p_session bytea, p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    actor uuid;
    target uuid;
BEGIN
    PERFORM pg_advisory_xact_lock(624293100251);
    actor := farmdesk.auth_actor(p_session);
    SELECT user_id INTO target FROM farmdesk.password_reset_tokens WHERE id = p_id AND status = 'pending';
    IF NOT farmdesk.auth_recovery_allowed(actor, target) THEN RETURN false; END IF;
    UPDATE farmdesk.password_reset_tokens SET status = 'revoked', revoked_at = clock_timestamp() WHERE id = p_id;
    INSERT INTO farmdesk.auth_events (event_type, actor_user_id, subject_user_id)
        VALUES ('password_reset_revoked', actor, target);
    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_revoke_reset(bytea, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_revoke_reset(bytea, uuid) TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_revoke_reset(bytea, uuid) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_reset_available(p_token bytea) RETURNS boolean
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT EXISTS (SELECT 1 FROM farmdesk.password_reset_tokens WHERE token_hash = p_token
        AND status = 'pending' AND expires_at > clock_timestamp()
        AND farmdesk.auth_recovery_allowed(issued_by_user_id, user_id));
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_reset_available(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_reset_available(bytea) TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_reset_available(bytea) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_consume_reset(p_token bytea, p_password text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    reset farmdesk.password_reset_tokens%ROWTYPE;
    claimed timestamptz;
BEGIN
    PERFORM pg_advisory_xact_lock(624293100251);
    SELECT * INTO reset FROM farmdesk.password_reset_tokens
        WHERE token_hash = p_token AND status = 'pending' AND expires_at > clock_timestamp()
        FOR UPDATE;
    IF NOT FOUND OR NOT farmdesk.auth_recovery_allowed(reset.issued_by_user_id, reset.user_id) THEN
        INSERT INTO farmdesk.auth_events (event_type) VALUES ('security_operation_rejected');
        RETURN false;
    END IF;
    claimed := clock_timestamp();
    IF claimed >= reset.expires_at THEN RETURN false; END IF;
    UPDATE farmdesk.password_reset_tokens SET status = 'consumed', consumed_at = claimed WHERE id = reset.id;
    UPDATE farmdesk.users SET password_hash = p_password, updated_at = claimed WHERE id = reset.user_id;
    UPDATE farmdesk.sessions SET status = 'revoked', revoked_at = claimed
        WHERE user_id = reset.user_id AND status = 'active';
    INSERT INTO farmdesk.auth_events (event_type, actor_user_id, subject_user_id)
        VALUES ('password_reset_completed', NULL, reset.user_id), ('session_revoked', NULL, reset.user_id);
    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_consume_reset(bytea, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_consume_reset(bytea, text) TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_consume_reset(bytea, text) OWNER TO farmdesk_auth_executor;

CREATE FUNCTION farmdesk.auth_workspace_actor(p_token bytea, p_org uuid, p_farm uuid, p_permission text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    actor uuid;
BEGIN
    PERFORM pg_advisory_xact_lock_shared(624293100251);
    actor := farmdesk.auth_actor(p_token);
    IF actor IS NULL THEN RETURN NULL; END IF;
    IF EXISTS (
        SELECT 1 FROM farmdesk.organizations AS o
        JOIN farmdesk.organization_memberships AS m ON m.organization_id = o.id
            AND m.user_id = actor AND m.status = 'active'
        JOIN farmdesk.roles AS r ON r.id = m.role_id
        JOIN farmdesk.permissions AS p ON p.code = p_permission
        WHERE o.id = p_org AND o.status = 'active' AND (
            (p_farm IS NULL AND p.scope = 'organization' AND (
                o.owner_user_id = actor OR (r.status = 'active' AND EXISTS (
                    SELECT 1 FROM farmdesk.role_permissions WHERE role_id = r.id AND permission_code = p.code
                ))
            )) OR (p.scope = 'farm' AND EXISTS (
                SELECT 1 FROM farmdesk.farms AS f
                WHERE f.id = p_farm AND f.organization_id = o.id AND f.status = 'active'
                  AND (o.owner_user_id = actor OR EXISTS (
                    SELECT 1 FROM farmdesk.farm_memberships AS fm
                    JOIN farmdesk.roles AS fr ON fr.id = fm.role_id AND fr.status = 'active'
                    JOIN farmdesk.role_permissions AS fp ON fp.role_id = fr.id AND fp.permission_code = p.code
                    WHERE fm.farm_id = f.id AND fm.user_id = actor AND fm.status = 'active'
                  ))
            ))
        )
    ) THEN RETURN actor; END IF;
    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.auth_workspace_actor(bytea, uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.auth_workspace_actor(bytea, uuid, uuid, text) TO farmdesk_app;
ALTER FUNCTION farmdesk.auth_workspace_actor(bytea, uuid, uuid, text) OWNER TO farmdesk_auth_executor;

REVOKE CREATE ON SCHEMA farmdesk FROM farmdesk_auth_executor;

-- Authorization changes participate in the same transaction lock as token
-- issuance and consumption, including changes from a future management path.
CREATE FUNCTION farmdesk.lock_auth_authority() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(624293100251);
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION farmdesk.lock_auth_authority() FROM PUBLIC;

CREATE TRIGGER lock_auth_user_status BEFORE UPDATE OF status ON farmdesk.users
    FOR EACH STATEMENT EXECUTE FUNCTION farmdesk.lock_auth_authority();
CREATE TRIGGER lock_auth_organization BEFORE INSERT OR UPDATE OR DELETE ON farmdesk.organizations
    FOR EACH STATEMENT EXECUTE FUNCTION farmdesk.lock_auth_authority();
CREATE TRIGGER lock_auth_organization_membership BEFORE INSERT OR UPDATE OR DELETE ON farmdesk.organization_memberships
    FOR EACH STATEMENT EXECUTE FUNCTION farmdesk.lock_auth_authority();
CREATE TRIGGER lock_auth_role BEFORE INSERT OR UPDATE OR DELETE ON farmdesk.roles
    FOR EACH STATEMENT EXECUTE FUNCTION farmdesk.lock_auth_authority();
CREATE TRIGGER lock_auth_role_permission BEFORE INSERT OR UPDATE OR DELETE ON farmdesk.role_permissions
    FOR EACH STATEMENT EXECUTE FUNCTION farmdesk.lock_auth_authority();
CREATE TRIGGER lock_auth_platform_admin BEFORE INSERT OR UPDATE OR DELETE ON farmdesk.platform_admins
    FOR EACH STATEMENT EXECUTE FUNCTION farmdesk.lock_auth_authority();
