CREATE TABLE farmdesk.crops (
    id uuid PRIMARY KEY,
    organization_id uuid NOT NULL REFERENCES farmdesk.organizations(id) ON DELETE RESTRICT,
    name text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 160 AND name !~ '[[:cntrl:]]'),
    crop_type text NOT NULL CHECK (crop_type IN ('seasonal','perennial')),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    created_at timestamptz NOT NULL DEFAULT current_timestamp,
    updated_at timestamptz NOT NULL DEFAULT current_timestamp CHECK (updated_at >= created_at),
    UNIQUE (organization_id, id)
);
CREATE UNIQUE INDEX crops_active_name ON farmdesk.crops (organization_id, lower(name)) WHERE status = 'active';
CREATE INDEX crops_list ON farmdesk.crops (organization_id, status, lower(name), id);

-- Add the farm to the existing field identity so a cultivation cannot name a field on another farm.
ALTER TABLE farmdesk.fields ADD CONSTRAINT fields_organization_farm_identity UNIQUE (organization_id, farm_id, id);

CREATE TABLE farmdesk.cultivations (
    id uuid PRIMARY KEY,
    organization_id uuid NOT NULL,
    farm_id uuid NOT NULL,
    field_id uuid NOT NULL,
    crop_id uuid NOT NULL,
    variety text CHECK (length(variety) BETWEEN 1 AND 160),
    area_m2 numeric(18,3) NOT NULL CHECK (area_m2 > 0 AND area_m2 < 'Infinity'::numeric),
    area_display_unit text NOT NULL CHECK (area_display_unit IN ('acre','cent','hectare','m2','ft2')),
    planted_on date,
    notes text CHECK (length(notes) BETWEEN 1 AND 2000),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','discontinued')),
    closed_on date,
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    created_at timestamptz NOT NULL DEFAULT current_timestamp,
    updated_at timestamptz NOT NULL DEFAULT current_timestamp CHECK (updated_at >= created_at),
    CHECK ((status = 'active') = (closed_on IS NULL)),
    FOREIGN KEY (organization_id, farm_id, field_id)
        REFERENCES farmdesk.fields(organization_id, farm_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (organization_id, crop_id) REFERENCES farmdesk.crops(organization_id, id) ON DELETE RESTRICT
);
CREATE INDEX cultivation_farm_list ON farmdesk.cultivations (organization_id, farm_id, created_at DESC, id);
CREATE INDEX cultivation_field ON farmdesk.cultivations (organization_id, farm_id, field_id);
CREATE INDEX cultivation_crop ON farmdesk.cultivations (organization_id, crop_id);

ALTER TABLE farmdesk.crops ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmdesk.crops FORCE ROW LEVEL SECURITY;
ALTER TABLE farmdesk.cultivations ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmdesk.cultivations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON farmdesk.crops, farmdesk.cultivations FROM PUBLIC, farmdesk_app;

CREATE POLICY crop_tenant ON farmdesk.crops TO farmdesk_tenant_executor
    USING (organization_id = (SELECT farmdesk.request_organization_id()));
CREATE POLICY cultivation_tenant ON farmdesk.cultivations TO farmdesk_tenant_executor
    USING (organization_id = (SELECT farmdesk.request_organization_id())
        AND farm_id::text = current_setting('farmdesk.field_farm_id', true));
GRANT SELECT, INSERT (id,organization_id,name,crop_type), UPDATE (name,crop_type,status,revision,updated_at)
    ON farmdesk.crops TO farmdesk_tenant_executor;
GRANT SELECT, DELETE,
    INSERT (id,organization_id,farm_id,field_id,crop_id,variety,area_m2,area_display_unit,planted_on,notes),
    UPDATE (field_id,crop_id,variety,area_m2,area_display_unit,planted_on,notes,status,closed_on,revision,updated_at)
    ON farmdesk.cultivations TO farmdesk_tenant_executor;

INSERT INTO farmdesk.permissions (code,scope,description) VALUES
    ('crop.read','organization','Read crop masters'),
    ('crop.create','organization','Add crop masters'),
    ('crop.update','organization','Edit crop masters'),
    ('crop.archive','organization','Archive and restore crop masters'),
    ('cultivation.read','farm','Read cultivation and history'),
    ('cultivation.create','farm','Start cultivation'),
    ('cultivation.update','farm','Edit cultivation'),
    ('cultivation.close','farm','Complete or discontinue cultivation'),
    ('cultivation.delete','farm','Permanently delete incorrect cultivation records');

ALTER TABLE farmdesk.auth_events ADD COLUMN crop_id uuid, ADD COLUMN cultivation_id uuid;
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
        'farm_field_created', 'farm_field_updated', 'farm_field_archived', 'farm_field_restored', 'farm_field_deleted',
        'tenant_crop_created', 'tenant_crop_updated', 'tenant_crop_archived', 'tenant_crop_restored',
        'farm_cultivation_created', 'farm_cultivation_updated', 'farm_cultivation_completed',
        'farm_cultivation_discontinued', 'farm_cultivation_deleted'
    ) AND ((left(event_type, 11) = 'farm_field_') = (field_id IS NOT NULL))
      AND ((left(event_type, 12) = 'tenant_crop_') = (crop_id IS NOT NULL))
      AND ((left(event_type, 17) = 'farm_cultivation_') = (cultivation_id IS NOT NULL)));
