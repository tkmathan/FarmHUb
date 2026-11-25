CREATE SCHEMA farmdesk;
REVOKE ALL ON SCHEMA farmdesk FROM PUBLIC;
GRANT USAGE ON SCHEMA farmdesk TO farmdesk_app;

CREATE TABLE farmdesk.users (
    id uuid PRIMARY KEY DEFAULT pg_catalog.uuidv7(),
    mobile_number text NOT NULL UNIQUE CHECK (mobile_number ~ '^\+[1-9][0-9]{1,14}$'),
    password_hash text NOT NULL CHECK (length(password_hash) BETWEEN 1 AND 512),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at >= created_at),
    UNIQUE (id, status)
);

CREATE TABLE farmdesk.organizations (
    id uuid PRIMARY KEY DEFAULT pg_catalog.uuidv7()
        CHECK (id <> '00000000-0000-0000-0000-000000000000'),
    owner_user_id uuid NOT NULL,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160 AND name = btrim(name)),
    organization_type text NOT NULL CHECK (organization_type IN ('individual', 'company')),
    country_code text NOT NULL DEFAULT 'IN' CHECK (country_code ~ '^[A-Z]{2}$'),
    default_currency text NOT NULL DEFAULT 'INR' CHECK (default_currency ~ '^[A-Z]{3}$'),
    contact_email text CHECK (contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+$' AND length(contact_email) <= 254),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    active_owner_status text GENERATED ALWAYS AS (CASE WHEN status = 'active' THEN 'active' END) STORED,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at >= created_at)
);

CREATE TABLE farmdesk.permissions (
    code text PRIMARY KEY CHECK (length(code) <= 96 AND code ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
    scope text NOT NULL CHECK (scope IN ('platform', 'organization', 'farm')),
    description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 240),
    UNIQUE (code, scope)
);

-- NULL organization identifies a system template. The reserved key makes
-- composite foreign keys enforce ownership for templates and tenant roles alike.
CREATE TABLE farmdesk.roles (
    id uuid PRIMARY KEY DEFAULT pg_catalog.uuidv7(),
    organization_id uuid REFERENCES farmdesk.organizations (id),
    organization_key uuid GENERATED ALWAYS AS (
        coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid)
    ) STORED,
    scope text NOT NULL CHECK (scope IN ('organization', 'farm')),
    code text NOT NULL CHECK (length(code) <= 64 AND code ~ '^[a-z][a-z0-9_]*$'),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at >= created_at),
    UNIQUE NULLS NOT DISTINCT (organization_id, scope, code),
    UNIQUE (organization_key, id, scope)
);

CREATE TABLE farmdesk.role_permissions (
    role_id uuid NOT NULL,
    organization_id uuid REFERENCES farmdesk.organizations (id),
    organization_key uuid GENERATED ALWAYS AS (
        coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid)
    ) STORED,
    scope text NOT NULL CHECK (scope IN ('organization', 'farm')),
    permission_code text NOT NULL,
    PRIMARY KEY (role_id, permission_code),
    FOREIGN KEY (organization_key, role_id, scope)
        REFERENCES farmdesk.roles (organization_key, id, scope),
    FOREIGN KEY (permission_code, scope) REFERENCES farmdesk.permissions (code, scope)
);

CREATE TABLE farmdesk.organization_memberships (
    organization_id uuid NOT NULL REFERENCES farmdesk.organizations (id),
    user_id uuid NOT NULL REFERENCES farmdesk.users (id),
    role_id uuid NOT NULL,
    role_scope text GENERATED ALWAYS AS ('organization'::text) STORED,
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    active_user_status text GENERATED ALWAYS AS (CASE WHEN status = 'active' THEN 'active' END) STORED,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at >= created_at),
    PRIMARY KEY (organization_id, user_id),
    UNIQUE (organization_id, user_id, status),
    FOREIGN KEY (organization_id, role_id, role_scope)
        REFERENCES farmdesk.roles (organization_key, id, scope),
    FOREIGN KEY (user_id, active_user_status) REFERENCES farmdesk.users (id, status)
        DEFERRABLE INITIALLY DEFERRED
);

