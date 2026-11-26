-- Preserve existing declared areas and extend the supported input units.
ALTER TABLE farmdesk.farms
    DROP CONSTRAINT farms_total_area_m2_check,
    ADD CONSTRAINT farms_total_area_m2_check
        CHECK (total_area_m2 >= 0 AND total_area_m2 < 'Infinity'::numeric),
    DROP CONSTRAINT farms_area_display_unit_check,
    ADD CONSTRAINT farms_area_display_unit_check
        CHECK (area_display_unit IN ('acre', 'cent', 'hectare', 'm2', 'ft2')),
    ADD COLUMN create_request_id uuid,
    ADD CONSTRAINT farms_create_request_unique UNIQUE (organization_id, create_request_id);

CREATE FUNCTION farmdesk.declared_farm_area(p_area text, p_unit text) RETURNS numeric
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
    factor numeric;
BEGIN
    factor := CASE p_unit
        WHEN 'acre' THEN 4046.8564224
        WHEN 'cent' THEN 40.468564224
        WHEN 'hectare' THEN 10000
        WHEN 'm2' THEN 1
        WHEN 'ft2' THEN 0.09290304
    END;
    IF factor IS NULL OR (p_area IS NOT NULL AND p_area !~ '^[0-9]{1,15}(\.[0-9]{1,9})?$') THEN
        RAISE EXCEPTION 'Invalid declared farm area' USING ERRCODE = '22023';
    END IF;

    RETURN round(p_area::numeric * factor, 3)::numeric(18, 3);
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.declared_farm_area(text, text) FROM PUBLIC;

-- The permission retains its scope. An organization role can carry farm
-- permissions, which are evaluated only against an assigned farm.
ALTER TABLE farmdesk.role_permissions
    ADD COLUMN organization_role_grant boolean NOT NULL DEFAULT false,
    ADD COLUMN role_scope text GENERATED ALWAYS AS (
        CASE WHEN organization_role_grant THEN 'organization' ELSE scope END
    ) STORED,
    ADD CONSTRAINT farm_grant_on_organization_role
        CHECK (NOT organization_role_grant OR scope = 'farm');

ALTER TABLE farmdesk.role_permissions
    DROP CONSTRAINT role_permissions_organization_key_role_id_scope_fkey,
    ADD CONSTRAINT role_permissions_organization_role_scope_fkey
        FOREIGN KEY (organization_key, role_id, role_scope)
        REFERENCES farmdesk.roles (organization_key, id, scope);

-- Retain historical role references. New assignments carry no separate role.
ALTER TABLE farmdesk.farm_memberships ALTER COLUMN role_id DROP NOT NULL;

CREATE TRIGGER lock_auth_farm_lifecycle
    BEFORE UPDATE OF status ON farmdesk.farms
    FOR EACH STATEMENT EXECUTE FUNCTION farmdesk.lock_auth_authority();
CREATE TRIGGER lock_auth_farm_assignment
    BEFORE INSERT OR UPDATE OR DELETE ON farmdesk.farm_memberships
    FOR EACH STATEMENT EXECUTE FUNCTION farmdesk.lock_auth_authority();

GRANT CREATE ON SCHEMA farmdesk TO farmdesk_auth_executor;
SET ROLE farmdesk_auth_executor;

-- This existing contract is deliberately active-only, including for reads.
-- Historical routes require a separately controlled read path.
CREATE OR REPLACE FUNCTION farmdesk.auth_workspace_actor(p_token bytea, p_org uuid, p_farm uuid, p_permission text) RETURNS uuid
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
        SELECT 1
        FROM farmdesk.organizations AS o
        JOIN farmdesk.organization_memberships AS m
          ON m.organization_id = o.id AND m.user_id = actor AND m.status = 'active'
        JOIN farmdesk.roles AS r ON r.id = m.role_id
        JOIN farmdesk.permissions AS p ON p.code = p_permission
        WHERE o.id = p_org AND o.status = 'active'
          AND (o.owner_user_id = actor OR (r.status = 'active' AND EXISTS (
              SELECT 1 FROM farmdesk.role_permissions
              WHERE role_id = r.id AND permission_code = p.code
          )))
          AND (
              (p.scope = 'organization' AND p_farm IS NULL)
              OR (p.scope = 'farm' AND EXISTS (
                  SELECT 1 FROM farmdesk.farms AS f
                  WHERE f.id = p_farm AND f.organization_id = o.id AND f.status = 'active'
                    AND (o.owner_user_id = actor OR EXISTS (
                        SELECT 1 FROM farmdesk.farm_memberships AS fm
                        WHERE fm.organization_id = o.id AND fm.farm_id = f.id
                          AND fm.user_id = actor AND fm.status = 'active'
                    ))
              ))
          )
    ) THEN RETURN actor; END IF;
    RETURN NULL;
END;
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA farmdesk FROM farmdesk_auth_executor;

-- This role owns the controlled tenant entry point and has no login or DDL.
CREATE ROLE farmdesk_tenant_executor NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT farmdesk_tenant_executor TO CURRENT_USER WITH SET TRUE;
GRANT USAGE, CREATE ON SCHEMA farmdesk TO farmdesk_tenant_executor;
GRANT CREATE ON SCHEMA farmdesk TO farmdesk_auth_executor;
SET ROLE farmdesk_auth_executor;
GRANT EXECUTE ON FUNCTION farmdesk.auth_actor(bytea) TO farmdesk_tenant_executor;
GRANT EXECUTE ON FUNCTION farmdesk.auth_issue_reset(bytea,uuid,bytea,text) TO farmdesk_tenant_executor;

CREATE FUNCTION farmdesk.tenant_single_membership(p_org uuid,p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1 FROM farmdesk.organization_memberships m
        WHERE m.organization_id = p_org AND m.user_id = p_user AND m.status = 'active'
    ) AND NOT EXISTS (
        SELECT 1 FROM farmdesk.organization_memberships m
        WHERE m.organization_id <> p_org AND m.user_id = p_user AND m.status = 'active'
    ) AND NOT EXISTS (
        SELECT 1 FROM farmdesk.organizations o WHERE o.owner_user_id = p_user
    ) AND NOT EXISTS (
        SELECT 1 FROM farmdesk.platform_admins a WHERE a.user_id = p_user AND a.status = 'active'
    );
