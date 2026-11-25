CREATE TABLE farmdesk.sessions (
    id uuid PRIMARY KEY DEFAULT pg_catalog.uuidv7(),
    user_id uuid NOT NULL REFERENCES farmdesk.users (id),
    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'expired')),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    CHECK (expires_at > created_at AND expires_at - created_at <= interval '720 hours'),
    CHECK (revoked_at IS NULL OR revoked_at >= created_at),
    CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))
);

CREATE TABLE farmdesk.invitations (
    id uuid PRIMARY KEY DEFAULT pg_catalog.uuidv7(),
    kind text NOT NULL CHECK (kind IN ('owner_onboarding', 'organization_member')),
    organization_id uuid REFERENCES farmdesk.organizations (id),
    role_id uuid,
    role_scope text GENERATED ALWAYS AS ('organization'::text) STORED,
    created_by_user_id uuid NOT NULL REFERENCES farmdesk.users (id),
    intended_mobile_number text NOT NULL CHECK (intended_mobile_number ~ '^\+[1-9][0-9]{1,14}$'),
    intended_user_id uuid REFERENCES farmdesk.users (id),
    proposed_organization_name text CHECK (
        length(btrim(proposed_organization_name)) BETWEEN 1 AND 160
        AND proposed_organization_name = btrim(proposed_organization_name)
    ),
    proposed_organization_type text CHECK (proposed_organization_type IN ('individual', 'company')),
    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
    accepted_at timestamptz,
    revoked_at timestamptz,
    accepted_by_user_id uuid,
    accepted_organization_id uuid,
    FOREIGN KEY (organization_id, role_id, role_scope)
        REFERENCES farmdesk.roles (organization_key, id, scope),
    FOREIGN KEY (accepted_organization_id, accepted_by_user_id)
        REFERENCES farmdesk.organization_memberships (organization_id, user_id),
    CHECK (
        (kind = 'owner_onboarding' AND organization_id IS NULL AND role_id IS NULL
         AND proposed_organization_name IS NOT NULL AND proposed_organization_type IS NOT NULL)
        OR
        (kind = 'organization_member' AND organization_id IS NOT NULL AND role_id IS NOT NULL
         AND proposed_organization_name IS NULL AND proposed_organization_type IS NULL)
    ),
    CHECK ((status = 'accepted') = (accepted_at IS NOT NULL)),
    CHECK ((status = 'accepted') = (accepted_by_user_id IS NOT NULL)),
    CHECK ((status = 'accepted') = (accepted_organization_id IS NOT NULL)),
    CHECK (accepted_at IS NULL OR (accepted_at >= created_at AND accepted_at < expires_at)),
    CHECK (accepted_by_user_id IS NULL OR intended_user_id IS NULL OR accepted_by_user_id = intended_user_id),
    CHECK (accepted_organization_id IS NULL OR organization_id IS NULL OR accepted_organization_id = organization_id),
    CHECK ((status = 'revoked') = (revoked_at IS NOT NULL)),
    CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);

CREATE TABLE farmdesk.password_reset_tokens (
    id uuid PRIMARY KEY DEFAULT pg_catalog.uuidv7(),
    user_id uuid NOT NULL REFERENCES farmdesk.users (id),
    issued_by_user_id uuid NOT NULL REFERENCES farmdesk.users (id),
    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'consumed', 'revoked', 'expired')),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
    consumed_at timestamptz,
    revoked_at timestamptz,
    CHECK ((status = 'consumed') = (consumed_at IS NOT NULL)),
    CHECK (consumed_at IS NULL OR (consumed_at >= created_at AND consumed_at < expires_at)),
    CHECK ((status = 'revoked') = (revoked_at IS NOT NULL)),
    CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);

CREATE TABLE farmdesk.auth_events (
    id uuid PRIMARY KEY DEFAULT pg_catalog.uuidv7(),
    event_type text NOT NULL CHECK (event_type IN (
        'login_succeeded', 'login_failed', 'session_revoked', 'invitation_issued',
        'invitation_accepted', 'invitation_revoked', 'password_reset_issued',
        'password_reset_completed', 'password_reset_revoked', 'account_disabled',
        'platform_admin_granted', 'platform_admin_revoked'
    )),
    actor_user_id uuid REFERENCES farmdesk.users (id),
    subject_user_id uuid REFERENCES farmdesk.users (id),
    organization_id uuid REFERENCES farmdesk.organizations (id),
    farm_id uuid,
    occurred_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (organization_id, farm_id) REFERENCES farmdesk.farms (organization_id, id),
    CHECK (farm_id IS NULL OR organization_id IS NOT NULL)
);

CREATE INDEX sessions_user_idx ON farmdesk.sessions (user_id, created_at);
CREATE INDEX invitations_org_idx ON farmdesk.invitations (organization_id, created_at);
CREATE INDEX invitations_role_idx ON farmdesk.invitations (role_id) WHERE role_id IS NOT NULL;
CREATE INDEX invitations_pending_mobile_idx ON farmdesk.invitations (intended_mobile_number, expires_at)
    WHERE status = 'pending';
CREATE INDEX invitations_created_by_idx ON farmdesk.invitations (created_by_user_id);
CREATE INDEX invitations_intended_user_idx ON farmdesk.invitations (intended_user_id)
    WHERE intended_user_id IS NOT NULL;
CREATE INDEX invitations_acceptance_idx ON farmdesk.invitations (accepted_organization_id, accepted_by_user_id)
    WHERE accepted_organization_id IS NOT NULL;
CREATE INDEX password_reset_tokens_user_idx ON farmdesk.password_reset_tokens (user_id, created_at);
CREATE INDEX password_reset_tokens_issuer_idx ON farmdesk.password_reset_tokens (issued_by_user_id);
CREATE INDEX auth_events_org_time_idx ON farmdesk.auth_events (organization_id, occurred_at);
CREATE INDEX auth_events_subject_time_idx ON farmdesk.auth_events (subject_user_id, occurred_at);
CREATE INDEX auth_events_actor_idx ON farmdesk.auth_events (actor_user_id) WHERE actor_user_id IS NOT NULL;
CREATE INDEX auth_events_farm_idx ON farmdesk.auth_events (organization_id, farm_id) WHERE farm_id IS NOT NULL;