ALTER TABLE farmdesk.organizations
    ADD CONSTRAINT organization_owner_membership
        FOREIGN KEY (id, owner_user_id)
        REFERENCES farmdesk.organization_memberships (organization_id, user_id)
        DEFERRABLE INITIALLY DEFERRED,
    ADD CONSTRAINT organization_active_owner
        FOREIGN KEY (id, owner_user_id, active_owner_status)
        REFERENCES farmdesk.organization_memberships (organization_id, user_id, status)
        DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE farmdesk.farms (
    id uuid PRIMARY KEY DEFAULT pg_catalog.uuidv7(),
    organization_id uuid NOT NULL REFERENCES farmdesk.organizations (id),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160 AND name = btrim(name)),
    total_area_m2 numeric(18, 3) CHECK (total_area_m2 > 0 AND total_area_m2 < 'Infinity'::numeric),
    area_display_unit text NOT NULL DEFAULT 'acre' CHECK (area_display_unit IN ('m2', 'hectare', 'acre')),
    locality text CHECK (length(btrim(locality)) BETWEEN 1 AND 120),
    district text CHECK (length(btrim(district)) BETWEEN 1 AND 120),
    region text CHECK (length(btrim(region)) BETWEEN 1 AND 120),
    country_code text NOT NULL DEFAULT 'IN' CHECK (country_code ~ '^[A-Z]{2}$'),
    latitude numeric CHECK (latitude BETWEEN -90 AND 90 AND scale(latitude) <= 6),
    longitude numeric CHECK (longitude BETWEEN -180 AND 180 AND scale(longitude) <= 6),
    timezone text NOT NULL DEFAULT 'Asia/Kolkata' CHECK (length(timezone) BETWEEN 1 AND 100),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at >= created_at),
    UNIQUE (organization_id, id),
    CHECK ((latitude IS NULL) = (longitude IS NULL))
);

CREATE FUNCTION farmdesk.check_farm_timezone() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
    IF (NEW.timezone <> 'UTC' AND strpos(NEW.timezone, '/') = 0)
        OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = NEW.timezone)
    THEN
        RAISE EXCEPTION 'Invalid IANA timezone' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION farmdesk.check_farm_timezone() FROM PUBLIC;

CREATE TRIGGER farm_timezone_check
    BEFORE INSERT OR UPDATE OF timezone ON farmdesk.farms
    FOR EACH ROW EXECUTE FUNCTION farmdesk.check_farm_timezone();

CREATE TABLE farmdesk.farm_memberships (
    organization_id uuid NOT NULL,
    farm_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role_id uuid NOT NULL,
    role_scope text GENERATED ALWAYS AS ('farm'::text) STORED,
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    active_membership_status text GENERATED ALWAYS AS (CASE WHEN status = 'active' THEN 'active' END) STORED,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at >= created_at),
    PRIMARY KEY (farm_id, user_id),
    FOREIGN KEY (organization_id, farm_id) REFERENCES farmdesk.farms (organization_id, id),
    FOREIGN KEY (organization_id, user_id) REFERENCES farmdesk.organization_memberships (organization_id, user_id),
    FOREIGN KEY (organization_id, user_id, active_membership_status)
        REFERENCES farmdesk.organization_memberships (organization_id, user_id, status)
        DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (organization_id, role_id, role_scope)
        REFERENCES farmdesk.roles (organization_key, id, scope)
);

CREATE TABLE farmdesk.platform_admins (
    user_id uuid PRIMARY KEY REFERENCES farmdesk.users (id),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at timestamptz CHECK (revoked_at >= created_at),
    CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))
);

CREATE INDEX organization_memberships_user_idx ON farmdesk.organization_memberships (user_id, organization_id);
CREATE INDEX organization_memberships_role_idx ON farmdesk.organization_memberships (role_id);
CREATE INDEX farm_memberships_user_idx ON farmdesk.farm_memberships (user_id, organization_id);
CREATE INDEX farm_memberships_role_idx ON farmdesk.farm_memberships (role_id);
CREATE INDEX role_permissions_org_idx ON farmdesk.role_permissions (organization_id, role_id);
CREATE INDEX role_permissions_permission_idx ON farmdesk.role_permissions (permission_code);

INSERT INTO farmdesk.permissions (code, scope, description) VALUES
    ('platform.organizations.invite', 'platform', 'Issue owner onboarding invitations'),
    ('platform.admins.manage', 'platform', 'Manage platform administrator assignments'),
    ('platform.auth.recover', 'platform', 'Assist with platform-authorized account recovery'),
    ('organization.profile.read', 'organization', 'Read organization profile'),
    ('organization.profile.update', 'organization', 'Update organization profile'),
    ('organization.farms.create', 'organization', 'Create farms in the organization'),
    ('organization.members.manage', 'organization', 'Manage organization memberships and employee invitations'),
    ('organization.roles.manage', 'organization', 'Manage tenant role definitions and grants'),
    ('farm.profile.read', 'farm', 'Read farm profile'),
    ('farm.profile.update', 'farm', 'Update farm profile'),
    ('farm.members.manage', 'farm', 'Manage farm membership');

INSERT INTO farmdesk.roles (scope, code, name) VALUES
    ('organization', 'organization_admin', 'Organization administrator'),
    ('organization', 'organization_member', 'Organization member'),
    ('farm', 'farm_manager', 'Farm manager'),
    ('farm', 'farm_member', 'Farm member');

INSERT INTO farmdesk.role_permissions (role_id, scope, permission_code)
SELECT r.id, r.scope, p.code
FROM farmdesk.roles AS r
JOIN farmdesk.permissions AS p ON p.scope = r.scope
WHERE r.organization_id IS NULL
  AND (
    r.code IN ('organization_admin', 'farm_manager')
    OR (r.code = 'organization_member' AND p.code = 'organization.profile.read')
    OR (r.code = 'farm_member' AND p.code = 'farm.profile.read')
  );
