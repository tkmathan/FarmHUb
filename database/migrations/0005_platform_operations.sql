-- Pending organizations have no owner. Every other lifecycle state retains one.
ALTER TABLE farmdesk.organizations ALTER COLUMN owner_user_id DROP NOT NULL;
ALTER TABLE farmdesk.organizations DROP CONSTRAINT organizations_status_check,
    ADD CONSTRAINT organizations_status_check CHECK (status IN ('pending','active','suspended','archived')),
    ADD CONSTRAINT organizations_owner_state CHECK ((status = 'pending') = (owner_user_id IS NULL)),
    ADD COLUMN platform_request_id uuid UNIQUE;
ALTER TABLE farmdesk.invitations
    ADD COLUMN pending_organization_id uuid REFERENCES farmdesk.organizations(id),
    ADD CONSTRAINT pending_organization_invitation CHECK (
        pending_organization_id IS NULL OR (kind='owner_onboarding' AND
        (accepted_organization_id IS NULL OR accepted_organization_id=pending_organization_id)));
CREATE UNIQUE INDEX platform_pending_owner_invite_idx ON farmdesk.invitations(pending_organization_id)
    WHERE pending_organization_id IS NOT NULL AND status='pending';
CREATE INDEX platform_org_list_idx ON farmdesk.organizations(status,created_at DESC,id DESC);
CREATE INDEX platform_audit_time_idx ON farmdesk.auth_events(occurred_at DESC,id DESC);
ALTER TABLE farmdesk.auth_events ADD COLUMN reason text CHECK (length(reason) BETWEEN 1 AND 240);
ALTER TABLE farmdesk.auth_events DROP CONSTRAINT auth_events_event_type_check,
    ADD CONSTRAINT auth_events_event_type_check CHECK (event_type IN (
    'login_succeeded','login_failed','logout','session_revoked','password_changed','invitation_issued',
    'invitation_accepted','invitation_revoked','security_operation_rejected','password_reset_issued',
    'password_reset_completed','password_reset_revoked','account_disabled','platform_admin_granted',
    'platform_admin_revoked','organization_created','organization_updated','organization_suspended',
    'organization_reactivated','account_reactivated','platform_recovery_authorized'));

CREATE ROLE farmdesk_platform_executor NOLOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS;
GRANT farmdesk_platform_executor TO CURRENT_USER WITH SET TRUE;
GRANT USAGE, CREATE ON SCHEMA farmdesk TO farmdesk_platform_executor;
GRANT SELECT (id,mobile_number,status,created_at) ON farmdesk.users TO farmdesk_platform_executor;
GRANT SELECT (id,organization_id,status) ON farmdesk.farms TO farmdesk_platform_executor;
GRANT SELECT (id,kind,organization_id,pending_organization_id,accepted_organization_id,intended_mobile_number,
    status,created_at,expires_at) ON farmdesk.invitations TO farmdesk_platform_executor;
GRANT SELECT (id,owner_user_id,name,organization_type,country_code,default_currency,contact_email,
    status,platform_request_id,created_at,updated_at) ON farmdesk.organizations TO farmdesk_platform_executor;
GRANT SELECT (user_id,organization_id,status) ON farmdesk.organization_memberships,farmdesk.farm_memberships TO farmdesk_platform_executor;
GRANT SELECT (user_id,status) ON farmdesk.platform_admins TO farmdesk_platform_executor;
GRANT SELECT (user_id,status) ON farmdesk.sessions TO farmdesk_platform_executor;
GRANT SELECT (id,event_type,actor_user_id,subject_user_id,organization_id,occurred_at,reason)
    ON farmdesk.auth_events TO farmdesk_platform_executor;
GRANT INSERT (name,organization_type,country_code,default_currency,contact_email,status,platform_request_id),
    UPDATE (name,organization_type,country_code,default_currency,contact_email,status,updated_at)
    ON farmdesk.organizations TO farmdesk_platform_executor;
GRANT INSERT (kind,pending_organization_id,created_by_user_id,intended_mobile_number,intended_user_id,
    proposed_organization_name,proposed_organization_type,token_hash,created_at,expires_at),
    UPDATE (status,revoked_at) ON farmdesk.invitations TO farmdesk_platform_executor;