CREATE UNIQUE INDEX crop_creation_receipt ON farmdesk.auth_events (crop_id) WHERE event_type = 'tenant_crop_created';
CREATE UNIQUE INDEX cultivation_creation_receipt ON farmdesk.auth_events (cultivation_id)
    WHERE event_type = 'farm_cultivation_created';
GRANT INSERT (crop_id,cultivation_id), SELECT (crop_id,cultivation_id) ON farmdesk.auth_events TO farmdesk_tenant_executor;

GRANT CREATE ON SCHEMA farmdesk TO farmdesk_tenant_executor;
SET ROLE farmdesk_tenant_executor;

-- The field row lock serializes this check with cultivation writes.
CREATE FUNCTION farmdesk.guard_field_cultivation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    previous_org text := current_setting('farmdesk.organization_id',true);
    previous_farm text := current_setting('farmdesk.field_farm_id',true);
BEGIN
    PERFORM set_config('farmdesk.organization_id', NEW.organization_id::text, true);
    PERFORM set_config('farmdesk.field_farm_id', NEW.farm_id::text, true);
    IF EXISTS (SELECT 1 FROM farmdesk.cultivations c WHERE c.organization_id = NEW.organization_id
        AND c.farm_id = NEW.farm_id AND c.field_id = NEW.id AND c.status = 'active') THEN
        RAISE EXCEPTION 'Field has active cultivation' USING ERRCODE = '23514', CONSTRAINT = 'field_active_cultivation';
    END IF;
    PERFORM set_config('farmdesk.organization_id',coalesce(previous_org,''),true);
    PERFORM set_config('farmdesk.field_farm_id',coalesce(previous_farm,''),true);
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION farmdesk.guard_field_cultivation() FROM PUBLIC;