$$;
REVOKE ALL ON FUNCTION farmdesk.tenant_single_membership(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.tenant_single_membership(uuid,uuid) TO farmdesk_tenant_executor;
RESET ROLE;
REVOKE CREATE ON SCHEMA farmdesk FROM farmdesk_auth_executor;
GRANT EXECUTE ON FUNCTION farmdesk.request_organization_id(),
    farmdesk.request_user_id(), farmdesk.declared_farm_area(text,text) TO farmdesk_tenant_executor;

GRANT SELECT ON farmdesk.organizations, farmdesk.organization_memberships, farmdesk.roles,
    farmdesk.role_permissions, farmdesk.farms, farmdesk.farm_memberships TO farmdesk_tenant_executor;
GRANT UPDATE (name, contact_email, updated_at) ON farmdesk.organizations TO farmdesk_tenant_executor;
GRANT INSERT (organization_id, name, total_area_m2, area_display_unit, locality, district,
    region, country_code, latitude, longitude, timezone, create_request_id),
    UPDATE (name, total_area_m2, area_display_unit, locality, district, region, country_code,
    latitude, longitude, timezone, status, updated_at) ON farmdesk.farms TO farmdesk_tenant_executor;
GRANT INSERT (event_type, actor_user_id, organization_id, farm_id)
    ON farmdesk.auth_events TO farmdesk_tenant_executor;
ALTER TABLE farmdesk.auth_events ADD COLUMN tenant_role_id uuid REFERENCES farmdesk.roles(id);
GRANT INSERT (subject_user_id,tenant_role_id), SELECT (id,event_type,actor_user_id,subject_user_id,organization_id,farm_id,occurred_at,tenant_role_id)
    ON farmdesk.auth_events TO farmdesk_tenant_executor;
GRANT SELECT (id,mobile_number,status) ON farmdesk.users TO farmdesk_tenant_executor;
GRANT SELECT ON farmdesk.permissions TO farmdesk_tenant_executor;
GRANT INSERT (organization_id,scope,code,name), UPDATE (name,updated_at) ON farmdesk.roles TO farmdesk_tenant_executor;
GRANT INSERT (organization_id,role_id,scope,permission_code,organization_role_grant), DELETE
    ON farmdesk.role_permissions TO farmdesk_tenant_executor;
GRANT UPDATE (role_id,status,updated_at) ON farmdesk.organization_memberships TO farmdesk_tenant_executor;
GRANT INSERT (organization_id,farm_id,user_id), UPDATE (status,updated_at)
    ON farmdesk.farm_memberships TO farmdesk_tenant_executor;

CREATE POLICY tenant_executor_organization ON farmdesk.organizations TO farmdesk_tenant_executor
    USING (id = (SELECT farmdesk.request_organization_id()) AND status = 'active')
    WITH CHECK (id = (SELECT farmdesk.request_organization_id()) AND status = 'active');
CREATE POLICY tenant_executor_memberships ON farmdesk.organization_memberships TO farmdesk_tenant_executor
    USING (organization_id = (SELECT farmdesk.request_organization_id()));
CREATE POLICY tenant_executor_roles ON farmdesk.roles FOR SELECT TO farmdesk_tenant_executor
    USING (organization_id IS NULL OR organization_id = (SELECT farmdesk.request_organization_id()));
CREATE POLICY tenant_executor_roles_insert ON farmdesk.roles FOR INSERT TO farmdesk_tenant_executor
    WITH CHECK (organization_id = (SELECT farmdesk.request_organization_id()) AND scope = 'organization' AND left(code,7) = 'custom_');
CREATE POLICY tenant_executor_roles_update ON farmdesk.roles FOR UPDATE TO farmdesk_tenant_executor
    USING (organization_id = (SELECT farmdesk.request_organization_id()) AND left(code,7) = 'custom_');
CREATE POLICY tenant_executor_role_permissions ON farmdesk.role_permissions FOR SELECT TO farmdesk_tenant_executor
    USING (organization_id IS NULL OR organization_id = (SELECT farmdesk.request_organization_id()));
CREATE POLICY tenant_executor_role_permissions_insert ON farmdesk.role_permissions FOR INSERT TO farmdesk_tenant_executor
    WITH CHECK (organization_id = (SELECT farmdesk.request_organization_id()) AND EXISTS (
        SELECT 1 FROM farmdesk.roles r WHERE r.id = role_id AND left(r.code,7) = 'custom_'
    ));
CREATE POLICY tenant_executor_role_permissions_delete ON farmdesk.role_permissions FOR DELETE TO farmdesk_tenant_executor
    USING (organization_id = (SELECT farmdesk.request_organization_id()) AND EXISTS (
        SELECT 1 FROM farmdesk.roles r WHERE r.id = role_id AND left(r.code,7) = 'custom_'
    ));
CREATE POLICY tenant_executor_member_identities ON farmdesk.users FOR SELECT TO farmdesk_tenant_executor
    USING (EXISTS (SELECT 1 FROM farmdesk.organization_memberships m WHERE m.user_id = users.id));
CREATE POLICY tenant_executor_audit_read ON farmdesk.auth_events FOR SELECT TO farmdesk_tenant_executor
    USING (organization_id = (SELECT farmdesk.request_organization_id()));
CREATE POLICY tenant_executor_farms ON farmdesk.farms TO farmdesk_tenant_executor
    USING (organization_id = (SELECT farmdesk.request_organization_id()))
    WITH CHECK (organization_id = (SELECT farmdesk.request_organization_id()));
CREATE POLICY tenant_executor_assignments ON farmdesk.farm_memberships TO farmdesk_tenant_executor
    USING (organization_id = (SELECT farmdesk.request_organization_id()));
CREATE POLICY tenant_executor_audit ON farmdesk.auth_events FOR INSERT TO farmdesk_tenant_executor
    WITH CHECK (organization_id = (SELECT farmdesk.request_organization_id())
       AND actor_user_id = (SELECT farmdesk.request_user_id()));

ALTER TABLE farmdesk.auth_events DROP CONSTRAINT auth_events_event_type_check,
    ADD CONSTRAINT auth_events_event_type_check CHECK (event_type IN (
        'login_succeeded', 'login_failed', 'logout', 'session_revoked', 'password_changed',
        'invitation_issued', 'invitation_accepted', 'invitation_revoked', 'security_operation_rejected',
        'password_reset_issued', 'password_reset_completed', 'password_reset_revoked',
        'account_disabled', 'platform_admin_granted', 'platform_admin_revoked',
        'organization_created', 'organization_updated', 'organization_suspended', 'organization_reactivated',
        'account_reactivated', 'platform_recovery_authorized', 'tenant_profile_updated',
        'farm_created', 'farm_updated', 'farm_archived', 'farm_restored', 'tenant_role_created',
        'tenant_role_updated', 'tenant_member_updated', 'tenant_role_assigned', 'tenant_farm_assignments_updated',
        'tenant_member_deactivated', 'tenant_member_reactivated', 'tenant_recovery_issued',
        'tenant_invitation_issued', 'tenant_invitation_accepted', 'tenant_invitation_revoked', 'tenant_invitation_replaced'
    ));

INSERT INTO farmdesk.permissions (code, scope, description)
VALUES ('farm.lifecycle.manage', 'farm', 'Archive and restore assigned farms'),
    ('organization.audit.read', 'organization', 'Read tenant security audit events');

SET ROLE farmdesk_tenant_executor;

CREATE FUNCTION farmdesk.tenant_role_delegable(p_role uuid,p_owner boolean,p_grants text[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1 FROM farmdesk.roles r
        WHERE r.id = p_role AND r.organization_id = farmdesk.request_organization_id()
          AND r.scope = 'organization' AND r.status = 'active'
          AND (p_owner OR NOT EXISTS (
              SELECT 1 FROM farmdesk.role_permissions rp WHERE rp.role_id = r.id AND (
                  NOT (rp.permission_code = ANY(p_grants))
                  OR rp.permission_code IN ('organization.roles.manage','organization.members.manage')
              )
          ))
    );
$$;
REVOKE ALL ON FUNCTION farmdesk.tenant_role_delegable(uuid,boolean,text[]) FROM PUBLIC;

CREATE FUNCTION farmdesk.tenant_request(p_session bytea, p_org uuid, p_action text, p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    actor uuid;
    organization farmdesk.organizations%ROWTYPE;
    membership farmdesk.organization_memberships%ROWTYPE;
    farm farmdesk.farms%ROWTYPE;
    selected_farm_id uuid;
    request_id uuid := (p_input->>'requestId')::uuid;
    grants text[];
    is_owner boolean;
    required_permission text;
    audit_type text;
    created boolean;
    result jsonb;
    unit text;
    target_id uuid := (p_input->>'id')::uuid;
    target_membership farmdesk.organization_memberships%ROWTYPE;
    target_role farmdesk.roles%ROWTYPE;
    chosen_role_id uuid := (p_input->>'roleId')::uuid;
    farm_ids uuid[];
    requested_grants text[];
    subject_id uuid;
    audit_role_id uuid;
    invitee record;
    issued timestamptz;
    link_expiry timestamptz;
    page_size integer := least(greatest(coalesce((p_input->>'limit')::integer, 25), 1), 100);
    page_offset integer := least(greatest(coalesce((p_input->>'offset')::integer, 0), 0), 1000000);
BEGIN
    IF p_action IN ('edit_organization','create_farm','edit_farm','archive_farm','restore_farm',
        'edit_member','deactivate_member','reactivate_member','create_role','edit_role','recover_member',
        'issue_invitation','revoke_invitation') THEN
        PERFORM pg_advisory_xact_lock(624293100251);
    ELSE
        PERFORM pg_advisory_xact_lock_shared(624293100251);
    END IF;

    actor := farmdesk.auth_actor(p_session);
    IF actor IS NULL THEN RETURN '{"error":"SIGN_IN_REQUIRED"}'; END IF;
    PERFORM set_config('farmdesk.organization_id', p_org::text, true);
    PERFORM set_config('farmdesk.user_id', actor::text, true);

    SELECT * INTO organization FROM farmdesk.organizations WHERE id = p_org AND status = 'active';
    SELECT * INTO membership FROM farmdesk.organization_memberships
        WHERE organization_id = p_org AND user_id = actor AND status = 'active';
    IF organization.id IS NULL OR membership.user_id IS NULL THEN
        RETURN '{"error":"FORBIDDEN"}';
    END IF;

    is_owner := organization.owner_user_id = actor;
    IF NOT is_owner AND NOT EXISTS (
        SELECT 1 FROM farmdesk.roles WHERE id = membership.role_id AND organization_id = p_org AND status = 'active'
    ) THEN RETURN '{"error":"FORBIDDEN"}'; END IF;
    SELECT coalesce(array_agg(permission_code ORDER BY permission_code), ARRAY[]::text[])
    INTO grants
    FROM farmdesk.role_permissions AS rp
    JOIN farmdesk.roles AS r ON r.id = rp.role_id AND r.status = 'active'
    WHERE r.id = membership.role_id AND r.organization_id = p_org;

    required_permission := CASE p_action
        WHEN 'overview' THEN 'organization.profile.read'
        WHEN 'edit_organization' THEN 'organization.profile.update'
        WHEN 'create_farm' THEN 'organization.farms.create'
        WHEN 'farms' THEN 'farm.profile.read'
        WHEN 'farm' THEN 'farm.profile.read'
        WHEN 'edit_farm' THEN 'farm.profile.update'
        WHEN 'archive_farm' THEN 'farm.lifecycle.manage'
        WHEN 'restore_farm' THEN 'farm.lifecycle.manage'
        WHEN 'members' THEN 'organization.members.manage'
        WHEN 'member' THEN 'organization.members.manage'
        WHEN 'edit_member' THEN 'organization.members.manage'
        WHEN 'deactivate_member' THEN 'organization.members.manage'
        WHEN 'reactivate_member' THEN 'organization.members.manage'
        WHEN 'recover_member' THEN 'organization.members.manage'
        WHEN 'invitations' THEN 'organization.members.manage'
        WHEN 'issue_invitation' THEN 'organization.members.manage'
        WHEN 'revoke_invitation' THEN 'organization.members.manage'
        WHEN 'roles' THEN 'organization.roles.manage'
        WHEN 'assignable_roles' THEN 'organization.members.manage'
        WHEN 'assignment_farms' THEN 'organization.members.manage'
        WHEN 'role' THEN 'organization.roles.manage'
        WHEN 'permissions' THEN 'organization.roles.manage'
        WHEN 'create_role' THEN 'organization.roles.manage'
        WHEN 'edit_role' THEN 'organization.roles.manage'
        WHEN 'audit' THEN 'organization.audit.read'
    END;
    IF p_action <> 'organization' AND required_permission IS NULL THEN RETURN '{"error":"INVALID"}'; END IF;
    IF NOT is_owner AND NOT coalesce(required_permission = ANY(grants), p_action = 'organization') THEN
        RETURN '{"error":"FORBIDDEN"}';
    END IF;

    IF p_action IN ('edit_farm', 'archive_farm', 'restore_farm', 'farm') THEN
        selected_farm_id := target_id;
        SELECT * INTO farm FROM farmdesk.farms AS f
        WHERE f.id = selected_farm_id AND f.organization_id = p_org AND (is_owner OR EXISTS (
            SELECT 1 FROM farmdesk.farm_memberships AS fm
            WHERE fm.organization_id = p_org AND fm.farm_id = f.id
              AND fm.user_id = actor AND fm.status = 'active'
        ));
        IF NOT FOUND THEN RETURN '{"error":"NOT_FOUND"}'; END IF;
    END IF;

    IF p_action IN ('member','edit_member','deactivate_member','reactivate_member','recover_member') THEN
        SELECT * INTO target_membership FROM farmdesk.organization_memberships
            WHERE organization_id = p_org AND user_id = target_id;
        IF NOT FOUND THEN RETURN '{"error":"NOT_FOUND"}'; END IF;
        IF p_action <> 'member' AND (
            target_id IN (actor, organization.owner_user_id)
            OR NOT farmdesk.tenant_role_delegable(target_membership.role_id,is_owner,grants)
            OR (NOT is_owner AND EXISTS (
                SELECT 1 FROM farmdesk.farm_memberships target
                WHERE target.organization_id = p_org AND target.user_id = target_id AND target.status = 'active'
                  AND NOT EXISTS (SELECT 1 FROM farmdesk.farm_memberships held WHERE held.organization_id = p_org
                    AND held.user_id = actor AND held.farm_id = target.farm_id AND held.status = 'active')
            ))
        ) THEN RETURN '{"error":"FORBIDDEN"}'; END IF;
        subject_id := target_id;
    END IF;

    CASE p_action
        WHEN 'organization' THEN
            RETURN jsonb_build_object('id', organization.id, 'name', organization.name,
                'isOwner', is_owner, 'permissions', grants) ||
                CASE WHEN is_owner OR 'organization.profile.read' = ANY(grants)
                          OR 'organization.profile.update' = ANY(grants)
                THEN jsonb_build_object('email', organization.contact_email, 'country', organization.country_code,
                    'currency', organization.default_currency, 'type', organization.organization_type)
                ELSE '{}'::jsonb END;
        WHEN 'edit_organization' THEN
            UPDATE farmdesk.organizations SET
                name = coalesce(p_input->>'name', name),
                contact_email = CASE WHEN p_input ? 'email' THEN p_input->>'email' ELSE contact_email END,
                updated_at = clock_timestamp()
            WHERE id = p_org;
            audit_type := 'tenant_profile_updated';
        WHEN 'overview' THEN
            SELECT jsonb_build_object('activeFarms', count(*),
                'knownAreaM2', sum(f.total_area_m2)::text,
                'unknownAreas', count(*) FILTER (WHERE f.total_area_m2 IS NULL))
            INTO result FROM farmdesk.farms AS f
            WHERE f.organization_id = p_org AND f.status = 'active' AND (is_owner OR (
                'farm.profile.read' = ANY(grants) AND EXISTS (
                    SELECT 1 FROM farmdesk.farm_memberships AS fm
                    WHERE fm.organization_id = p_org AND fm.farm_id = f.id
                      AND fm.user_id = actor AND fm.status = 'active'
                )
            ));
            RETURN result;
        WHEN 'farms' THEN
            SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY page.name, page.id), '[]'::jsonb)
            INTO result FROM (
                SELECT f.id, f.name, f.status, f.locality, f.total_area_m2::text AS "areaM2",
                    f.area_display_unit AS "areaUnit"
                FROM farmdesk.farms AS f
                WHERE f.organization_id = p_org AND f.status = coalesce(p_input->>'status', 'active')
                AND (p_input->>'search' IS NULL OR strpos(lower(f.name), lower(p_input->>'search')) > 0)
                AND (is_owner OR EXISTS (
                    SELECT 1 FROM farmdesk.farm_memberships AS fm
                    WHERE fm.organization_id = p_org AND fm.farm_id = f.id
                      AND fm.user_id = actor AND fm.status = 'active'
                ))
                ORDER BY f.name, f.id LIMIT page_size + 1 OFFSET page_offset
            ) AS page;
            RETURN result;
        WHEN 'farm' THEN
            RETURN to_jsonb(farm) - 'create_request_id' - 'total_area_m2' ||
                jsonb_build_object('areaM2', farm.total_area_m2::text);
        WHEN 'create_farm' THEN
            IF request_id IS NULL THEN RETURN '{"error":"INVALID"}'; END IF;
            unit := coalesce(p_input->>'areaUnit', 'acre');
            INSERT INTO farmdesk.farms (organization_id, name, total_area_m2, area_display_unit,
                locality, district, region, country_code, latitude, longitude, timezone, create_request_id)
            VALUES (p_org, p_input->>'name', farmdesk.declared_farm_area(p_input->>'area', unit), unit,
                p_input->>'locality', p_input->>'district', p_input->>'region',
                coalesce(p_input->>'country', organization.country_code),
                (p_input->>'latitude')::numeric, (p_input->>'longitude')::numeric,
                coalesce(p_input->>'timezone', 'Asia/Kolkata'), request_id)
            ON CONFLICT (organization_id, create_request_id) DO NOTHING RETURNING id INTO selected_farm_id;
            created := FOUND;
            IF NOT created THEN
                SELECT id INTO selected_farm_id FROM farmdesk.farms WHERE organization_id = p_org AND create_request_id = request_id;
            ELSE
                audit_type := 'farm_created';
            END IF;
        WHEN 'edit_farm' THEN
            IF farm.status <> 'active' THEN RETURN '{"error":"CONFLICT"}'; END IF;
            unit := coalesce(p_input->>'areaUnit', farm.area_display_unit);
            UPDATE farmdesk.farms SET
                name = coalesce(p_input->>'name', name),
                total_area_m2 = CASE WHEN p_input ? 'area' THEN farmdesk.declared_farm_area(p_input->>'area', unit) ELSE total_area_m2 END,
                area_display_unit = unit,
                locality = CASE WHEN p_input ? 'locality' THEN p_input->>'locality' ELSE locality END,
                district = CASE WHEN p_input ? 'district' THEN p_input->>'district' ELSE district END,
                region = CASE WHEN p_input ? 'region' THEN p_input->>'region' ELSE region END,
                country_code = coalesce(p_input->>'country', country_code),
                latitude = CASE WHEN p_input ? 'latitude' THEN (p_input->>'latitude')::numeric ELSE latitude END,
                longitude = CASE WHEN p_input ? 'longitude' THEN (p_input->>'longitude')::numeric ELSE longitude END,
                timezone = coalesce(p_input->>'timezone', timezone),
                updated_at = clock_timestamp()
            WHERE id = selected_farm_id AND organization_id = p_org;
            audit_type := 'farm_updated';
        WHEN 'archive_farm', 'restore_farm' THEN
            IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RETURN '{"error":"INVALID"}'; END IF;
            IF (farm.status = 'active') <> (p_action = 'archive_farm') THEN RETURN '{"error":"CONFLICT"}'; END IF;
            UPDATE farmdesk.farms SET status = CASE WHEN p_action = 'archive_farm' THEN 'archived' ELSE 'active' END,
                updated_at = clock_timestamp()
            WHERE id = selected_farm_id AND organization_id = p_org;
            audit_type := CASE WHEN p_action = 'archive_farm' THEN 'farm_archived' ELSE 'farm_restored' END;
        WHEN 'members' THEN
            SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY page.mobile, page.id), '[]'::jsonb)
            INTO result FROM (
                SELECT u.id, u.mobile_number AS mobile, m.status, r.id AS "roleId", r.name AS role,
                    u.id = organization.owner_user_id AS "isOwner"
                FROM farmdesk.organization_memberships m
                JOIN farmdesk.users u ON u.id = m.user_id
                JOIN farmdesk.roles r ON r.id = m.role_id
                WHERE m.organization_id = p_org
                  AND (p_input->>'status' IS NULL OR m.status = p_input->>'status')
                  AND (p_input->>'search' IS NULL OR strpos(u.mobile_number,p_input->>'search') > 0)
                ORDER BY u.mobile_number,u.id LIMIT page_size + 1 OFFSET page_offset
            ) page;
            RETURN result;
        WHEN 'member' THEN
            SELECT jsonb_build_object('id',u.id,'mobile',u.mobile_number,'status',target_membership.status,
                'userStatus',u.status,'roleId',target_membership.role_id,'isOwner',u.id = organization.owner_user_id,
                'recoveryEligible',u.status = 'active' AND target_membership.status = 'active'
                    AND farmdesk.tenant_single_membership(p_org,target_id),
                'manageable',target_id NOT IN (actor,organization.owner_user_id)
                    AND farmdesk.tenant_role_delegable(target_membership.role_id,is_owner,grants)
                    AND (is_owner OR NOT EXISTS (
                        SELECT 1 FROM farmdesk.farm_memberships target
                        WHERE target.organization_id = p_org AND target.user_id = target_id AND target.status = 'active'
                          AND NOT EXISTS (SELECT 1 FROM farmdesk.farm_memberships held WHERE held.organization_id = p_org
                            AND held.user_id = actor AND held.farm_id = target.farm_id AND held.status = 'active')
                    )),
                'farmIds',coalesce((
                    SELECT jsonb_agg(assignment.farm_id ORDER BY assignment.farm_id)
                    FROM (
                        SELECT fm.farm_id FROM farmdesk.farm_memberships fm
                        WHERE fm.organization_id = p_org AND fm.user_id = target_id AND fm.status = 'active'
                        ORDER BY fm.farm_id LIMIT 100
                    ) assignment
                ),'[]'::jsonb))
            INTO result FROM farmdesk.users u WHERE u.id = target_id;
            RETURN result;
        WHEN 'edit_member', 'reactivate_member', 'deactivate_member' THEN
            IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RETURN '{"error":"INVALID"}'; END IF;
            IF (target_membership.status = 'inactive') <> (p_action = 'reactivate_member') THEN
                RETURN '{"error":"CONFLICT"}';
            END IF;
            IF p_action <> 'deactivate_member' THEN
                IF chosen_role_id IS NULL OR jsonb_typeof(p_input->'farmIds') IS DISTINCT FROM 'array'
                  OR jsonb_array_length(p_input->'farmIds') > 100 THEN RETURN '{"error":"INVALID"}'; END IF;
                IF NOT farmdesk.tenant_role_delegable(chosen_role_id,is_owner,grants) THEN RETURN '{"error":"FORBIDDEN"}'; END IF;
                IF p_action = 'edit_member' AND (
                    SELECT count(*) FROM (SELECT 1 FROM farmdesk.farm_memberships fm WHERE fm.organization_id = p_org
                        AND fm.user_id = target_id AND fm.status = 'active' LIMIT 101) assignments
                ) > 100 THEN RETURN '{"error":"CONFLICT"}'; END IF;
                SELECT ARRAY(SELECT DISTINCT value::uuid FROM jsonb_array_elements_text(p_input->'farmIds')) INTO farm_ids;
                IF EXISTS (
                    SELECT 1 FROM unnest(farm_ids) choice(id)
                    WHERE NOT EXISTS (
                        SELECT 1 FROM farmdesk.farms f WHERE f.organization_id = p_org AND f.id = choice.id
                          AND (is_owner OR EXISTS (SELECT 1 FROM farmdesk.farm_memberships held
                            WHERE held.organization_id = p_org AND held.farm_id = f.id AND held.user_id = actor AND held.status = 'active'))
                          AND (
                            f.status = 'active' OR (p_action = 'edit_member' AND EXISTS (
                                SELECT 1 FROM farmdesk.farm_memberships fm
                                WHERE fm.organization_id = p_org AND fm.farm_id = f.id
                                   AND fm.user_id = target_id AND fm.status = 'active'
                            ))
                        )
                    )
                ) THEN RETURN '{"error":"INVALID"}'; END IF;
                IF NOT EXISTS (SELECT 1 FROM farmdesk.users WHERE id = target_id AND status = 'active') THEN
                    RETURN '{"error":"CONFLICT"}';
                END IF;
            ELSE
                farm_ids := ARRAY[]::uuid[];
                chosen_role_id := target_membership.role_id;
            END IF;

            UPDATE farmdesk.farm_memberships fm SET status = 'inactive', updated_at = clock_timestamp()
            WHERE fm.organization_id = p_org AND fm.user_id = target_id AND fm.status = 'active'
              AND NOT (fm.farm_id = ANY(farm_ids));
            INSERT INTO farmdesk.farm_memberships (organization_id, farm_id, user_id)
            SELECT p_org, id, target_id FROM unnest(farm_ids) choice(id)
            ON CONFLICT (farm_id,user_id) DO UPDATE SET status = 'active', updated_at = clock_timestamp()
            WHERE farm_memberships.status = 'inactive';
            UPDATE farmdesk.organization_memberships SET role_id = chosen_role_id,
                status = CASE WHEN p_action = 'deactivate_member' THEN 'inactive' ELSE 'active' END,
                updated_at = clock_timestamp()
            WHERE organization_id = p_org AND user_id = target_id;

            audit_type := CASE p_action
                WHEN 'deactivate_member' THEN 'tenant_member_deactivated'
                WHEN 'reactivate_member' THEN 'tenant_member_reactivated'
                ELSE 'tenant_member_updated'
            END;
            INSERT INTO farmdesk.auth_events (event_type,actor_user_id,organization_id,subject_user_id)
            VALUES ('tenant_farm_assignments_updated',actor,p_org,target_id);
            IF chosen_role_id <> target_membership.role_id THEN
                INSERT INTO farmdesk.auth_events (event_type,actor_user_id,organization_id,subject_user_id,tenant_role_id)
                VALUES ('tenant_role_assigned',actor,p_org,target_id,chosen_role_id);
            END IF;
        WHEN 'roles', 'assignable_roles' THEN
            SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY page.name,page.id), '[]'::jsonb) INTO result FROM (
                SELECT r.id,r.name,r.scope,r.organization_id IS NULL AS template,
                    left(r.code,7) = 'custom_' AS custom
                FROM farmdesk.roles r
                WHERE r.status = 'active' AND (
                    (p_input->'templates' = 'true'::jsonb AND r.organization_id IS NULL)
                    OR (p_input->'templates' IS DISTINCT FROM 'true'::jsonb AND r.organization_id = p_org AND r.scope = 'organization')
                )
                AND (p_action = 'roles' OR farmdesk.tenant_role_delegable(r.id,is_owner,grants))
                ORDER BY r.name,r.id LIMIT page_size + 1 OFFSET page_offset
            ) page;
            RETURN result;
        WHEN 'assignment_farms' THEN
            SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY page.name,page.id),'[]'::jsonb) INTO result
            FROM (SELECT f.id,f.name,f.status FROM farmdesk.farms f
                  WHERE f.organization_id = p_org AND f.status = coalesce(p_input->>'status','active')
                    AND (is_owner OR EXISTS (SELECT 1 FROM farmdesk.farm_memberships held
                        WHERE held.organization_id = p_org AND held.farm_id = f.id AND held.user_id = actor AND held.status = 'active'))
                  ORDER BY f.name,f.id LIMIT page_size + 1 OFFSET page_offset) page;
            RETURN result;
        WHEN 'permissions' THEN
            RETURN (SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.scope,p.code),'[]'::jsonb) FROM farmdesk.permissions p
                    WHERE p.scope IN ('organization','farm') AND p.code <> 'farm.members.manage'
                      AND (is_owner OR (p.code = ANY(grants) AND
                        p.code NOT IN ('organization.roles.manage','organization.members.manage'))));
        WHEN 'role' THEN
            SELECT jsonb_build_object('id',r.id,'name',r.name,'template',r.organization_id IS NULL,
                'custom',left(r.code,7) = 'custom_','permissions',coalesce((
                    SELECT jsonb_agg(rp.permission_code ORDER BY rp.permission_code)
                    FROM farmdesk.role_permissions rp WHERE rp.role_id = r.id
                ),'[]'::jsonb),'editable',left(r.code,7) = 'custom_' AND farmdesk.tenant_role_delegable(r.id,is_owner,grants)
                    AND (is_owner OR membership.role_id <> r.id))
            INTO result FROM farmdesk.roles r
            WHERE r.id = target_id AND r.status = 'active'
                AND (r.organization_id IS NULL OR (r.organization_id = p_org AND r.scope = 'organization'));
            RETURN coalesce(result,'{"error":"NOT_FOUND"}'::jsonb);
        WHEN 'create_role', 'edit_role' THEN
            IF p_action = 'create_role' THEN
                SELECT * INTO target_role FROM farmdesk.roles
                WHERE id = (p_input->>'templateId')::uuid AND organization_id IS NULL AND status = 'active';
                IF NOT FOUND THEN RETURN '{"error":"INVALID"}'; END IF;
            ELSE
                SELECT * INTO target_role FROM farmdesk.roles r
                WHERE r.id = target_id AND r.organization_id = p_org
                  AND r.scope = 'organization' AND left(r.code,7) = 'custom_' AND r.status = 'active';
                IF NOT FOUND THEN RETURN '{"error":"NOT_FOUND"}'; END IF;
                IF NOT farmdesk.tenant_role_delegable(target_id,is_owner,grants) OR (NOT is_owner AND membership.role_id = target_id)
                THEN RETURN '{"error":"FORBIDDEN"}'; END IF;
                IF NOT is_owner AND EXISTS (
                    SELECT 1 FROM farmdesk.organization_memberships m
                    JOIN farmdesk.farm_memberships target
                      ON target.organization_id = m.organization_id AND target.user_id = m.user_id AND target.status = 'active'
                    WHERE m.organization_id = p_org AND m.role_id = target_id AND m.status = 'active'
                      AND NOT EXISTS (SELECT 1 FROM farmdesk.farm_memberships held WHERE held.organization_id = p_org
                          AND held.user_id = actor AND held.farm_id = target.farm_id AND held.status = 'active')
                ) THEN RETURN '{"error":"FORBIDDEN"}'; END IF;
            END IF;

            IF p_input ? 'permissions' THEN
                IF jsonb_typeof(p_input->'permissions') IS DISTINCT FROM 'array'
                  OR jsonb_array_length(p_input->'permissions') > 50 THEN RETURN '{"error":"INVALID"}'; END IF;
                SELECT ARRAY(SELECT DISTINCT value FROM jsonb_array_elements_text(p_input->'permissions')) INTO requested_grants;
            ELSE
                SELECT ARRAY(SELECT rp.permission_code FROM farmdesk.role_permissions rp
                    WHERE rp.role_id = target_role.id AND rp.permission_code <> 'farm.members.manage') INTO requested_grants;
            END IF;
            IF EXISTS (
                SELECT 1 FROM unnest(requested_grants) requested(code)
                WHERE NOT EXISTS (SELECT 1 FROM farmdesk.permissions p
                    WHERE p.code = requested.code AND p.scope IN ('organization','farm') AND p.code <> 'farm.members.manage')
            ) THEN RETURN '{"error":"INVALID"}'; END IF;
            IF NOT is_owner AND (
                NOT requested_grants <@ grants OR
                requested_grants && ARRAY['organization.roles.manage','organization.members.manage']
            ) THEN RETURN '{"error":"FORBIDDEN"}'; END IF;

            IF p_action = 'create_role' THEN
                INSERT INTO farmdesk.roles (organization_id,scope,code,name)
                VALUES (p_org,'organization','custom_' || replace(gen_random_uuid()::text,'-',''),p_input->>'name')
                RETURNING id INTO target_id;
                audit_type := 'tenant_role_created';
            ELSE
                UPDATE farmdesk.roles SET name = coalesce(p_input->>'name',name), updated_at = clock_timestamp()
                WHERE id = target_id AND organization_id = p_org;
                DELETE FROM farmdesk.role_permissions rp WHERE rp.role_id = target_id AND rp.organization_id = p_org;
                audit_type := 'tenant_role_updated';
            END IF;
            INSERT INTO farmdesk.role_permissions (organization_id,role_id,scope,permission_code,organization_role_grant)
            SELECT p_org,target_id,p.scope,p.code,p.scope = 'farm'
            FROM farmdesk.permissions p WHERE p.code = ANY(requested_grants);
            audit_role_id := target_id;
        WHEN 'invitations' THEN
            SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY page."createdAt" DESC,page.id DESC),'[]'::jsonb)
            INTO result FROM (
                SELECT i.id,i.intended_mobile_number AS mobile,i.role_id AS "roleId",r.name AS role,
                    CASE WHEN i.status = 'pending' AND i.expires_at <= clock_timestamp() THEN 'expired' ELSE i.status END AS status,
                    i.created_at AS "createdAt",i.expires_at AS "expiresAt"
                FROM farmdesk.invitations i JOIN farmdesk.roles r ON r.id = i.role_id
                WHERE i.organization_id = p_org AND i.kind = 'organization_member'
                ORDER BY i.created_at DESC,i.id DESC LIMIT page_size + 1 OFFSET page_offset
            ) page;
            RETURN result;
        WHEN 'issue_invitation' THEN
            IF chosen_role_id IS NULL OR jsonb_typeof(p_input->'farmIds') IS DISTINCT FROM 'array'
              OR jsonb_array_length(p_input->'farmIds') > 100 THEN RETURN '{"error":"INVALID"}'; END IF;
            IF NOT farmdesk.tenant_role_delegable(chosen_role_id,is_owner,grants) THEN RETURN '{"error":"FORBIDDEN"}'; END IF;
            SELECT ARRAY(SELECT DISTINCT value::uuid FROM jsonb_array_elements_text(p_input->'farmIds')) INTO farm_ids;
            IF EXISTS (SELECT 1 FROM unnest(farm_ids) choice(id) WHERE NOT EXISTS (
                SELECT 1 FROM farmdesk.farms f WHERE f.id = choice.id AND f.organization_id = p_org AND f.status = 'active'
                  AND (is_owner OR EXISTS (SELECT 1 FROM farmdesk.farm_memberships held
                      WHERE held.organization_id = p_org AND held.farm_id = f.id AND held.user_id = actor AND held.status = 'active'))
            )) THEN RETURN '{"error":"INVALID"}'; END IF;
            SELECT * INTO invitee FROM farmdesk.tenant_invitee(p_input->>'mobile');
            subject_id := invitee.id;
            IF subject_id = actor OR invitee.status = 'disabled' THEN RETURN '{"error":"CONFLICT"}'; END IF;
            SELECT * INTO target_membership FROM farmdesk.organization_memberships
            WHERE organization_id = p_org AND user_id = subject_id;
            IF target_membership.status = 'active' THEN RETURN '{"error":"CONFLICT"}'; END IF;
            IF target_membership.role_id IS NOT NULL AND NOT farmdesk.tenant_role_delegable(target_membership.role_id,is_owner,grants)
              THEN RETURN '{"error":"FORBIDDEN"}'; END IF;

            IF EXISTS (SELECT 1 FROM farmdesk.invitations i WHERE i.organization_id = p_org
                AND i.intended_mobile_number = p_input->>'mobile' AND i.status = 'pending') THEN
                IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RETURN '{"error":"CONFLICT"}'; END IF;
                IF EXISTS (SELECT 1 FROM farmdesk.invitations i WHERE i.organization_id = p_org
                    AND i.intended_mobile_number = p_input->>'mobile' AND i.status = 'pending'
                    AND NOT farmdesk.tenant_role_delegable(i.role_id,is_owner,grants))
                THEN RETURN '{"error":"FORBIDDEN"}'; END IF;
                UPDATE farmdesk.invitations SET status = 'revoked', revoked_at = clock_timestamp()
                WHERE organization_id = p_org AND intended_mobile_number = p_input->>'mobile' AND status = 'pending';
                INSERT INTO farmdesk.auth_events (event_type,actor_user_id,organization_id,subject_user_id)
                VALUES ('tenant_invitation_replaced',actor,p_org,subject_id);
            END IF;

            issued := clock_timestamp();
            link_expiry := issued + interval '168 hours';
            INSERT INTO farmdesk.invitations (kind,organization_id,role_id,created_by_user_id,intended_mobile_number,
                intended_user_id,token_hash,created_at,expires_at,tenant_permission_snapshot,tenant_membership_revision)
            VALUES ('organization_member',p_org,chosen_role_id,actor,p_input->>'mobile',subject_id,decode(p_input->>'digest','hex'),
                issued,link_expiry, ARRAY(
                    SELECT rp.permission_code FROM farmdesk.role_permissions rp
                    WHERE rp.role_id = chosen_role_id ORDER BY rp.permission_code
                ),target_membership.updated_at)
            RETURNING id INTO target_id;
            INSERT INTO farmdesk.invitation_farm_assignments (organization_id,invitation_id,farm_id)
            SELECT p_org,target_id,id FROM unnest(farm_ids) choice(id);
            audit_type := 'tenant_invitation_issued';
            created := true;
        WHEN 'revoke_invitation' THEN
            IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RETURN '{"error":"INVALID"}'; END IF;
            SELECT i.role_id,i.intended_user_id INTO chosen_role_id,subject_id
            FROM farmdesk.invitations i WHERE i.organization_id = p_org AND i.id = target_id AND i.status = 'pending';
            IF NOT FOUND THEN RETURN '{"error":"NOT_FOUND"}'; END IF;
            IF NOT farmdesk.tenant_role_delegable(chosen_role_id,is_owner,grants) THEN RETURN '{"error":"FORBIDDEN"}'; END IF;
            UPDATE farmdesk.invitations SET status = 'revoked', revoked_at = clock_timestamp()
            WHERE organization_id = p_org AND id = target_id;
            audit_type := 'tenant_invitation_revoked';
        WHEN 'recover_member' THEN
            IF p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb OR p_input->'verified' IS DISTINCT FROM 'true'::jsonb
              OR NOT farmdesk.tenant_single_membership(p_org,target_id) THEN RETURN '{"error":"FORBIDDEN"}'; END IF;
            IF NOT farmdesk.auth_issue_reset(p_session,target_id,decode(p_input->>'digest','hex'),p_input->>'reference')
            THEN RETURN '{"error":"FORBIDDEN"}'; END IF;
            link_expiry := farmdesk.tenant_scope_reset(decode(p_input->>'digest','hex'),p_org,actor,target_id);
            audit_type := 'tenant_recovery_issued';
            created := true;
        WHEN 'audit' THEN
            SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY page."occurredAt" DESC,page.id DESC),'[]'::jsonb)
            INTO result FROM (
                SELECT id,event_type AS event,actor_user_id AS "actorId",subject_user_id AS "subjectId",
                    e.farm_id AS "farmId",tenant_role_id AS "roleId",occurred_at AS "occurredAt"
                FROM farmdesk.auth_events e WHERE e.organization_id = p_org
                  AND (left(e.event_type,7) = 'tenant_' OR left(e.event_type,5) = 'farm_')
                ORDER BY occurred_at DESC,id DESC LIMIT page_size + 1 OFFSET page_offset
            ) page;
            RETURN result;
    END CASE;
    IF audit_type IS NOT NULL THEN
        INSERT INTO farmdesk.auth_events (event_type, actor_user_id, organization_id, farm_id, subject_user_id,tenant_role_id)
        VALUES (audit_type, actor, p_org, selected_farm_id, subject_id,audit_role_id);
    END IF;
    RETURN jsonb_strip_nulls(jsonb_build_object('id', coalesce(selected_farm_id, target_id, p_org),
        'created', created, 'expiresAt', link_expiry));
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.tenant_request(bytea, uuid, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.tenant_request(bytea, uuid, text, jsonb) TO farmdesk_app;
RESET ROLE;
REVOKE CREATE ON SCHEMA farmdesk FROM farmdesk_tenant_executor;

-- Invitation-scoped assignments use the same tenant keys as farm membership.
ALTER TABLE farmdesk.invitations
    ADD COLUMN tenant_permission_snapshot text[],
    ADD COLUMN tenant_membership_revision timestamptz,
    ADD CONSTRAINT invitations_tenant_key UNIQUE (organization_id,id);
CREATE INDEX tenant_pending_invitation_idx ON farmdesk.invitations (organization_id,intended_mobile_number)
    WHERE kind = 'organization_member' AND status = 'pending';

CREATE TABLE farmdesk.invitation_farm_assignments (
    organization_id uuid NOT NULL,
    invitation_id uuid NOT NULL,
    farm_id uuid NOT NULL,
    PRIMARY KEY (invitation_id,farm_id),
    FOREIGN KEY (organization_id,invitation_id) REFERENCES farmdesk.invitations (organization_id,id),
    FOREIGN KEY (organization_id,farm_id) REFERENCES farmdesk.farms (organization_id,id)
);
ALTER TABLE farmdesk.invitation_farm_assignments ENABLE ROW LEVEL SECURITY;
CREATE POLICY invitation_assignment_auth_read ON farmdesk.invitation_farm_assignments
    FOR SELECT TO farmdesk_auth_executor USING (true);
CREATE POLICY invitation_assignment_tenant ON farmdesk.invitation_farm_assignments TO farmdesk_tenant_executor
    USING (organization_id = (SELECT farmdesk.request_organization_id()));

GRANT SELECT ON farmdesk.invitation_farm_assignments TO farmdesk_auth_executor;
GRANT SELECT, INSERT ON farmdesk.invitation_farm_assignments TO farmdesk_tenant_executor;
GRANT INSERT (organization_id,farm_id,user_id), UPDATE (status,updated_at)
    ON farmdesk.farm_memberships TO farmdesk_auth_executor;
CREATE POLICY auth_invitation_assignment_insert ON farmdesk.farm_memberships
    FOR INSERT TO farmdesk_auth_executor WITH CHECK (true);
CREATE POLICY auth_invitation_assignment_update ON farmdesk.farm_memberships
    FOR UPDATE TO farmdesk_auth_executor USING (true) WITH CHECK (true);

GRANT SELECT (id,kind,organization_id,role_id,created_by_user_id,intended_mobile_number,intended_user_id,status,
    created_at,expires_at,revoked_at), INSERT (kind,organization_id,role_id,created_by_user_id,intended_mobile_number,
    intended_user_id,token_hash,created_at,expires_at,tenant_permission_snapshot,tenant_membership_revision),
    UPDATE (status,revoked_at) ON farmdesk.invitations TO farmdesk_tenant_executor;
CREATE POLICY invitation_tenant_executor ON farmdesk.invitations TO farmdesk_tenant_executor
    USING (organization_id = (SELECT farmdesk.request_organization_id()) AND kind = 'organization_member');

GRANT CREATE ON SCHEMA farmdesk TO farmdesk_auth_executor;
SET ROLE farmdesk_auth_executor;

-- All employee issuance now goes through the tenant operation so that an
-- invitation always captures the proposed role and assignment decision.
REVOKE EXECUTE ON FUNCTION farmdesk.auth_issue_invitation(bytea,bytea,text,uuid,uuid,text,text,text),
    farmdesk.auth_revoke_invitation(bytea,uuid) FROM farmdesk_app;

CREATE FUNCTION farmdesk.tenant_invitee(p_mobile text) RETURNS TABLE (id uuid, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
    SELECT u.id,u.status FROM farmdesk.users u WHERE u.mobile_number = p_mobile;
$$;
REVOKE ALL ON FUNCTION farmdesk.tenant_invitee(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.tenant_invitee(text) TO farmdesk_tenant_executor;

CREATE FUNCTION farmdesk.tenant_invitation_eligible(p_invite farmdesk.invitations) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
    SELECT p_invite.tenant_permission_snapshot IS NOT NULL
       AND p_invite.tenant_permission_snapshot = ARRAY(
           SELECT rp.permission_code FROM farmdesk.role_permissions rp
           WHERE rp.role_id = p_invite.role_id ORDER BY rp.permission_code
       )
       AND NOT EXISTS (
           SELECT 1 FROM farmdesk.users u
           WHERE u.mobile_number = p_invite.intended_mobile_number AND (
               u.status <> 'active' OR (p_invite.intended_user_id IS NOT NULL AND u.id <> p_invite.intended_user_id)
               OR EXISTS (SELECT 1 FROM farmdesk.organization_memberships m
                   WHERE m.organization_id = p_invite.organization_id AND m.user_id = u.id AND m.status = 'active')
           )
       )
       AND p_invite.tenant_membership_revision IS NOT DISTINCT FROM (
           SELECT m.updated_at FROM farmdesk.organization_memberships m
           JOIN farmdesk.users u ON u.id = m.user_id
           WHERE m.organization_id = p_invite.organization_id AND u.mobile_number = p_invite.intended_mobile_number
       )
       AND NOT EXISTS (
           SELECT 1 FROM farmdesk.invitation_farm_assignments a
           JOIN farmdesk.farms f ON f.id = a.farm_id AND f.organization_id = a.organization_id
           WHERE a.invitation_id = p_invite.id AND (f.status <> 'active' OR NOT EXISTS (
               SELECT 1 FROM farmdesk.organizations o WHERE o.id = a.organization_id AND (
                   o.owner_user_id = p_invite.created_by_user_id OR EXISTS (
                       SELECT 1 FROM farmdesk.farm_memberships fm WHERE fm.organization_id = a.organization_id
                           AND fm.farm_id = a.farm_id AND fm.user_id = p_invite.created_by_user_id AND fm.status = 'active'
                   )
               )
           ))
       );
$$;
REVOKE ALL ON FUNCTION farmdesk.tenant_invitation_eligible(farmdesk.invitations) FROM PUBLIC;

CREATE OR REPLACE FUNCTION farmdesk.auth_validate_invitation(p_token bytea) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT jsonb_build_object('kind', i.kind, 'requiresLogin', EXISTS (
        SELECT 1 FROM farmdesk.users WHERE mobile_number = i.intended_mobile_number
    ))
    FROM farmdesk.invitations AS i
    WHERE i.token_hash = p_token AND i.status = 'pending' AND i.expires_at > clock_timestamp()
      AND (i.kind <> 'owner_onboarding' OR EXISTS (
          SELECT 1 FROM farmdesk.organizations o WHERE o.id=i.pending_organization_id AND o.status='pending'
      ))
      AND farmdesk.auth_invitation_allowed(i.created_by_user_id, i.kind, i.organization_id, i.role_id)
      AND (i.kind <> 'organization_member' OR farmdesk.tenant_invitation_eligible(i));
$$;

CREATE OR REPLACE FUNCTION farmdesk.auth_accept_invitation(p_token bytea, p_session bytea, p_password text, p_rotated bytea) RETURNS jsonb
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
      OR (invite.kind = 'organization_member' AND NOT farmdesk.tenant_invitation_eligible(invite))
      OR (invite.kind = 'owner_onboarding' AND NOT EXISTS (
          SELECT 1 FROM farmdesk.organizations o WHERE o.id=invite.pending_organization_id AND o.status='pending'
      ))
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
        UPDATE farmdesk.organizations SET owner_user_id=recipient.id,status='active',updated_at=clock_timestamp()
            WHERE id=invite.pending_organization_id AND status='pending' RETURNING id INTO STRICT org;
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
    END IF;
    INSERT INTO farmdesk.organization_memberships (organization_id, user_id, role_id)
        VALUES (org, recipient.id, membership_role)
        ON CONFLICT (organization_id, user_id) DO UPDATE SET
            role_id = EXCLUDED.role_id, status = 'active', updated_at = clock_timestamp()
        WHERE farmdesk.organization_memberships.status = 'inactive';

    IF invite.kind = 'organization_member' THEN
        INSERT INTO farmdesk.farm_memberships (organization_id,farm_id,user_id)
        SELECT org,a.farm_id,recipient.id FROM farmdesk.invitation_farm_assignments a
        WHERE a.invitation_id = invite.id AND a.organization_id = org
        ON CONFLICT (farm_id,user_id) DO UPDATE SET status = 'active', updated_at = clock_timestamp();
        INSERT INTO farmdesk.auth_events (event_type,actor_user_id,subject_user_id,organization_id)
        VALUES ('tenant_invitation_accepted',recipient.id,recipient.id,org);
    END IF;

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

RESET ROLE;
REVOKE CREATE ON SCHEMA farmdesk FROM farmdesk_auth_executor;

ALTER TABLE farmdesk.password_reset_tokens ADD COLUMN tenant_organization_id uuid REFERENCES farmdesk.organizations(id);
GRANT UPDATE (tenant_organization_id) ON farmdesk.password_reset_tokens TO farmdesk_auth_executor;
GRANT CREATE ON SCHEMA farmdesk TO farmdesk_auth_executor;
SET ROLE farmdesk_auth_executor;

CREATE FUNCTION farmdesk.tenant_recovery_allowed(p_org uuid,p_actor uuid,p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
    SELECT farmdesk.tenant_single_membership(p_org,p_user) AND EXISTS (
        SELECT 1
        FROM farmdesk.organizations o
        JOIN farmdesk.organization_memberships issuer ON issuer.organization_id = o.id
            AND issuer.user_id = p_actor AND issuer.status = 'active'
        JOIN farmdesk.organization_memberships target ON target.organization_id = o.id
            AND target.user_id = p_user AND target.status = 'active'
        JOIN farmdesk.roles target_role ON target_role.id = target.role_id AND target_role.status = 'active'
        JOIN farmdesk.roles issuer_role ON issuer_role.id = issuer.role_id
        WHERE o.id = p_org AND o.status = 'active' AND (
            o.owner_user_id = p_actor OR (
                issuer_role.status = 'active' AND EXISTS (
                    SELECT 1 FROM farmdesk.role_permissions rp
                    WHERE rp.role_id = issuer.role_id AND rp.permission_code = 'organization.members.manage'
                )
                AND NOT EXISTS (
                    SELECT 1 FROM farmdesk.role_permissions rp
                    WHERE rp.role_id = target.role_id AND (
                        rp.permission_code IN ('organization.members.manage','organization.roles.manage')
                        OR NOT EXISTS (SELECT 1 FROM farmdesk.role_permissions held
                            WHERE held.role_id = issuer.role_id AND held.permission_code = rp.permission_code)
                    )
                )
                AND NOT EXISTS (
                    SELECT 1 FROM farmdesk.farm_memberships assignment
                    WHERE assignment.organization_id = p_org AND assignment.user_id = p_user AND assignment.status = 'active'
                      AND NOT EXISTS (SELECT 1 FROM farmdesk.farm_memberships held
                        WHERE held.organization_id = p_org AND held.user_id = p_actor
                          AND held.farm_id = assignment.farm_id AND held.status = 'active')
                )
            )
        )
    );
$$;
REVOKE ALL ON FUNCTION farmdesk.tenant_recovery_allowed(uuid,uuid,uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION farmdesk.auth_recovery_allowed(p_actor uuid, p_user uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    memberships integer;
    sole_org uuid;
BEGIN
    IF p_actor IS NULL OR p_user IS NULL OR p_actor = p_user
      OR NOT EXISTS (SELECT 1 FROM farmdesk.users WHERE id = p_actor AND status = 'active')
      OR NOT EXISTS (SELECT 1 FROM farmdesk.users WHERE id = p_user AND status = 'active')
      OR EXISTS (SELECT 1 FROM farmdesk.platform_admins WHERE user_id = p_user AND status = 'active')
    THEN RETURN false; END IF;

    SELECT count(*) INTO memberships FROM farmdesk.organization_memberships
    WHERE user_id = p_user AND status = 'active';
    IF memberships > 1 OR EXISTS (
        SELECT 1 FROM farmdesk.organizations WHERE owner_user_id = p_user AND status IN ('active','suspended')
    ) THEN
        RETURN EXISTS (SELECT 1 FROM farmdesk.platform_admins WHERE user_id = p_actor AND status = 'active');
    END IF;
    IF memberships <> 1 THEN RETURN false; END IF;
    SELECT organization_id INTO sole_org FROM farmdesk.organization_memberships
    WHERE user_id = p_user AND status = 'active';
    RETURN farmdesk.tenant_recovery_allowed(sole_org,p_actor,p_user);
END;
$$;

CREATE FUNCTION farmdesk.tenant_scope_reset(p_digest bytea,p_org uuid,p_actor uuid,p_user uuid) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    expiry timestamptz;
BEGIN
    IF NOT farmdesk.tenant_recovery_allowed(p_org,p_actor,p_user) THEN
        RAISE EXCEPTION 'Ineligible tenant recovery' USING ERRCODE = '22023';
    END IF;
    UPDATE farmdesk.password_reset_tokens SET tenant_organization_id = p_org
    WHERE token_hash = p_digest AND user_id = p_user AND issued_by_user_id = p_actor AND status = 'pending'
    RETURNING expires_at INTO expiry;
    IF NOT FOUND THEN RAISE EXCEPTION 'Recovery token unavailable' USING ERRCODE = '22023'; END IF;
    RETURN expiry;
END;
$$;
REVOKE ALL ON FUNCTION farmdesk.tenant_scope_reset(bytea,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.tenant_scope_reset(bytea,uuid,uuid,uuid) TO farmdesk_tenant_executor;

CREATE OR REPLACE FUNCTION farmdesk.auth_reset_available(p_token bytea) RETURNS boolean
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT EXISTS (SELECT 1 FROM farmdesk.password_reset_tokens WHERE token_hash = p_token
        AND status = 'pending' AND expires_at > clock_timestamp()
        AND farmdesk.auth_recovery_allowed(issued_by_user_id, user_id)
        AND (tenant_organization_id IS NULL OR farmdesk.tenant_recovery_allowed(tenant_organization_id,issued_by_user_id,user_id)));
$$;


CREATE OR REPLACE FUNCTION farmdesk.auth_consume_reset(p_token bytea, p_password text) RETURNS boolean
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
    IF NOT FOUND OR NOT farmdesk.auth_recovery_allowed(reset.issued_by_user_id, reset.user_id)
      OR (reset.tenant_organization_id IS NOT NULL AND NOT farmdesk.tenant_recovery_allowed(
          reset.tenant_organization_id,reset.issued_by_user_id,reset.user_id))
    THEN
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

CREATE FUNCTION farmdesk.tenant_organizations(p_session bytea,p_limit integer,p_offset integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    actor uuid;
BEGIN
    PERFORM pg_advisory_xact_lock_shared(624293100251);
    actor := farmdesk.auth_actor(p_session);
    IF actor IS NULL THEN RETURN NULL; END IF;
    RETURN (
        SELECT coalesce(jsonb_agg(jsonb_build_object(
            'id',o.id,'name',o.name,'isOwner',o.owner_user_id = actor,'farms',farms.items
        ) ORDER BY o.name,o.id),'[]'::jsonb)
        FROM (
            SELECT o.id,o.name,o.owner_user_id,m.role_id
            FROM farmdesk.organization_memberships m
            JOIN farmdesk.organizations o ON o.id = m.organization_id AND o.status = 'active'
            JOIN farmdesk.roles r ON r.id = m.role_id
            WHERE m.user_id = actor AND m.status = 'active' AND (o.owner_user_id = actor OR r.status = 'active')
            ORDER BY o.name,o.id LIMIT least(greatest(p_limit,1),101) OFFSET least(greatest(p_offset,0),1000000)
        ) o
        CROSS JOIN LATERAL (
            SELECT coalesce(jsonb_agg(to_jsonb(sample) ORDER BY sample.name,sample.id),'[]'::jsonb) AS items
            FROM (
                SELECT f.id,f.name FROM farmdesk.farms f
                WHERE f.organization_id = o.id AND f.status = 'active' AND (
                    o.owner_user_id = actor OR (
                        EXISTS (SELECT 1 FROM farmdesk.role_permissions rp WHERE rp.role_id = o.role_id AND rp.permission_code = 'farm.profile.read')
                        AND EXISTS (SELECT 1 FROM farmdesk.farm_memberships fm
                            WHERE fm.organization_id = o.id AND fm.farm_id = f.id AND fm.user_id = actor AND fm.status = 'active')
                    ))
                ORDER BY f.name,f.id LIMIT 2
            ) sample
        ) farms
    );
END;
$$;
REVOKE ALL ON FUNCTION farmdesk.tenant_organizations(bytea,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.tenant_organizations(bytea,integer,integer) TO farmdesk_app;

CREATE OR REPLACE FUNCTION farmdesk.auth_me(p_token bytea) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    actor uuid;
BEGIN
    PERFORM pg_advisory_xact_lock_shared(624293100251);
    actor := farmdesk.auth_actor(p_token);
    IF actor IS NULL THEN RETURN NULL; END IF;
    RETURN (SELECT jsonb_build_object('id',u.id,'mobileNumber',u.mobile_number,
        'platformAccess',EXISTS (SELECT 1 FROM farmdesk.platform_admins a WHERE a.user_id = actor AND a.status = 'active'),
        'organizations',farmdesk.tenant_organizations(p_token,2,0))
        FROM farmdesk.users u WHERE u.id = actor);
END;
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA farmdesk FROM farmdesk_auth_executor;

CREATE INDEX tenant_farm_list_idx ON farmdesk.farms (organization_id,status,name,id);
CREATE INDEX tenant_audit_list_idx ON farmdesk.auth_events (organization_id,occurred_at DESC,id DESC);