GRANT UPDATE (status,updated_at) ON farmdesk.users,farmdesk.organization_memberships,farmdesk.farm_memberships TO farmdesk_platform_executor;
GRANT UPDATE (status,revoked_at) ON farmdesk.sessions TO farmdesk_platform_executor;
GRANT INSERT (event_type,actor_user_id,subject_user_id,organization_id,reason) ON farmdesk.auth_events TO farmdesk_platform_executor;
GRANT EXECUTE ON FUNCTION farmdesk.auth_actor(bytea),farmdesk.auth_issue_reset(bytea,uuid,bytea,text) TO farmdesk_platform_executor;
GRANT UPDATE (owner_user_id,status,updated_at) ON farmdesk.organizations TO farmdesk_auth_executor;
CREATE POLICY auth_executor_activation ON farmdesk.organizations FOR UPDATE TO farmdesk_auth_executor
    USING (status='pending') WITH CHECK (status='active' AND owner_user_id IS NOT NULL);
CREATE POLICY platform_executor_s ON farmdesk.users FOR SELECT TO farmdesk_platform_executor USING (true);
CREATE POLICY platform_executor_u ON farmdesk.users FOR UPDATE TO farmdesk_platform_executor USING (true) WITH CHECK (true);
CREATE POLICY platform_executor_s ON farmdesk.farms FOR SELECT TO farmdesk_platform_executor USING (true);
CREATE POLICY platform_executor_s ON farmdesk.invitations FOR SELECT TO farmdesk_platform_executor USING (true);
CREATE POLICY platform_executor_i ON farmdesk.invitations FOR INSERT TO farmdesk_platform_executor WITH CHECK (true);
CREATE POLICY platform_executor_u ON farmdesk.invitations FOR UPDATE TO farmdesk_platform_executor USING (true) WITH CHECK (true);
CREATE POLICY platform_executor_s ON farmdesk.organizations FOR SELECT TO farmdesk_platform_executor USING (true);
CREATE POLICY platform_executor_i ON farmdesk.organizations FOR INSERT TO farmdesk_platform_executor WITH CHECK (true);
CREATE POLICY platform_executor_u ON farmdesk.organizations FOR UPDATE TO farmdesk_platform_executor USING (true) WITH CHECK (true);
CREATE POLICY platform_executor_s ON farmdesk.organization_memberships FOR SELECT TO farmdesk_platform_executor USING (true);
CREATE POLICY platform_executor_u ON farmdesk.organization_memberships FOR UPDATE TO farmdesk_platform_executor USING (true) WITH CHECK (true);
CREATE POLICY platform_executor_s ON farmdesk.farm_memberships FOR SELECT TO farmdesk_platform_executor USING (true);
CREATE POLICY platform_executor_u ON farmdesk.farm_memberships FOR UPDATE TO farmdesk_platform_executor USING (true) WITH CHECK (true);
CREATE POLICY platform_executor_s ON farmdesk.platform_admins FOR SELECT TO farmdesk_platform_executor USING (true);
CREATE POLICY platform_executor_s ON farmdesk.sessions FOR SELECT TO farmdesk_platform_executor USING (true);
CREATE POLICY platform_executor_u ON farmdesk.sessions FOR UPDATE TO farmdesk_platform_executor USING (true) WITH CHECK (true);
CREATE POLICY platform_executor_s ON farmdesk.auth_events FOR SELECT TO farmdesk_platform_executor USING (true);
CREATE POLICY platform_executor_i ON farmdesk.auth_events FOR INSERT TO farmdesk_platform_executor WITH CHECK (true);

CREATE FUNCTION farmdesk.platform_actor(p_session bytea) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT a.user_id FROM farmdesk.platform_admins a
 WHERE a.user_id=farmdesk.auth_actor(p_session) AND a.status='active';
