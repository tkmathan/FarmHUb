-- Runtime permissions are intentionally read-only until authorization and
-- controlled mutation paths have been implemented.
REVOKE ALL ON ALL TABLES IN SCHEMA farmdesk FROM PUBLIC, farmdesk_app;

ALTER TABLE farmdesk.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmdesk.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmdesk.organization_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmdesk.farms ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmdesk.farm_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmdesk.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmdesk.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmdesk.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmdesk.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmdesk.invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmdesk.password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmdesk.auth_events ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION farmdesk.request_organization_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $$
    SELECT nullif(current_setting('farmdesk.organization_id', true), '')::uuid;
$$;

CREATE FUNCTION farmdesk.request_user_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $$
    SELECT nullif(current_setting('farmdesk.user_id', true), '')::uuid;
$$;

REVOKE ALL ON FUNCTION farmdesk.request_organization_id(), farmdesk.request_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.request_organization_id(), farmdesk.request_user_id() TO farmdesk_app;

GRANT SELECT ON farmdesk.organizations, farmdesk.organization_memberships,
    farmdesk.farms, farmdesk.farm_memberships, farmdesk.roles,
    farmdesk.role_permissions, farmdesk.permissions TO farmdesk_app;

CREATE POLICY request_organization_membership ON farmdesk.organization_memberships
    FOR SELECT TO farmdesk_app
    USING (
        organization_id = (SELECT farmdesk.request_organization_id())
        AND user_id = (SELECT farmdesk.request_user_id())
        AND status = 'active'
    );

CREATE POLICY request_organization ON farmdesk.organizations
    FOR SELECT TO farmdesk_app
    USING (
        status = 'active'
        AND EXISTS (
            SELECT 1 FROM farmdesk.organization_memberships AS m
            WHERE m.organization_id = organizations.id
        )
    );

CREATE POLICY request_farm_membership ON farmdesk.farm_memberships
    FOR SELECT TO farmdesk_app
    USING (
        organization_id = (SELECT farmdesk.request_organization_id())
        AND user_id = (SELECT farmdesk.request_user_id())
        AND status = 'active'
        AND EXISTS (SELECT 1 FROM farmdesk.organizations AS o WHERE o.id = farm_memberships.organization_id)
    );

CREATE POLICY request_farm ON farmdesk.farms
    FOR SELECT TO farmdesk_app
    USING (
        status = 'active'
        AND EXISTS (
            SELECT 1 FROM farmdesk.organizations AS o
            WHERE o.id = farms.organization_id
              AND (
                o.owner_user_id = (SELECT farmdesk.request_user_id())
                OR EXISTS (SELECT 1 FROM farmdesk.farm_memberships AS m WHERE m.farm_id = farms.id)
              )
        )
    );

CREATE POLICY request_roles ON farmdesk.roles
    FOR SELECT TO farmdesk_app
    USING (
        status = 'active'
        AND EXISTS (SELECT 1 FROM farmdesk.organizations AS o WHERE o.id = roles.organization_id)
    );

CREATE POLICY request_role_permissions ON farmdesk.role_permissions
    FOR SELECT TO farmdesk_app
    USING (EXISTS (SELECT 1 FROM farmdesk.roles AS r WHERE r.id = role_permissions.role_id));

-- The auth tables have no runtime policies or grants. Their later access
-- paths require separate, narrowly scoped operations. public.schema_migrations
-- is outside this schema and retains its existing ownership and grants.
