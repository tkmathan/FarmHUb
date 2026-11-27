-- Basic field records and retained references in the existing audit stream.
CREATE TABLE farmdesk.fields (
    id uuid PRIMARY KEY,
    organization_id uuid NOT NULL,
    farm_id uuid NOT NULL,
    name text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 160
        AND name !~ '[[:cntrl:]]'),
    area_m2 numeric(18,3) NOT NULL CHECK (area_m2 > 0 AND area_m2 < 'Infinity'::numeric),
    area_display_unit text NOT NULL CHECK (area_display_unit IN ('acre','cent','hectare','m2','ft2')),
    tenure text NOT NULL CHECK (tenure IN ('owned','leased','managed')),
    notes text CHECK (length(notes) BETWEEN 1 AND 2000),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    created_at timestamptz NOT NULL DEFAULT current_timestamp,
    updated_at timestamptz NOT NULL DEFAULT current_timestamp CHECK (updated_at >= created_at),
    FOREIGN KEY (organization_id, farm_id) REFERENCES farmdesk.farms (organization_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX fields_active_name ON farmdesk.fields (organization_id, farm_id, lower(name))
    WHERE status = 'active';
CREATE INDEX fields_list ON farmdesk.fields (organization_id, farm_id, status, lower(name), id);

ALTER TABLE farmdesk.fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmdesk.fields FORCE ROW LEVEL SECURITY;
REVOKE ALL ON farmdesk.fields FROM PUBLIC, farmdesk_app;
GRANT SELECT, DELETE, INSERT (id, organization_id, farm_id, name, area_m2, area_display_unit, tenure, notes),
    UPDATE (name, area_m2, area_display_unit, tenure, notes, status, revision, updated_at)
    ON farmdesk.fields TO farmdesk_tenant_executor;

CREATE POLICY field_read ON farmdesk.fields FOR SELECT TO farmdesk_tenant_executor
    USING (organization_id = (SELECT farmdesk.request_organization_id())
        AND farm_id::text = current_setting('farmdesk.field_farm_id', true));
CREATE POLICY field_create ON farmdesk.fields FOR INSERT TO farmdesk_tenant_executor
    WITH CHECK (organization_id = (SELECT farmdesk.request_organization_id())
        AND farm_id::text = current_setting('farmdesk.field_farm_id', true));
CREATE POLICY field_update ON farmdesk.fields FOR UPDATE TO farmdesk_tenant_executor
    USING (organization_id = (SELECT farmdesk.request_organization_id())
        AND farm_id::text = current_setting('farmdesk.field_farm_id', true));
CREATE POLICY field_delete ON farmdesk.fields FOR DELETE TO farmdesk_tenant_executor
    USING (organization_id = (SELECT farmdesk.request_organization_id())
        AND farm_id::text = current_setting('farmdesk.field_farm_id', true) AND status = 'archived');

INSERT INTO farmdesk.permissions (code, scope, description) VALUES
    ('field.read', 'farm', 'Read fields and registered area'),
    ('field.create', 'farm', 'Add fields'),
    ('field.update', 'farm', 'Edit active fields'),
    ('field.archive', 'farm', 'Archive and restore fields'),
    ('field.delete', 'farm', 'Permanently delete archived fields');

-- Keep the field identifier after deletion. Audit rows do not reference live fields.
ALTER TABLE farmdesk.auth_events ADD COLUMN field_id uuid;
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
        'tenant_invitation_issued', 'tenant_invitation_accepted', 'tenant_invitation_revoked', 'tenant_invitation_replaced',
        'farm_field_created', 'farm_field_updated', 'farm_field_archived', 'farm_field_restored', 'farm_field_deleted'
    ) AND ((left(event_type, 11) = 'farm_field_') = (field_id IS NOT NULL)));
CREATE UNIQUE INDEX field_creation_receipt ON farmdesk.auth_events (field_id)
    WHERE event_type = 'farm_field_created';

GRANT INSERT (field_id), SELECT (field_id) ON farmdesk.auth_events TO farmdesk_tenant_executor;
GRANT CREATE ON SCHEMA farmdesk TO farmdesk_tenant_executor;
SET ROLE farmdesk_tenant_executor;