$$;
REVOKE ALL ON FUNCTION farmdesk.platform_actor(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.platform_actor(bytea) TO farmdesk_app;
ALTER FUNCTION farmdesk.platform_actor(bytea) OWNER TO farmdesk_platform_executor;

CREATE FUNCTION farmdesk.tenant_membership_active(p_org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT p_org=farmdesk.request_organization_id() AND EXISTS (
  SELECT 1 FROM farmdesk.organizations o JOIN farmdesk.organization_memberships m ON m.organization_id=o.id
  WHERE o.id=p_org AND o.status='active' AND m.user_id=farmdesk.request_user_id() AND m.status='active'
 );
$$;
REVOKE ALL ON FUNCTION farmdesk.tenant_membership_active(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.tenant_membership_active(uuid) TO farmdesk_app;
GRANT EXECUTE ON FUNCTION farmdesk.request_user_id(),farmdesk.request_organization_id() TO farmdesk_platform_executor;
ALTER FUNCTION farmdesk.tenant_membership_active(uuid) OWNER TO farmdesk_platform_executor;
ALTER POLICY request_organization_membership ON farmdesk.organization_memberships
 USING (user_id=(SELECT farmdesk.request_user_id()) AND status='active'
    AND farmdesk.tenant_membership_active(organization_id));


CREATE FUNCTION farmdesk.platform_request(p_session bytea,p_action text,p_input jsonb,p_token bytea DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
 actor uuid;
 target uuid := (p_input->>'id')::uuid;
 request_id uuid := (p_input->>'requestId')::uuid;
 page_size int := least(greatest(coalesce((p_input->>'limit')::int,25),1),100);
 page_offset int := least(greatest(coalesce((p_input->>'offset')::int,0),0),1000000);
 search_value text := lower(coalesce(p_input->>'search',''));
 status_filter text := p_input->>'status';
 event_filter text := p_input->>'event';
 scope_filter uuid := (p_input->>'organizationId')::uuid;
 user_filter uuid := (p_input->>'userId')::uuid;
 effective_time timestamptz;
 organization record;
 account record;
 invitation record;
 recipient uuid;
 result jsonb;
 audit_type text;
 reason_value text := p_input->>'reason';
BEGIN
 IF p_action IN ('overview','organizations','organization','users','user','invitations','audit') THEN
    PERFORM pg_advisory_xact_lock_shared(624293100251);
 ELSE
    PERFORM pg_advisory_xact_lock(624293100251);
 END IF;
 actor := farmdesk.platform_actor(p_session);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 effective_time := clock_timestamp();

 CASE p_action
 WHEN 'overview' THEN
    SELECT jsonb_build_object(
      'totalOrganizations',count(o.id),
      'activeOrganizations',count(o.id) FILTER (WHERE o.status='active'),
      'pendingOrganizations',count(o.id) FILTER (WHERE o.status='pending'),
      'suspendedOrganizations',count(o.id) FILTER (WHERE o.status='suspended'),
      'activeFarms',(SELECT count(f.id) FROM farmdesk.farms f JOIN farmdesk.organizations t ON t.id=f.organization_id
         WHERE f.status='active' AND t.status='active'),
      'registeredUsers',(SELECT count(u.id) FROM farmdesk.users u),
      'pendingInvitations',(SELECT count(i.id) FROM farmdesk.invitations i
         WHERE i.status='pending' AND i.expires_at>effective_time))
    INTO result FROM farmdesk.organizations o;
 WHEN 'organizations' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(item) ORDER BY item.created_at DESC,item.id DESC),'[]'::jsonb) INTO result
    FROM (SELECT o.id,o.name,o.organization_type,o.country_code,o.default_currency,o.status,o.created_at
      FROM farmdesk.organizations o WHERE (status_filter IS NULL OR o.status=status_filter)
        AND (search_value='' OR strpos(lower(o.name),search_value)>0)
      ORDER BY o.created_at DESC,o.id DESC LIMIT page_size+1 OFFSET page_offset) item;
 WHEN 'organization' THEN
    SELECT jsonb_build_object('id',o.id,'name',o.name,'organization_type',o.organization_type,
      'country_code',o.country_code,'default_currency',o.default_currency,'contact_email',o.contact_email,
      'status',o.status,'created_at',o.created_at,'updated_at',o.updated_at,
      'owner',CASE WHEN u.id IS NOT NULL THEN jsonb_build_object('id',u.id,'mobile_number',u.mobile_number,'status',u.status) END,
      'farms',(SELECT count(f.id) FROM farmdesk.farms f WHERE f.organization_id=o.id),
      'members',(SELECT count(m.user_id) FROM farmdesk.organization_memberships m WHERE m.organization_id=o.id AND m.status='active'),
      'invitations',(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.created_at DESC,i.id DESC),'[]'::jsonb)
         FROM (SELECT x.id,x.kind,x.intended_mobile_number,x.created_at,x.expires_at,
           CASE WHEN x.status='pending' AND x.expires_at<=effective_time THEN 'expired' ELSE x.status END AS status
           FROM farmdesk.invitations x WHERE x.pending_organization_id=o.id OR x.organization_id=o.id
              OR x.accepted_organization_id=o.id ORDER BY x.created_at DESC,x.id DESC LIMIT 10) i))
    INTO result FROM farmdesk.organizations o LEFT JOIN farmdesk.users u ON u.id=o.owner_user_id WHERE o.id=target;
 WHEN 'users' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(item) ORDER BY item.created_at DESC,item.id DESC),'[]'::jsonb) INTO result
    FROM (SELECT u.id,u.mobile_number,u.status,u.created_at,coalesce(a.status='active',false) AS platform_access
      FROM farmdesk.users u LEFT JOIN farmdesk.platform_admins a ON a.user_id=u.id
      WHERE (status_filter IS NULL OR u.status=status_filter)
        AND (search_value='' OR strpos(u.mobile_number,search_value)>0)
      ORDER BY u.created_at DESC,u.id DESC LIMIT page_size+1 OFFSET page_offset) item;
 WHEN 'user' THEN
    SELECT jsonb_build_object('id',u.id,'mobile_number',u.mobile_number,'status',u.status,'created_at',u.created_at,
      'platform_access',coalesce(a.status='active',false),'platform_assignment',a.user_id IS NOT NULL,
      'organization_owner',EXISTS(SELECT 1 FROM farmdesk.organizations WHERE owner_user_id=u.id),
      'memberships',(SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.name,m.id),'[]'::jsonb)
        FROM (SELECT o.id,o.name,o.status AS organization_status,m.status
          FROM farmdesk.organization_memberships m JOIN farmdesk.organizations o ON o.id=m.organization_id
          WHERE m.user_id=u.id ORDER BY o.name,o.id LIMIT 25) m))
    INTO result FROM farmdesk.users u LEFT JOIN farmdesk.platform_admins a ON a.user_id=u.id WHERE u.id=target;
 WHEN 'invitations' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(item) ORDER BY item.created_at DESC,item.id DESC),'[]'::jsonb) INTO result
    FROM (SELECT i.id,i.kind,i.intended_mobile_number,i.created_at,i.expires_at,
        coalesce(i.pending_organization_id,i.organization_id,i.accepted_organization_id) AS organization_id,
        CASE WHEN i.status='pending' AND i.expires_at<=effective_time THEN 'expired' ELSE i.status END AS status
      FROM farmdesk.invitations i
      WHERE (scope_filter IS NULL OR scope_filter=coalesce(i.pending_organization_id,i.organization_id,i.accepted_organization_id))
        AND (status_filter IS NULL OR status_filter=(CASE WHEN i.status='pending' AND i.expires_at<=effective_time THEN 'expired' ELSE i.status END))
      ORDER BY i.created_at DESC,i.id DESC LIMIT page_size+1 OFFSET page_offset) item;
 WHEN 'audit' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(item) ORDER BY item.occurred_at DESC,item.id DESC),'[]'::jsonb) INTO result
    FROM (SELECT e.id,e.event_type,e.actor_user_id,e.subject_user_id,e.organization_id,e.occurred_at,e.reason
      FROM farmdesk.auth_events e
      WHERE (scope_filter IS NULL OR e.organization_id=scope_filter)
        AND (user_filter IS NULL OR e.actor_user_id=user_filter OR e.subject_user_id=user_filter)
        AND (event_filter IS NULL OR e.event_type=event_filter)
        AND (p_input->>'from' IS NULL OR e.occurred_at>=(p_input->>'from')::timestamptz)
        AND (p_input->>'to' IS NULL OR e.occurred_at<(p_input->>'to')::timestamptz)
      ORDER BY e.occurred_at DESC,e.id DESC LIMIT page_size+1 OFFSET page_offset) item;
 WHEN 'create_organization','replace_invitation' THEN
    IF p_token IS NULL OR octet_length(p_token)<>32 THEN RETURN jsonb_build_object('error','INVALID'); END IF;
    IF p_action='create_organization' THEN
      IF request_id IS NULL THEN RETURN jsonb_build_object('error','INVALID'); END IF;
      SELECT id INTO target FROM farmdesk.organizations WHERE platform_request_id=request_id;
      IF FOUND THEN RETURN jsonb_build_object('id',target,'created',false); END IF;
      INSERT INTO farmdesk.organizations(name,organization_type,country_code,default_currency,contact_email,status,platform_request_id)
       VALUES (p_input->>'name',p_input->>'type',coalesce(p_input->>'country','IN'),coalesce(p_input->>'currency','INR'),
          p_input->>'email','pending',request_id) RETURNING id INTO target;
      INSERT INTO farmdesk.auth_events(event_type,actor_user_id,organization_id) VALUES('organization_created',actor,target);
    END IF;
    SELECT id,name,organization_type,status INTO organization FROM farmdesk.organizations WHERE id=target;
    IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
    IF organization.status<>'pending' THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
    UPDATE farmdesk.invitations SET status='revoked',revoked_at=effective_time WHERE pending_organization_id=target AND status='pending';
    IF FOUND THEN
      INSERT INTO farmdesk.auth_events(event_type,actor_user_id,organization_id) VALUES('invitation_revoked',actor,target);
    END IF;
    SELECT id INTO recipient FROM farmdesk.users WHERE mobile_number=p_input->>'mobile';
    INSERT INTO farmdesk.invitations(kind,pending_organization_id,created_by_user_id,intended_mobile_number,intended_user_id,
      proposed_organization_name,proposed_organization_type,token_hash,created_at,expires_at)
    VALUES('owner_onboarding',target,actor,p_input->>'mobile',recipient,organization.name,organization.organization_type,
      p_token,effective_time,effective_time+interval '168 hours');
    INSERT INTO farmdesk.auth_events(event_type,actor_user_id,organization_id) VALUES('invitation_issued',actor,target);
    RETURN jsonb_build_object('id',target,'created',true);
 WHEN 'edit_organization','suspend','reactivate' THEN
    SELECT id,status,owner_user_id INTO organization FROM farmdesk.organizations WHERE id=target;
    IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
    IF organization.status='archived' THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
    IF p_action='edit_organization' THEN
      UPDATE farmdesk.organizations SET name=coalesce(p_input->>'name',name),
        organization_type=coalesce(p_input->>'type',organization_type),country_code=coalesce(p_input->>'country',country_code),
        default_currency=coalesce(p_input->>'currency',default_currency),
        contact_email=CASE WHEN p_input?'email' THEN p_input->>'email' ELSE contact_email END,updated_at=effective_time WHERE id=target;
      audit_type:='organization_updated';
    ELSIF p_action='suspend' THEN
      IF organization.status<>'active' THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
      IF p_input->>'confirmed' IS DISTINCT FROM 'true' OR coalesce(length(btrim(reason_value)),0) NOT BETWEEN 1 AND 240 THEN
         RETURN jsonb_build_object('error','INVALID');
      END IF;
      UPDATE farmdesk.organizations SET status='suspended',updated_at=effective_time WHERE id=target;
      audit_type:='organization_suspended';
    ELSE
      IF p_input->>'confirmed' IS DISTINCT FROM 'true' THEN RETURN jsonb_build_object('error','INVALID'); END IF;
      IF organization.status<>'suspended' OR NOT EXISTS(
        SELECT 1 FROM farmdesk.organization_memberships m JOIN farmdesk.users u ON u.id=m.user_id
        WHERE m.organization_id=target AND m.user_id=organization.owner_user_id AND m.status='active' AND u.status='active')
      THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
      UPDATE farmdesk.organizations SET status='active',updated_at=effective_time WHERE id=target;
      audit_type:='organization_reactivated';
    END IF;
    INSERT INTO farmdesk.auth_events(event_type,actor_user_id,organization_id,reason)
      VALUES(audit_type,actor,target,CASE WHEN p_action='suspend' THEN reason_value END);
    RETURN jsonb_build_object('id',target);
 WHEN 'deactivate_user','reactivate_user','recover_user' THEN
    IF p_input->>'confirmed' IS DISTINCT FROM 'true' THEN RETURN jsonb_build_object('error','INVALID'); END IF;
    SELECT id,status INTO account FROM farmdesk.users WHERE id=target;
    IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
    IF target=actor OR EXISTS(SELECT 1 FROM farmdesk.platform_admins WHERE user_id=target)
    THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
    IF p_action='recover_user' THEN
      IF coalesce(length(btrim(reason_value)),0) NOT BETWEEN 1 AND 240 OR p_token IS NULL
        OR p_input->>'verified' IS DISTINCT FROM 'true' THEN RETURN jsonb_build_object('error','INVALID'); END IF;
      IF NOT farmdesk.auth_issue_reset(p_session,target,p_token,p_input->>'reference')
      THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
      INSERT INTO farmdesk.auth_events(event_type,actor_user_id,subject_user_id,reason)
        VALUES('platform_recovery_authorized',actor,target,reason_value);
      RETURN jsonb_build_object('id',target,'created',true);
    END IF;
    IF p_action='deactivate_user' THEN
      IF account.status<>'active' OR EXISTS(SELECT 1 FROM farmdesk.organizations WHERE owner_user_id=target)
      THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
      UPDATE farmdesk.farm_memberships SET status='inactive',updated_at=effective_time WHERE user_id=target AND status='active';
      UPDATE farmdesk.organization_memberships SET status='inactive',updated_at=effective_time WHERE user_id=target AND status='active';
      UPDATE farmdesk.users SET status='disabled',updated_at=effective_time WHERE id=target;
      UPDATE farmdesk.sessions SET status='revoked',revoked_at=effective_time WHERE user_id=target AND status='active';
      audit_type:='account_disabled';
    ELSE
      IF account.status<>'disabled' THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
      UPDATE farmdesk.users SET status='active',updated_at=effective_time WHERE id=target;
      audit_type:='account_reactivated';
    END IF;
    INSERT INTO farmdesk.auth_events(event_type,actor_user_id,subject_user_id) VALUES(audit_type,actor,target);
    RETURN jsonb_build_object('id',target);
 WHEN 'revoke_invitation' THEN
    IF p_input->>'confirmed' IS DISTINCT FROM 'true' THEN RETURN jsonb_build_object('error','INVALID'); END IF;
    SELECT id,status,pending_organization_id,organization_id INTO invitation FROM farmdesk.invitations WHERE id=target;
    IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
    IF invitation.status<>'pending' THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
    UPDATE farmdesk.invitations SET status='revoked',revoked_at=effective_time WHERE id=target;
    INSERT INTO farmdesk.auth_events(event_type,actor_user_id,organization_id)
      VALUES('invitation_revoked',actor,coalesce(invitation.pending_organization_id,invitation.organization_id));
    RETURN jsonb_build_object('id',target);
 ELSE RETURN jsonb_build_object('error','INVALID');
 END CASE;
 RETURN coalesce(result,jsonb_build_object('error','NOT_FOUND'));
