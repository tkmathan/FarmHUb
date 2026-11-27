-- Existing records keep their history and use the master type until explicitly edited.
ALTER TABLE farmdesk.cultivations
    ADD COLUMN is_intercrop boolean NOT NULL DEFAULT false,
    ADD COLUMN existing_crop boolean NOT NULL DEFAULT true,
    ADD COLUMN expected_harvest_on date,
    ADD COLUMN recurring_harvest boolean,
    ADD CONSTRAINT new_crop_planting_date CHECK (existing_crop OR planted_on IS NOT NULL);
GRANT UPDATE (is_intercrop,existing_crop,expected_harvest_on,recurring_harvest)
    ON farmdesk.cultivations TO farmdesk_tenant_executor;

GRANT CREATE ON SCHEMA farmdesk TO farmdesk_tenant_executor;
SET ROLE farmdesk_tenant_executor;
ALTER FUNCTION farmdesk.crop_request(bytea,uuid,uuid,text,jsonb) RENAME TO crop_request_v8;
REVOKE EXECUTE ON FUNCTION farmdesk.crop_request_v8(bytea,uuid,uuid,text,jsonb) FROM farmdesk_app;

CREATE FUNCTION farmdesk.crop_request(p_session bytea,p_org uuid,p_farm uuid,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    result jsonb;
    related jsonb;
    authority jsonb;
    actor uuid;
    owner_access boolean;
    permission_code text;
    record_id uuid;
    target_field uuid;
    target_crop uuid;
    crop_name text;
    field_input jsonb;
    expected_harvest date;
    active_main numeric;
    updated farmdesk.cultivations%ROWTYPE;
    farm_status text;
    failure text;
    search_term text;
BEGIN
    IF p_action NOT IN ('cultivation_create','cultivation_update') THEN
        result := farmdesk.crop_request_v8(p_session,p_org,p_farm,p_action,p_input);
        IF result ? 'error' THEN RETURN result; END IF;

        -- The original entry point checks authorization before exposing any rows
        -- and establishes the same tenant and farm scope used for these reads.
        IF p_action = 'cultivation_crops' THEN
            search_term := lower(left(coalesce(p_input->>'search',''),160));
            RETURN (SELECT coalesce(jsonb_agg(row_data ORDER BY sort_name,id),'[]'::jsonb) FROM (
                SELECT jsonb_build_object('id',c.id,'name',c.name) AS row_data,lower(c.name) AS sort_name,c.id
                FROM farmdesk.crops c WHERE c.organization_id = p_org AND c.status = 'active'
                    AND strpos(lower(c.name),search_term) > 0
                ORDER BY lower(c.name),c.id
                LIMIT least(greatest(coalesce((p_input->>'limit')::integer,25),1),100)+1
                OFFSET least(greatest(coalesce((p_input->>'offset')::integer,0),0),1000000)
            ) q);
        END IF;
        IF p_action = 'cultivation_fields' THEN
            RETURN (SELECT coalesce(jsonb_agg(x.item - 'activeAreaM2' || jsonb_build_object(
                'activeMainAreaM2',(SELECT coalesce(sum(c.area_m2),0)::text FROM farmdesk.cultivations c
                    WHERE c.organization_id = p_org AND c.farm_id = p_farm AND c.field_id = (x.item->>'id')::uuid
                        AND c.status = 'active' AND NOT c.is_intercrop)) ORDER BY x.ordinal),'[]'::jsonb)
                FROM jsonb_array_elements(result) WITH ORDINALITY x(item,ordinal));
        END IF;
        IF p_action = 'cultivation_summary' THEN
            RETURN result || jsonb_build_object('areaM2',(SELECT coalesce(sum(c.area_m2),0)::text
                FROM farmdesk.cultivations c WHERE c.organization_id = p_org AND c.farm_id = p_farm
                    AND c.status = 'active' AND NOT c.is_intercrop));
        END IF;
        IF p_action = 'cultivation_detail' THEN
            SELECT c.* INTO updated FROM farmdesk.cultivations c
                WHERE c.organization_id = p_org AND c.farm_id = p_farm AND c.id = (result->>'id')::uuid;
            SELECT coalesce(sum(c.area_m2),0) INTO active_main FROM farmdesk.cultivations c
                WHERE c.organization_id = p_org AND c.farm_id = p_farm AND c.field_id = updated.field_id
                    AND c.status = 'active' AND NOT c.is_intercrop;
            RETURN result - 'activeAreaM2' || jsonb_build_object(
                'activeMainAreaM2',active_main::text,'isIntercrop',updated.is_intercrop,'existingCrop',updated.existing_crop,
                'expectedHarvestOn',updated.expected_harvest_on,'recurringHarvest',coalesce(updated.recurring_harvest,
                    (SELECT c.crop_type = 'perennial' FROM farmdesk.crops c
                        WHERE c.organization_id = p_org AND c.id = updated.crop_id)));
        END IF;
        RETURN result;
    END IF;

    IF p_org IS NULL OR p_farm IS NULL OR jsonb_typeof(p_input) IS DISTINCT FROM 'object' THEN
        RETURN '{"error":"INVALID"}';
    END IF;
    authority := farmdesk.tenant_request(p_session,p_org,'organization','{}'::jsonb);
    IF authority ? 'error' THEN RETURN authority; END IF;
    actor := farmdesk.request_user_id();
    owner_access := (authority->>'isOwner')::boolean;
    permission_code := CASE WHEN p_action = 'cultivation_create' THEN 'cultivation.create' ELSE 'cultivation.update' END;
    IF NOT owner_access AND NOT (authority->'permissions' ? permission_code) THEN
        RETURN '{"error":"FORBIDDEN"}';
    END IF;
    SELECT f.status INTO farm_status FROM farmdesk.farms f WHERE f.organization_id = p_org AND f.id = p_farm
        AND (owner_access OR EXISTS (SELECT 1 FROM farmdesk.farm_memberships m
            WHERE m.organization_id = p_org AND m.farm_id = p_farm AND m.user_id = actor AND m.status = 'active'));
    IF NOT FOUND THEN RETURN '{"error":"NOT_FOUND"}'; END IF;
    IF farm_status <> 'active' THEN RETURN '{"error":"CONFLICT"}'; END IF;
    PERFORM set_config('farmdesk.field_farm_id',p_farm::text,true);

    IF jsonb_typeof(p_input->'isIntercrop') IS DISTINCT FROM 'boolean'
        OR jsonb_typeof(p_input->'existingCrop') IS DISTINCT FROM 'boolean'
        OR jsonb_typeof(p_input->'recurringHarvest') IS DISTINCT FROM 'boolean'
    THEN RETURN '{"error":"INVALID"}'; END IF;
    IF NOT (p_input->>'existingCrop')::boolean AND p_input->>'plantedOn' IS NULL THEN
        RETURN '{"error":"PLANTING_DATE_REQUIRED"}';
    END IF;
    record_id := (p_input->>'id')::uuid;
    expected_harvest := (p_input->>'expectedHarvestOn')::date;
    IF record_id IS NULL THEN RETURN '{"error":"INVALID"}'; END IF;
    IF p_action = 'cultivation_create' THEN
        PERFORM pg_advisory_xact_lock(hashtextextended('cultivation_create:' || record_id::text,0));
        IF EXISTS (SELECT 1 FROM farmdesk.auth_events e WHERE e.organization_id = p_org AND e.farm_id = p_farm
            AND e.actor_user_id = actor AND e.cultivation_id = record_id AND e.event_type = 'farm_cultivation_created') THEN
            RETURN jsonb_build_object('id',record_id,'created',false);
        END IF;
    END IF;

    -- Errors from a delegated write abort this subtransaction so related
    -- master records and their audit events never survive a failed save.
    BEGIN
        target_field := (p_input->>'fieldId')::uuid;
        field_input := p_input->'newField';
        IF field_input IS NOT NULL THEN
            IF p_action <> 'cultivation_create' OR target_field IS NOT NULL OR jsonb_typeof(field_input) <> 'object' THEN
                RETURN '{"error":"INVALID"}';
            END IF;
            target_field := gen_random_uuid();
            related := farmdesk.field_request(p_session,p_org,p_farm,'create',
                field_input || jsonb_build_object('id',target_field));
            IF related ? 'error' THEN
                RAISE EXCEPTION USING ERRCODE = 'PZ009', MESSAGE = CASE
                    WHEN related->>'error' = 'FORBIDDEN' THEN 'FIELD_CREATE_FORBIDDEN' ELSE related->>'error' END;
            END IF;
        END IF;
        IF target_field IS NULL THEN RETURN '{"error":"INVALID"}'; END IF;

        crop_name := btrim(p_input->>'cropName');
        IF crop_name IS NULL OR length(crop_name) NOT BETWEEN 1 AND 160 OR crop_name ~ '[[:cntrl:]]' THEN
            RAISE EXCEPTION USING ERRCODE = 'PZ009', MESSAGE = 'INVALID';
        END IF;
        IF p_action = 'cultivation_update' THEN
            SELECT c.crop_id INTO target_crop FROM farmdesk.cultivations c
            JOIN farmdesk.crops p ON (p.organization_id,p.id) = (c.organization_id,c.crop_id)
            WHERE c.organization_id = p_org AND c.farm_id = p_farm AND c.id = record_id
                AND lower(p.name) = lower(crop_name);
        END IF;
        IF target_crop IS NULL THEN
            PERFORM pg_advisory_xact_lock(hashtextextended('crop-name:' || p_org::text || ':' || lower(crop_name),0));
            SELECT c.id INTO target_crop FROM farmdesk.crops c
                WHERE c.organization_id = p_org AND c.status = 'active' AND lower(c.name) = lower(crop_name);
            IF target_crop IS NULL THEN
                target_crop := gen_random_uuid();
                related := farmdesk.crop_request_v8(p_session,p_org,NULL,'crop_create',jsonb_build_object(
                    'id',target_crop,'name',crop_name,'cropType',
                    CASE WHEN (p_input->>'recurringHarvest')::boolean THEN 'perennial' ELSE 'seasonal' END));
                IF related->>'error' = 'DUPLICATE_CROP' THEN
                    SELECT c.id INTO target_crop FROM farmdesk.crops c
                        WHERE c.organization_id = p_org AND c.status = 'active' AND lower(c.name) = lower(crop_name);
                END IF;
                IF related ? 'error' AND (related->>'error' <> 'DUPLICATE_CROP' OR target_crop IS NULL) THEN
                    RAISE EXCEPTION USING ERRCODE = 'PZ009', MESSAGE = CASE
                        WHEN related->>'error' = 'FORBIDDEN' THEN 'CROP_CREATE_FORBIDDEN' ELSE related->>'error' END;
                END IF;
            END IF;
        END IF;

        -- The existing operation enforces association, revision, status and
        -- exact-area checks, serializes field changes and records the audit event.
        IF p_action = 'cultivation_update' AND p_input->>'plantedOn' IS NULL THEN
            UPDATE farmdesk.cultivations c SET existing_crop = true
                WHERE c.organization_id = p_org AND c.farm_id = p_farm AND c.id = record_id
                    AND c.revision = (p_input->>'revision')::integer AND NOT c.existing_crop;
        END IF;
        result := farmdesk.crop_request_v8(p_session,p_org,p_farm,p_action,p_input ||
            jsonb_build_object('fieldId',target_field,'cropId',target_crop));
        IF result ? 'error' THEN RAISE EXCEPTION USING ERRCODE = 'PZ009', MESSAGE = result->>'error'; END IF;

        UPDATE farmdesk.cultivations c SET is_intercrop = (p_input->>'isIntercrop')::boolean,
            existing_crop = (p_input->>'existingCrop')::boolean,
            expected_harvest_on = expected_harvest,
            recurring_harvest = (p_input->>'recurringHarvest')::boolean
            WHERE c.organization_id = p_org AND c.farm_id = p_farm AND c.id = record_id RETURNING c.* INTO updated;
        SELECT coalesce(sum(c.area_m2),0) INTO active_main FROM farmdesk.cultivations c
            WHERE c.organization_id = p_org AND c.farm_id = p_farm AND c.field_id = target_field
                AND c.status = 'active' AND NOT c.is_intercrop;
        RETURN result || (SELECT jsonb_build_object(
            'exceedsDeclared',updated.area_m2 > f.area_m2 OR active_main > f.area_m2,
            'field',jsonb_build_object('id',f.id,'name',f.name,'areaUnit',f.area_display_unit,
                'areaM2',f.area_m2::text,'activeMainAreaM2',active_main::text))
            FROM farmdesk.fields f WHERE f.organization_id = p_org AND f.farm_id = p_farm AND f.id = target_field);
    EXCEPTION WHEN SQLSTATE 'PZ009' THEN
        GET STACKED DIAGNOSTICS failure = MESSAGE_TEXT;
        RETURN jsonb_build_object('error',failure);
    END;
END;
$$;
REVOKE ALL ON FUNCTION farmdesk.crop_request(bytea,uuid,uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.crop_request(bytea,uuid,uuid,text,jsonb) TO farmdesk_app;
RESET ROLE;
REVOKE CREATE ON SCHEMA farmdesk FROM farmdesk_tenant_executor;