CREATE FUNCTION farmdesk.field_request(p_session bytea, p_org uuid, p_farm uuid, p_action text, p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    authority jsonb;
    actor uuid;
    farm farmdesk.farms%ROWTYPE;
    field farmdesk.fields%ROWTYPE;
    target_id uuid := (p_input->>'id')::uuid;
    expected integer := (p_input->>'revision')::integer;
    required_permission text := CASE p_action
        WHEN 'list' THEN 'field.read' WHEN 'summary' THEN 'field.read' WHEN 'detail' THEN 'field.read'
        WHEN 'create' THEN 'field.create' WHEN 'update' THEN 'field.update'
        WHEN 'archive' THEN 'field.archive' WHEN 'restore' THEN 'field.archive'
        WHEN 'delete' THEN 'field.delete' END;
    is_read boolean := p_action IN ('list','summary','detail');
    is_owner boolean;
    page_size integer := least(greatest(coalesce((p_input->>'limit')::integer, 25), 1), 100);
    page_offset integer := least(greatest(coalesce((p_input->>'offset')::integer, 0), 0), 1000000);
    area numeric;
    display_unit text := p_input->>'areaUnit';
    desired_status text;
    audit_type text;
    output jsonb;
BEGIN
    IF p_org IS NULL OR p_farm IS NULL OR required_permission IS NULL
        OR jsonb_typeof(p_input) IS DISTINCT FROM 'object'
    THEN RETURN '{"error":"INVALID"}'; END IF;

    -- This checks the live session, active organization and current organization role,
    -- establishes RLS context and holds the shared authority lock through commit.
    authority := farmdesk.tenant_request(p_session, p_org, 'organization', '{}'::jsonb);
    IF authority ? 'error' THEN RETURN authority; END IF;
    actor := farmdesk.request_user_id();
    is_owner := (authority->>'isOwner')::boolean;
    IF NOT is_owner AND NOT (authority->'permissions' ? required_permission) THEN
        RETURN '{"error":"FORBIDDEN"}';
    END IF;
    SELECT f.* INTO farm FROM farmdesk.farms f WHERE f.organization_id = p_org AND f.id = p_farm
        AND (is_owner OR EXISTS (
            SELECT 1 FROM farmdesk.farm_memberships m WHERE m.organization_id = p_org
                AND m.farm_id = p_farm AND m.user_id = actor AND m.status = 'active'
        ));
    IF NOT FOUND THEN RETURN '{"error":"NOT_FOUND"}'; END IF;
    IF NOT is_read AND farm.status <> 'active' THEN RETURN '{"error":"CONFLICT"}'; END IF;
    PERFORM set_config('farmdesk.field_farm_id', p_farm::text, true);

    IF p_action = 'summary' THEN
        RETURN (SELECT jsonb_build_object('declaredAreaM2', farm.total_area_m2::text,
            'registeredAreaM2', coalesce(sum(f.area_m2), 0)::text, 'activeCount', count(*),
            'exceedsDeclared', coalesce(sum(f.area_m2) > farm.total_area_m2, false),
            'areaUnit', farm.area_display_unit)
            FROM farmdesk.fields f WHERE f.organization_id = p_org AND f.farm_id = p_farm AND f.status = 'active');
    END IF;
    IF p_action = 'list' THEN
        desired_status := coalesce(p_input->>'status', 'active');
        IF desired_status NOT IN ('active','archived') THEN RETURN '{"error":"INVALID"}'; END IF;
        SELECT coalesce(jsonb_agg(to_jsonb(page) - 'sort_name' ORDER BY page.sort_name, page.id), '[]'::jsonb)
        INTO output FROM (
            SELECT f.id, f.name, f.area_m2::text AS "areaM2", f.area_display_unit AS "areaUnit",
                f.tenure, lower(f.name) AS sort_name
            FROM farmdesk.fields f WHERE f.organization_id = p_org AND f.farm_id = p_farm AND f.status = desired_status
            ORDER BY lower(f.name), f.id LIMIT page_size + 1 OFFSET page_offset
        ) page;
        RETURN output;
    END IF;

    IF target_id IS NULL THEN RETURN '{"error":"INVALID"}'; END IF;
    IF p_action = 'detail' THEN
        SELECT f.* INTO field FROM farmdesk.fields f
            WHERE f.organization_id = p_org AND f.farm_id = p_farm AND f.id = target_id;
        IF NOT FOUND THEN RETURN '{"error":"NOT_FOUND"}'; END IF;
        RETURN jsonb_build_object('id', field.id, 'name', field.name, 'areaM2', field.area_m2::text,
            'areaUnit', field.area_display_unit, 'tenure', field.tenure, 'notes', field.notes,
            'status', field.status, 'revision', field.revision);
    END IF;

    IF p_action <> 'create' AND (expected IS NULL OR expected < 1) THEN RETURN '{"error":"INVALID"}'; END IF;
    IF p_action IN ('archive','restore','delete') AND p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN
        RETURN '{"error":"INVALID"}';
    END IF;
    IF p_action IN ('create','update') THEN
        IF p_input ? 'area' OR p_action = 'create' THEN
            area := farmdesk.declared_farm_area(p_input->>'area', display_unit);
            IF area IS NULL OR area <= 0 THEN RETURN '{"error":"INVALID_AREA"}'; END IF;
        END IF;
    END IF;

    IF p_action = 'create' THEN
        -- Serialize matching request IDs, including retries after permanent deletion.
        PERFORM pg_advisory_xact_lock(hashtextextended('field:create:' || target_id::text, 0));
        IF EXISTS (SELECT 1 FROM farmdesk.auth_events e WHERE e.event_type = 'farm_field_created'
            AND e.field_id = target_id AND e.organization_id = p_org AND e.farm_id = p_farm
            AND e.actor_user_id = actor) THEN
            RETURN jsonb_build_object('id', target_id, 'created', false);
        END IF;
        INSERT INTO farmdesk.fields (id, organization_id, farm_id, name, area_m2, area_display_unit, tenure, notes)
        VALUES (target_id, p_org, p_farm, p_input->>'name', area, display_unit, p_input->>'tenure', p_input->>'notes');
        audit_type := 'farm_field_created';
    ELSIF p_action = 'update' THEN
        UPDATE farmdesk.fields f SET name = p_input->>'name', area_m2 = coalesce(area, f.area_m2),
            area_display_unit = display_unit, tenure = p_input->>'tenure', notes = p_input->>'notes',
            revision = f.revision + 1, updated_at = greatest(f.updated_at, clock_timestamp())
        WHERE f.organization_id = p_org AND f.farm_id = p_farm AND f.id = target_id
            AND f.status = 'active' AND f.revision = expected;
        IF NOT FOUND THEN RETURN '{"error":"CONFLICT"}'; END IF;
        audit_type := 'farm_field_updated';
    ELSIF p_action IN ('archive','restore') THEN
        desired_status := CASE WHEN p_action = 'archive' THEN 'archived' ELSE 'active' END;
        UPDATE farmdesk.fields f SET status = desired_status, revision = f.revision + 1,
            updated_at = greatest(f.updated_at, clock_timestamp())
        WHERE f.organization_id = p_org AND f.farm_id = p_farm AND f.id = target_id
            AND f.status <> desired_status AND f.revision = expected;
        IF NOT FOUND THEN RETURN '{"error":"CONFLICT"}'; END IF;
        audit_type := CASE WHEN p_action = 'archive' THEN 'farm_field_archived' ELSE 'farm_field_restored' END;
    ELSE
        DELETE FROM farmdesk.fields f WHERE f.organization_id = p_org AND f.farm_id = p_farm AND f.id = target_id
            AND f.status = 'archived' AND f.revision = expected;
        IF NOT FOUND THEN RETURN '{"error":"CONFLICT"}'; END IF;
        audit_type := 'farm_field_deleted';
    END IF;

    INSERT INTO farmdesk.auth_events (event_type, actor_user_id, organization_id, farm_id, field_id)
    VALUES (audit_type, actor, p_org, p_farm, target_id);
    RETURN jsonb_build_object('id', target_id, 'created', p_action = 'create');
EXCEPTION
    WHEN unique_violation THEN
        DECLARE constraint_name text;
        BEGIN
            GET STACKED DIAGNOSTICS constraint_name = CONSTRAINT_NAME;
            IF constraint_name = 'fields_active_name' THEN RETURN '{"error":"DUPLICATE_FIELD"}'; END IF;
            IF constraint_name = 'fields_pkey' OR constraint_name = 'field_creation_receipt' THEN
                RETURN '{"error":"CONFLICT"}';
            END IF;
            RAISE;
        END;
    WHEN foreign_key_violation THEN
        IF p_action = 'delete' THEN RETURN '{"error":"FIELD_LINKED"}'; END IF;
        RAISE;
    WHEN invalid_parameter_value OR numeric_value_out_of_range THEN
        RETURN '{"error":"INVALID_AREA"}';
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.field_request(bytea,uuid,uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.field_request(bytea,uuid,uuid,text,jsonb) TO farmdesk_app;
RESET ROLE;
REVOKE CREATE ON SCHEMA farmdesk FROM farmdesk_tenant_executor;