END;
$$;
REVOKE ALL ON FUNCTION farmdesk.platform_request(bytea,text,jsonb,bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmdesk.platform_request(bytea,text,jsonb,bytea) TO farmdesk_app;
ALTER FUNCTION farmdesk.platform_request(bytea,text,jsonb,bytea) OWNER TO farmdesk_platform_executor;
REVOKE CREATE ON SCHEMA farmdesk FROM farmdesk_platform_executor;

GRANT CREATE ON SCHEMA farmdesk TO farmdesk_auth_executor;
SET LOCAL ROLE farmdesk_auth_executor;

CREATE OR REPLACE FUNCTION farmdesk.auth_issue_invitation(p_session bytea, p_token bytea, p_kind text, p_org uuid, p_role uuid, p_mobile text, p_name text, p_type text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    actor uuid;
    recipient uuid;
    issued timestamptz;
BEGIN
    PERFORM pg_advisory_xact_lock(624293100251);
    IF p_kind = 'owner_onboarding' THEN RETURN false; END IF;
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
      AND farmdesk.auth_invitation_allowed(i.created_by_user_id, i.kind, i.organization_id, i.role_id);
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

CREATE OR REPLACE FUNCTION farmdesk.auth_recovery_allowed(p_actor uuid, p_user uuid) RETURNS boolean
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
    SELECT EXISTS (SELECT 1 FROM farmdesk.organizations WHERE owner_user_id = p_user AND status IN ('active','suspended')) INTO owner_account;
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

CREATE OR REPLACE FUNCTION farmdesk.auth_me(p_token bytea) RETURNS jsonb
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
        SELECT jsonb_build_object('id', u.id, 'mobileNumber', u.mobile_number, 'platformAccess', EXISTS (SELECT 1 FROM farmdesk.platform_admins a WHERE a.user_id=actor AND a.status='active'), 'organizations', coalesce((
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

RESET ROLE;
REVOKE CREATE ON SCHEMA farmdesk FROM farmdesk_auth_executor;