CREATE FUNCTION farmdesk.crop_request(p_session bytea, p_org uuid, p_farm uuid, p_action text, p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    authority jsonb;
    actor uuid;
    owner_access boolean;
    farm farmdesk.farms%ROWTYPE;
    record_id uuid := (p_input->>'id')::uuid;
    expected integer := (p_input->>'revision')::integer;
    is_crop boolean := left(p_action,5) = 'crop_';
    is_edit boolean := p_action IN ('crop_update','cultivation_update');
    is_create boolean := p_action IN ('crop_create','cultivation_create');
    is_write boolean := p_action IN ('crop_create','crop_update','crop_archive','crop_restore',
        'cultivation_create','cultivation_update','cultivation_complete','cultivation_discontinue','cultivation_delete');
    required_permission text := CASE p_action
        WHEN 'crop_list' THEN 'crop.read' WHEN 'crop_detail' THEN 'crop.read'
        WHEN 'crop_create' THEN 'crop.create' WHEN 'crop_update' THEN 'crop.update'
        WHEN 'crop_archive' THEN 'crop.archive' WHEN 'crop_restore' THEN 'crop.archive'
        WHEN 'cultivation_list' THEN 'cultivation.read' WHEN 'cultivation_detail' THEN 'cultivation.read'
        WHEN 'cultivation_summary' THEN 'cultivation.read'
        WHEN 'cultivation_create' THEN 'cultivation.create' WHEN 'cultivation_update' THEN 'cultivation.update'
        WHEN 'cultivation_complete' THEN 'cultivation.close' WHEN 'cultivation_discontinue' THEN 'cultivation.close'
        WHEN 'cultivation_delete' THEN 'cultivation.delete' END;
    choices boolean := p_action IN ('cultivation_fields','cultivation_crops');
    page_size integer := least(greatest(coalesce((p_input->>'limit')::integer,25),1),100);
    page_offset integer := least(greatest(coalesce((p_input->>'offset')::integer,0),0),1000000);
    selection text := coalesce(p_input->>'status','active');
    cultivation farmdesk.cultivations%ROWTYPE;
    target_field uuid := (p_input->>'fieldId')::uuid;
    target_crop uuid := (p_input->>'cropId')::uuid;
    land farmdesk.fields%ROWTYPE;
    crop_status text;
    area numeric;
    planted date;
    event text;
    updated integer;
    violated text;
BEGIN
    IF p_org IS NULL OR (p_farm IS NULL) <> is_crop OR jsonb_typeof(p_input) IS DISTINCT FROM 'object'
        OR (required_permission IS NULL AND NOT choices) THEN RETURN '{"error":"INVALID"}'; END IF;
    authority := farmdesk.tenant_request(p_session,p_org,'organization','{}'::jsonb);
    IF authority ? 'error' THEN RETURN authority; END IF;
    actor := farmdesk.request_user_id();
    owner_access := (authority->>'isOwner')::boolean;
    IF NOT owner_access AND NOT (CASE WHEN choices THEN authority->'permissions' ?| ARRAY['cultivation.create','cultivation.update']
        ELSE authority->'permissions' ? required_permission END) THEN RETURN '{"error":"FORBIDDEN"}'; END IF;
    IF NOT is_crop THEN
        SELECT f.* INTO farm FROM farmdesk.farms f WHERE f.id = p_farm AND f.organization_id = p_org
            AND (owner_access OR EXISTS (SELECT 1 FROM farmdesk.farm_memberships m
                WHERE m.organization_id = p_org AND m.farm_id = p_farm AND m.user_id = actor AND m.status = 'active'));
        IF NOT FOUND THEN RETURN '{"error":"NOT_FOUND"}'; END IF;
        IF (is_write OR choices) AND farm.status <> 'active' THEN RETURN '{"error":"CONFLICT"}'; END IF;
        PERFORM set_config('farmdesk.field_farm_id',p_farm::text,true);
    END IF;

    IF p_action IN ('crop_list','cultivation_crops') THEN
        IF choices THEN selection := 'active'; END IF;
        IF selection NOT IN ('active','archived') THEN RETURN '{"error":"INVALID"}'; END IF;
        RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) - 'sort' ORDER BY q.sort,q.id),'[]'::jsonb) FROM (
            SELECT c.id,c.name,c.crop_type AS "cropType",c.status,c.revision,lower(c.name) AS sort
            FROM farmdesk.crops c WHERE c.organization_id = p_org AND c.status = selection
            ORDER BY lower(c.name),c.id LIMIT page_size+1 OFFSET page_offset
        ) q);
    END IF;
    IF p_action = 'crop_detail' THEN
        RETURN coalesce((SELECT jsonb_build_object('id',c.id,'name',c.name,'cropType',c.crop_type,'status',c.status,
            'revision',c.revision) FROM farmdesk.crops c WHERE c.organization_id = p_org AND c.id = record_id),
            '{"error":"NOT_FOUND"}');
    END IF;
    IF p_action = 'cultivation_fields' THEN
        RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) - 'sort' ORDER BY q.sort,q.id),'[]'::jsonb) FROM (
            SELECT f.id,f.name,f.area_m2::text AS "areaM2",f.area_display_unit AS "areaUnit",lower(f.name) AS sort,
                (SELECT coalesce(sum(c.area_m2),0)::text FROM farmdesk.cultivations c WHERE c.organization_id = p_org
                    AND c.farm_id = p_farm AND c.field_id = f.id AND c.status = 'active') AS "activeAreaM2"
            FROM farmdesk.fields f WHERE f.organization_id = p_org AND f.farm_id = p_farm AND f.status = 'active'
            ORDER BY lower(f.name),f.id LIMIT page_size+1 OFFSET page_offset
        ) q);
    END IF;
    IF p_action = 'cultivation_summary' THEN
        RETURN (SELECT jsonb_build_object('count',count(*),'areaM2',coalesce(sum(c.area_m2),0)::text)
            FROM farmdesk.cultivations c WHERE c.organization_id = p_org AND c.farm_id = p_farm AND c.status = 'active');
    END IF;
    IF p_action = 'cultivation_list' THEN
        IF selection NOT IN ('active','history') THEN RETURN '{"error":"INVALID"}'; END IF;
        RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) - 'sort' ORDER BY q.sort DESC,q.id),'[]'::jsonb) FROM (
            SELECT c.id,p.name AS "cropName",f.name AS "fieldName",c.status,c.area_m2::text AS "areaM2",
                c.area_display_unit AS "areaUnit", c.closed_on AS "closedOn", c.created_at AS sort
            FROM farmdesk.cultivations c JOIN farmdesk.crops p ON (p.organization_id,p.id) = (c.organization_id,c.crop_id)
            JOIN farmdesk.fields f ON (f.organization_id,f.farm_id,f.id) = (c.organization_id,c.farm_id,c.field_id)
            WHERE c.organization_id = p_org AND c.farm_id = p_farm AND (c.status = 'active') = (selection = 'active')
            ORDER BY c.created_at DESC,c.id LIMIT page_size+1 OFFSET page_offset
        ) q);
    END IF;
    IF p_action = 'cultivation_detail' THEN
        RETURN coalesce((SELECT jsonb_build_object('id',c.id,'cropId',p.id,'cropName',p.name,
            'fieldId',f.id,'fieldName',f.name,'fieldAreaM2',f.area_m2::text,'fieldUnit',f.area_display_unit,
            'activeAreaM2',(SELECT coalesce(sum(a.area_m2),0)::text FROM farmdesk.cultivations a
                WHERE a.organization_id = p_org AND a.farm_id = p_farm AND a.field_id = f.id AND a.status = 'active'),
            'variety',c.variety,'areaM2',c.area_m2::text,'areaUnit',c.area_display_unit,'plantedOn',c.planted_on,
            'closedOn',c.closed_on,'notes',c.notes,'status',c.status,'revision',c.revision)
            FROM farmdesk.cultivations c JOIN farmdesk.crops p ON (p.organization_id,p.id) = (c.organization_id,c.crop_id)
            JOIN farmdesk.fields f ON (f.organization_id,f.farm_id,f.id) = (c.organization_id,c.farm_id,c.field_id)
            WHERE c.organization_id = p_org AND c.farm_id = p_farm AND c.id = record_id), '{"error":"NOT_FOUND"}');
    END IF;

    IF record_id IS NULL OR (NOT is_create AND (expected IS NULL OR expected < 1)) OR
        (NOT is_create AND NOT is_edit AND p_input->'confirmed' IS DISTINCT FROM 'true'::jsonb)
    THEN RETURN '{"error":"INVALID"}'; END IF;
    IF is_create THEN
        PERFORM pg_advisory_xact_lock(hashtextextended(p_action || ':' || record_id::text,0));
        IF EXISTS (SELECT 1 FROM farmdesk.auth_events e WHERE e.organization_id = p_org AND e.actor_user_id = actor
            AND ((is_crop AND e.event_type = 'tenant_crop_created' AND e.crop_id = record_id)
                OR (NOT is_crop AND e.event_type = 'farm_cultivation_created'
                    AND e.farm_id = p_farm AND e.cultivation_id = record_id))) THEN
            RETURN jsonb_build_object('id',record_id,'created',false);
        END IF;
    END IF;

    IF is_crop THEN
        CASE p_action
        WHEN 'crop_create' THEN
            INSERT INTO farmdesk.crops (id,organization_id,name,crop_type)
                VALUES (record_id,p_org,p_input->>'name',p_input->>'cropType');
            event := 'tenant_crop_created';
        WHEN 'crop_update' THEN
            UPDATE farmdesk.crops c SET name = p_input->>'name',crop_type = p_input->>'cropType',
                revision = c.revision+1,updated_at = greatest(c.updated_at,clock_timestamp())
                WHERE c.organization_id = p_org AND c.id = record_id AND c.revision = expected AND c.status = 'active';
            event := 'tenant_crop_updated';
        ELSE
            selection := CASE WHEN p_action = 'crop_archive' THEN 'archived' ELSE 'active' END;
            UPDATE farmdesk.crops c SET status = selection,revision = c.revision+1,
                updated_at = greatest(c.updated_at,clock_timestamp())
                WHERE c.organization_id = p_org AND c.id = record_id AND c.revision = expected AND c.status <> selection;
            event := CASE WHEN selection = 'active' THEN 'tenant_crop_restored' ELSE 'tenant_crop_archived' END;
        END CASE;
        GET DIAGNOSTICS updated = ROW_COUNT;
        IF updated = 0 THEN RETURN '{"error":"CONFLICT"}'; END IF;
        INSERT INTO farmdesk.auth_events (event_type,actor_user_id,organization_id,crop_id)
            VALUES (event,actor,p_org,record_id);
        RETURN jsonb_build_object('id',record_id,'created',is_create);
    END IF;

    IF NOT is_create THEN
        SELECT c.* INTO cultivation FROM farmdesk.cultivations c
            WHERE c.organization_id = p_org AND c.farm_id = p_farm AND c.id = record_id AND c.revision = expected
            FOR UPDATE;
        IF NOT FOUND THEN RETURN '{"error":"CONFLICT"}'; END IF;
    END IF;
    IF is_create OR is_edit THEN
        IF target_field IS NULL OR target_crop IS NULL THEN RETURN '{"error":"INVALID"}'; END IF;
        IF NOT is_create AND cultivation.status <> 'active'
            AND (cultivation.field_id <> target_field OR cultivation.crop_id <> target_crop) THEN
            RETURN '{"error":"CONFLICT"}';
        END IF;
        SELECT f.* INTO land FROM farmdesk.fields f WHERE f.organization_id = p_org AND f.farm_id = p_farm
            AND f.id = target_field FOR NO KEY UPDATE;
        IF NOT FOUND THEN RETURN '{"error":"NOT_FOUND"}'; END IF;
        IF (is_create OR target_field <> cultivation.field_id) AND land.status <> 'active' THEN
            RETURN '{"error":"FIELD_UNAVAILABLE"}';
        END IF;
        SELECT c.status INTO crop_status FROM farmdesk.crops c WHERE c.organization_id = p_org AND c.id = target_crop FOR SHARE;
        IF NOT FOUND THEN RETURN '{"error":"NOT_FOUND"}'; END IF;
        IF (is_create OR target_crop <> cultivation.crop_id) AND crop_status <> 'active' THEN
            RETURN '{"error":"CROP_UNAVAILABLE"}';
        END IF;
        IF p_input ? 'area' OR is_create OR target_field <> cultivation.field_id THEN
            area := farmdesk.declared_farm_area(p_input->>'area',p_input->>'areaUnit');
            IF area IS NULL OR area <= 0 THEN RETURN '{"error":"INVALID_AREA"}'; END IF;
        END IF;
        planted := (p_input->>'plantedOn')::date;
    END IF;

    CASE p_action
    WHEN 'cultivation_create' THEN
        INSERT INTO farmdesk.cultivations (id,organization_id,farm_id,field_id,crop_id,variety,area_m2,area_display_unit,planted_on,notes)
            VALUES (record_id,p_org,p_farm,target_field,target_crop,p_input->>'variety',area,p_input->>'areaUnit',planted,p_input->>'notes');
        event := 'farm_cultivation_created';
    WHEN 'cultivation_update' THEN
        UPDATE farmdesk.cultivations c SET field_id = target_field,crop_id = target_crop,variety = p_input->>'variety',
            area_m2 = coalesce(area,c.area_m2),area_display_unit = p_input->>'areaUnit',planted_on = planted,notes = p_input->>'notes',
            revision = c.revision+1,updated_at = greatest(c.updated_at,clock_timestamp())
            WHERE c.organization_id = p_org AND c.farm_id = p_farm AND c.id = record_id;
        event := 'farm_cultivation_updated';
    WHEN 'cultivation_delete' THEN
        DELETE FROM farmdesk.cultivations c WHERE c.organization_id = p_org AND c.farm_id = p_farm AND c.id = record_id;
        event := 'farm_cultivation_deleted';
    ELSE
        IF cultivation.status <> 'active' THEN RETURN '{"error":"CONFLICT"}'; END IF;
        selection := CASE WHEN p_action = 'cultivation_complete' THEN 'completed' ELSE 'discontinued' END;
        UPDATE farmdesk.cultivations c SET status = selection,closed_on = (clock_timestamp() AT TIME ZONE farm.timezone)::date,
            revision = c.revision+1,updated_at = greatest(c.updated_at,clock_timestamp())
            WHERE c.organization_id = p_org AND c.farm_id = p_farm AND c.id = record_id;
        event := 'farm_cultivation_' || selection;
    END CASE;

    INSERT INTO farmdesk.auth_events (event_type,actor_user_id,organization_id,farm_id,cultivation_id)
        VALUES (event,actor,p_org,p_farm,record_id);
    RETURN jsonb_build_object('id',record_id,'created',is_create,
        'exceedsDeclared', CASE WHEN is_create OR is_edit THEN (SELECT coalesce(sum(c.area_m2) > land.area_m2,false)
            FROM farmdesk.cultivations c WHERE c.organization_id = p_org AND c.farm_id = p_farm
                AND c.field_id = target_field AND c.status = 'active') ELSE false END);
EXCEPTION
    WHEN unique_violation THEN
        GET STACKED DIAGNOSTICS violated = CONSTRAINT_NAME;
        IF violated = 'crops_active_name' THEN RETURN '{"error":"DUPLICATE_CROP"}'; END IF;
        IF violated IN ('crops_pkey','cultivations_pkey','crop_creation_receipt','cultivation_creation_receipt') THEN
            RETURN '{"error":"CONFLICT"}';
        END IF;
        RAISE;
    WHEN foreign_key_violation THEN
        IF p_action = 'cultivation_delete' THEN RETURN '{"error":"CULTIVATION_LINKED"}'; END IF;
        RAISE;
    WHEN invalid_parameter_value OR numeric_value_out_of_range THEN RETURN '{"error":"INVALID_AREA"}';
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.crop_request(bytea,uuid,uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.crop_request(bytea,uuid,uuid,text,jsonb) TO farmdesk_app;
RESET ROLE;
REVOKE CREATE ON SCHEMA farmdesk FROM farmdesk_tenant_executor;
CREATE TRIGGER guard_field_cultivation AFTER UPDATE OF status ON farmdesk.fields
    FOR EACH ROW WHEN (OLD.status = 'active' AND NEW.status = 'archived')
    EXECUTE FUNCTION farmdesk.guard_field_cultivation();
