import React, { useEffect, useRef, useState } from 'react';
import { organizationRequest } from './auth-api.js';
import { areaUnits, editableLandArea, formatLandArea, landAreaPatch } from './land-area.js';

const buttonLayout = 'min-h-11 rounded-xl border border-green-900 px-3 py-2 text-left font-semibold disabled:opacity-50';
const button = buttonLayout + ' text-green-950';
const primary = buttonLayout + ' bg-green-900 text-white';
const input = 'min-h-11 w-full rounded-xl border border-stone-400 bg-white px-3 py-2 text-stone-950';
const card = 'min-w-0 rounded-xl border border-stone-300 bg-white p-3';

function useResource(path, revision) {
  const [state, setState] = useState({});
  useEffect(() => {
    if (!path) return;
    let active = true;
    setState({path, revision});
    organizationRequest(path).then(
      (data) => active && setState({path, revision, data}),
      (error) => active && setState({path, revision, error}),
    );
    return () => { active = false; };
  }, [path, revision]);
  return state.path === path && state.revision === revision ? state : {};
}

function Message({error, children}) {
  return error ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-950">{error.message}</p>
    : <p role="status">{children}</p>;
}

function Load({state, children}) {
  if (state.error) return <Message error={state.error} />;
  return state.data === undefined ? <Message>Loading…</Message> : children(state.data);
}

function Field({label, name, ...props}) {
  return <label className="grid min-w-0 gap-1 font-medium">
    {label}<input className={input} name={name} {...props} />
  </label>;
}

function Confirmation({children = 'I confirm this change.'}) {
  return <label className="flex min-h-11 items-center gap-3">
    <input type="checkbox" name="confirmed" required className="size-5 accent-green-900" />{children}
  </label>;
}

function Mutation({children, submit, label, onDone}) {
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  async function save(event) {
    event.preventDefault();
    if (busy.current) return;
    const form = new FormData(event.currentTarget);
    busy.current = true;
    setPending(true);
    setError(null);
    try { onDone(await submit(form)); }
    catch (failure) { setError(failure); }
    finally { busy.current = false; setPending(false); }
  }
  return <form className="grid gap-3" onSubmit={save} aria-busy={pending}>
    {error && <Message error={error} />}
    <fieldset disabled={pending} className="grid min-w-0 gap-3">
      {children}
      <button className={primary}>{pending ? 'Saving…' : label}</button>
    </fieldset>
  </form>;
}

function Pages({path, revision, empty = 'No results.', children}) {
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const state = useResource(path + (path.includes('?') ? '&' : '?') + 'page=' + page, revision + ':' + retry);
  return <>
    {state.error && <button className={button} onClick={() => setRetry(retry + 1)}>Try again</button>}
    <Load state={state}>{(data) => <>
      {data.items.length ? <div className="grid gap-2">{data.items.map(children)}</div> : <p>{empty}</p>}
      {(page > 1 || data.hasMore) && <div className="flex flex-wrap gap-2">
        <button className={button} disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <button className={button} disabled={!data.hasMore} onClick={() => setPage(page + 1)}>Next</button>
      </div>}
    </>}</Load>
  </>;
}

export function OrganizationSelector({choose}) {
  return <Pages path="/" empty="No organizations are available.">{(org) =>
    <button className={button} key={org.id} onClick={() => choose(org)}>{org.name}</button>
  }</Pages>;
}

function ListSearch({label, onSearch}) {
  return <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
    event.preventDefault();
    onSearch(new FormData(event.currentTarget).get('search').trim());
  }}>
    <div className="min-w-0 flex-1"><Field name="search" label={label} maxLength={100} /></div>
    <button className={button}>Search</button>
  </form>;
}

function OrganizationHome({base, can, go, revision}) {
  const state = useResource(can('organization.profile.read') ? base + '/overview' : null, revision);
  return <>
    <h3 className="text-xl font-bold">Organization overview</h3>
    {can('organization.profile.read') && <Load state={state}>{(overview) => <div className={card}>
      <p>{overview.activeFarms} active {overview.activeFarms === 1 ? 'farm' : 'farms'} in your workspace</p>
      {overview.knownAreaM2 !== null && <p>{formatLandArea(overview.knownAreaM2, 'm2')} known declared area</p>}
      {overview.unknownAreas > 0 && <p>{overview.unknownAreas} {overview.unknownAreas === 1 ? 'farm has' : 'farms have'} no declared area.</p>}
      {overview.activeFarms === 0 && can('organization.farms.create') && <p>Add a farm to start organizing the land you manage.</p>}
    </div>}</Load>}
    {can('organization.farms.create') && <button className={primary} onClick={() => go('new-farm')}>Add a farm</button>}
    {can('farm.profile.read') && <button className={button} onClick={() => go('farms')}>Choose a farm</button>}
  </>;
}

function FarmList({base, archived, can, go, revision}) {
  const [search, setSearch] = useState('');
  const path = base + '/farms?status=' + (archived ? 'archived' : 'active') + (search ? '&search=' + encodeURIComponent(search) : '');
  return <>
    <h3 className="text-xl font-bold">{archived ? 'Archived farms' : 'Choose a farm'}</h3>
    <ListSearch label="Farm name" onSearch={setSearch} />
    {can('organization.farms.create') && !archived && <button className={primary} onClick={() => go('new-farm')}>Add farm</button>}
    <button className={button} onClick={() => go(archived ? 'farms' : 'archived')}>
      {archived ? 'Active farms' : 'Choose an archived farm'}
    </button>
    <Pages key={path} path={path} revision={revision} empty={archived ? 'No archived farms are available.' : 'No active farms match your search.'}>
      {(farm) => <button className={button + ' break-words'} key={farm.id} onClick={() => go('farm/' + farm.id)}>
        {farm.name}{farm.locality && <span className="block text-sm font-normal">{farm.locality}</span>}
        <span className="block text-sm font-normal">Declared area {formatLandArea(farm.areaM2, farm.areaUnit)}</span>
      </button>}
    </Pages>
  </>;
}

function FarmForm({farm, base, go, done, canRead}) {
  const requestId = useRef(null);
  const preferredUnit = farm?.area_display_unit ?? 'acre';
  const originalArea = editableLandArea(farm?.areaM2, preferredUnit);
  const submit = (form) => {
    const area = form.get('area').trim();
    const areaUnit = form.get('areaUnit');
    const data = {
      name: form.get('name'), areaUnit, locality: form.get('locality').trim() || null,
      district: form.get('district').trim() || null, region: form.get('region').trim() || null,
      latitude: form.get('latitude').trim() || null, longitude: form.get('longitude').trim() || null,
    };
    Object.assign(data, landAreaPatch(area, farm ? originalArea : undefined));
    for (const field of ['country','timezone']) if (form.get(field).trim()) data[field] = form.get(field).trim();
    if (!farm) {
      // getRandomValues also works on explicitly trusted LAN HTTP origins.
      if (!requestId.current) {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 15) | 64;
        bytes[8] = (bytes[8] & 63) | 128;
        const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
        requestId.current = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
      }
      data.requestId = requestId.current;
    }
    return organizationRequest(base + '/farms' + (farm ? '/' + farm.id : ''), farm ? 'PATCH' : 'POST', data);
  };
  return <>
    <h3 className="text-xl font-bold">{farm ? 'Edit farm' : 'Add farm'}</h3>
    <Mutation label={farm ? 'Save farm' : 'Create farm'} submit={submit} onDone={(result) => {
      go(canRead ? 'farm/' + result.id : 'home');
      done(farm ? 'Farm updated.' : 'Farm created.');
    }}>
      <Field name="name" label="Farm name" required maxLength={160} defaultValue={farm?.name} />
      <Field name="area" label="Declared total area" inputMode="decimal" maxLength={25} defaultValue={originalArea} />
      <label className="grid gap-1 font-medium">Area unit
        <select name="areaUnit" className={input} defaultValue={preferredUnit}>
          {areaUnits.map(([key,label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <p className="text-sm">Leave area blank if unknown. Changing only the unit keeps the stored area.</p>
      <Field name="locality" label="Village or locality" maxLength={120} defaultValue={farm?.locality || ''} />
      <Field name="district" label="District" maxLength={120} defaultValue={farm?.district || ''} />
      <Field name="region" label="State or region" maxLength={120} defaultValue={farm?.region || ''} />
      <Field name="country" label="Country code" maxLength={2} defaultValue={farm?.country_code} placeholder="Organization default" />
      <Field name="timezone" label="Timezone" maxLength={100} defaultValue={farm?.timezone} placeholder="Asia/Kolkata" />
      <Field name="latitude" label="Latitude" inputMode="decimal" maxLength={12} defaultValue={farm?.latitude ?? ''} />
      <Field name="longitude" label="Longitude" inputMode="decimal" maxLength={12} defaultValue={farm?.longitude ?? ''} />
    </Mutation>
  </>;
}

function FarmDetail({base, id, can, go, revision, done, edit}) {
  const state = useResource(base + '/farms/' + id, revision);
  return <Load state={state}>{(farm) => {
    const archived = farm.status === 'archived';
    const operation = archived ? 'restore' : 'archive';
    if (edit && !archived && can('farm.profile.update'))
      return <FarmForm key={farm.id} farm={farm} base={base} go={go} done={done} canRead />;
    return <>
      <h3 className="break-words text-xl font-bold">{farm.name}</h3>
      {archived && <p role="status" className="rounded-xl bg-amber-100 p-3">Archived farm · Read-only</p>}
      <dl className={card + ' grid gap-2'}>
        <div><dt className="font-semibold">Declared area</dt><dd>{formatLandArea(farm.areaM2, farm.area_display_unit)}</dd></div>
        <div><dt className="font-semibold">Location</dt><dd>{[farm.locality,farm.district,farm.region,farm.country_code].filter(Boolean).join(', ')}</dd></div>
        <div><dt className="font-semibold">Timezone</dt><dd className="break-words">{farm.timezone}</dd></div>
        {farm.latitude !== null && <div><dt className="font-semibold">Coordinates</dt><dd>{farm.latitude}, {farm.longitude}</dd></div>}
      </dl>
      <p>Farm operations will appear here when available.</p>
      {!archived && can('farm.profile.update') && <button className={button} onClick={() => go('edit-farm/' + farm.id)}>Edit farm</button>}
      <button className={button} onClick={() => go(archived ? 'archived' : 'farms')}>Back to farm selection</button>
      {can('farm.lifecycle.manage') && <Mutation key={operation}
        label={archived ? 'Restore farm' : 'Archive farm'}
        submit={() => organizationRequest(base + '/farms/' + farm.id + '/' + operation, 'POST', {confirmed:true})}
        onDone={() => done(archived ? 'Farm restored.' : 'Farm archived.')}>
        <Confirmation>{archived ? 'Restore this farm to active use.' : 'Archive this farm and make it read-only.'}</Confirmation>
      </Mutation>}
    </>;
  }}</Load>;
}

function Team({base, go, revision}) {
  const [search, setSearch] = useState('');
  const path = base + '/members' + (search ? '?search=' + encodeURIComponent(search) : '');
  return <>
    <h3 className="text-xl font-bold">Team</h3>
    <ListSearch label="Mobile number" onSearch={setSearch} />
    <Pages key={path} path={path} revision={revision} empty="No matching team members.">
      {(member) => <button className={button} key={member.id} onClick={() => go('member/' + member.id)}>
        <span>{member.mobile}</span>
        <span className="block break-words text-sm font-normal">{member.isOwner ? 'Owner' : member.role} · {member.status}</span>
      </button>}
    </Pages>
  </>;
}

function AssignmentFields({base, revision, roleId, farmIds, preserveArchived}) {
  const [role, setRole] = useState(roleId || '');
  const [farms, setFarms] = useState(() => new Set(farmIds));
  const [archived, setArchived] = useState(false);
  return <>
    <input type="hidden" name="roleId" value={role} />
    {Array.from(farms, (id) => <input key={id} type="hidden" name="farmId" value={id} />)}
    <fieldset className="grid min-w-0 gap-2">
      <legend className="font-semibold">Organization role</legend>
      <Pages path={base + '/assignable-roles'} revision={revision} empty="No roles are available for you to assign.">
        {(item) => <label key={item.id} className="flex min-h-11 items-center gap-3">
          <input className="size-5 shrink-0 accent-green-900" type="radio" name="visible-role" checked={role === item.id}
            onChange={() => setRole(item.id)} />
          <span className="min-w-0 break-words">{item.name}</span>
        </label>}
      </Pages>
    </fieldset>
    <fieldset className="grid min-w-0 gap-2">
      <legend className="font-semibold">Farm assignments</legend>
      <p>{farms.size} selected. The organization role must grant farm permissions for these assignments to provide access.</p>
      {preserveArchived && <button className={button} type="button" onClick={() => setArchived(!archived)}>
        {archived ? 'Show active farms' : 'Review archived assignments'}
      </button>}
      <Pages key={String(archived)} path={base + '/assignment-farms?status=' + (archived ? 'archived' : 'active')}
        revision={revision} empty="No farms are available to select.">
        {(farm) => <label key={farm.id} className="flex min-h-11 items-center gap-3">
          <input className="size-5 shrink-0 accent-green-900" type="checkbox" checked={farms.has(farm.id)}
            disabled={archived && !farmIds.includes(farm.id)}
            onChange={() => setFarms((selected) => {
              const next = new Set(selected);
              if (next.has(farm.id)) next.delete(farm.id);
              else next.add(farm.id);
              return next;
            })} />
          <span className="min-w-0 break-words">{farm.name}</span>
        </label>}
      </Pages>
    </fieldset>
  </>;
}

function Member({base, id, go, revision, done}) {
  const state = useResource(base + '/members/' + id, revision);
  return <Load state={state}>{(member) => {
    const active = member.status === 'active';
    return <>
      <h3 className="text-xl font-bold">{member.mobile}</h3>
      <p>Membership {member.status}{member.isOwner && ' · Organization owner'}</p>
      <p>Account {member.userStatus}</p>
      {member.manageable && member.userStatus === 'active' && <Mutation key={revision + ':' + member.status}
        label={active ? 'Save role and farm assignments' : 'Reactivate membership'}
        submit={(form) => {
          if (!form.get('roleId')) throw new Error('Choose an organization role.');
          return organizationRequest(base + '/members/' + id + (active ? '' : '/reactivate'), active ? 'PATCH' : 'POST',
            {roleId:form.get('roleId'),farmIds:form.getAll('farmId'),confirmed:true});
        }}
        onDone={() => done(active ? 'Membership updated.' : 'Membership reactivated.')}>
        <AssignmentFields base={base} revision={revision} roleId={active ? member.roleId : ''}
          farmIds={active ? member.farmIds : []} preserveArchived={active} />
        <Confirmation>{active ? 'Apply these access changes.' : 'Reactivate with the selected role and farms.'}</Confirmation>
      </Mutation>}
      {member.manageable && active && <Mutation label="Deactivate membership"
        submit={() => organizationRequest(base + '/members/' + id + '/deactivate','POST',{confirmed:true})}
        onDone={() => done('Membership deactivated.')}>
        <Confirmation>Revoke access to this organization and its farms.</Confirmation>
      </Mutation>}
      {member.manageable && member.recoveryEligible &&
        <button className={button} onClick={() => go('recover-member/' + id)}>Set up password recovery</button>}
      <button className={button} onClick={() => go('team')}>Back to team</button>
    </>;
  }}</Load>;
}

function Roles({base, go, revision}) {
  return <>
    <h3 className="text-xl font-bold">Roles</h3>
    <button className={primary} onClick={() => go('new-role')}>Create a custom role</button>
    <Pages path={base + '/roles'} revision={revision} empty="No organization roles are available.">
      {(role) => <button className={button + ' break-words'} key={role.id} onClick={() => go('role/' + role.id)}>{role.name}</button>}
    </Pages>
  </>;
}

function RoleEditor({role, base, templateId, revision, done, go}) {
  const catalogue = useResource(base + '/permissions', revision);
  return <Load state={catalogue}>{(permissions) => <Mutation
    label={templateId ? 'Create role' : 'Save role'}
    submit={(form) => organizationRequest(base + '/roles' + (templateId ? '' : '/' + role.id),templateId ? 'POST' : 'PATCH',{
      ...(templateId && {templateId}),name:form.get('name'),permissions:form.getAll('permission'),
    })}
    onDone={(result) => { go('role/' + result.id); done(templateId ? 'Role created.' : 'Role updated.'); }}>
    <Field name="name" label="Role name" required maxLength={100} defaultValue={templateId ? '' : role.name} />
    {['organization','farm'].map((scope) => <fieldset key={scope} className="grid gap-1">
      <legend className="font-semibold">{scope === 'farm' ? 'Assigned farm permissions' : 'Organization permissions'}</legend>
      {permissions.filter((permission) => permission.scope === scope).map((permission) =>
        <label className="flex min-h-11 items-center gap-3" key={permission.code}>
          <input name="permission" value={permission.code} type="checkbox" defaultChecked={role.permissions.includes(permission.code)}
            className="size-5 shrink-0 accent-green-900" />{permission.description}
        </label>)}
    </fieldset>)}
  </Mutation>}</Load>;
}

function Role({base, id, go, done, revision}) {
  const state = useResource(id ? base + '/roles/' + id : null,revision);
  if (!id) return <>
    <h3 className="text-xl font-bold">Create role from a template</h3>
    <Pages path={base + '/roles?templates=true'} revision={revision}>
      {(template) => <button className={button} key={template.id} onClick={() => go('new-role/' + template.id)}>{template.name}</button>}
    </Pages>
  </>;
  return <Load state={state}>{(role) => <>
    <h3 className="break-words text-xl font-bold">{role.template ? 'New role from ' + role.name : role.name}</h3>
    {role.template || role.editable ? <RoleEditor key={role.id + ':' + revision} role={role} base={base}
      templateId={role.template ? role.id : null} revision={revision} done={done} go={go} /> :
      <ul className={card + ' list-inside list-disc break-all text-sm'}>
        {role.permissions.map((permission) => <li key={permission}>{permission}</li>)}
      </ul>}
    <button className={button} onClick={() => go('roles')}>Back to roles</button>
  </>}</Load>;
}

function OrganizationSettings({profile, base, can, done}) {
  return <>
    <h3 className="text-xl font-bold">Organization settings</h3>
    <div className={card}><p>Country {profile.country}</p><p>Currency {profile.currency}</p></div>
    {can('organization.profile.update') ? <Mutation label="Save organization details" onDone={() => done('Organization updated.')}
      submit={(form) => organizationRequest(base,'PATCH',{name:form.get('name'),email:form.get('email').trim() || null})}>
      <Field label="Organization name" name="name" required maxLength={160} defaultValue={profile.name} />
      <Field label="Contact email" name="email" type="email" maxLength={254} defaultValue={profile.email ?? ''} />
    </Mutation> : <p className="break-words">Contact email {profile.email || 'Not provided'}</p>}
  </>;
}

function IssuedLink({issued, recovery, dismiss}) {
  const field = useRef(null);
  const [feedback, setFeedback] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(issued.link);
      setFeedback('Link copied.');
    } catch {
      field.current?.focus();
      field.current?.select();
      setFeedback('Copy the selected link manually.');
    }
  }
  async function share() {
    try {
      await navigator.share({url: issued.link});
    } catch (failure) {
      if (failure.name !== 'AbortError') setFeedback('Sharing is unavailable. Use Copy link or copy the link manually.');
    }
  }
  const expiry = new Date(issued.expiresAt);
  return <section className={card + ' grid gap-3'} aria-label="Newly issued link">
    <h3 className="text-xl font-bold">{recovery ? 'Password recovery link issued' : 'Invitation link issued'}</h3>
    <p>Intended recipient <strong>{issued.mobile}</strong></p>
    <p>Expires <time dateTime={issued.expiresAt}>{expiry.toLocaleString()}</time></p>
    <p className="rounded-xl bg-amber-100 p-3">
      Share this link only with the intended recipient. It cannot be retrieved again.
      {recovery && ' Anyone with this valid link may be able to reset the recipient’s password.'}
    </p>
    <label className="grid gap-1 font-medium">One-time link
      <input ref={field} value={issued.link} readOnly className={input} autoComplete="off" spellCheck={false} />
    </label>
    <div className="flex flex-wrap gap-2">
      <button className={button} onClick={copy}>Copy link</button>
      {typeof navigator.share === 'function' && <button className={button} onClick={share}>Share link</button>}
      <button className={button} onClick={dismiss}>Dismiss link</button>
    </div>
    {feedback && <p role="status">{feedback}</p>}
  </section>;
}

function InviteEmployee({base, revision, go}) {
  const [issued, setIssued] = useState(null);
  if (issued) return <IssuedLink issued={issued} dismiss={() => go('invitations')} />;
  return <>
    <h3 className="text-xl font-bold">Invite an employee</h3>
    <p>The invitation expires in seven days.</p>
    <Mutation label="Issue invitation" onDone={setIssued} submit={async (form) => {
      const mobile = form.get('mobile').trim();
      const roleId = form.get('roleId');
      if (!roleId) throw new Error('Choose an organization role.');
      const data = await organizationRequest(base + '/invitations','POST',{
        mobile, roleId, farmIds: form.getAll('farmId'),
        ...(form.has('confirmed') && {confirmed:true}),
      });
      return {...data,mobile};
    }}>
      <Field label="Employee mobile number" name="mobile" type="tel" required maxLength={40} autoComplete="off" />
      <AssignmentFields base={base} revision={revision} farmIds={[]} />
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" name="confirmed" className="size-5 accent-green-900" />
        Replace any pending invitation for this recipient.
      </label>
    </Mutation>
    <button className={button} onClick={() => go('invitations')}>Back to invitations</button>
  </>;
}

function RecoverMember({base, id, revision, go}) {
  const state = useResource(base + '/members/' + id, revision);
  const [issued, setIssued] = useState(null);
  const back = () => go('member/' + id);
  if (issued) return <IssuedLink issued={issued} recovery dismiss={back} />;
  return <Load state={state}>{(member) => <>
    <h3 className="text-xl font-bold">Password recovery</h3>
    <p>Intended recipient <strong>{member.mobile}</strong></p>
    {member.manageable && member.recoveryEligible ? <>
      <p>Verify the recipient’s identity through your approved process. The recovery link expires in 30 minutes and replaces any outstanding link.</p>
      <Mutation label="Issue recovery link" onDone={setIssued} submit={async (form) => {
        const data = await organizationRequest(base + '/members/' + id + '/password-recovery','POST',{
          reference: form.get('reference').trim(), verified: true, confirmed: true,
        });
        return {...data,mobile:member.mobile};
      }}>
        <Field label="Identity verification reference" name="reference" required minLength={6} maxLength={80}
          pattern={'[A-Za-z0-9_\\-]{6,80}'} autoComplete="off" />
        <Confirmation>I verified the recipient’s identity and confirm issuance.</Confirmation>
      </Mutation>
    </> : <p>This account is ineligible for tenant recovery.</p>}
    <button className={button} onClick={back}>Back to member</button>
  </>}</Load>;
}

function Invitations({base, revision, done, go}) {
  return <>
    <h3 className="text-xl font-bold">Employee invitations</h3>
    <button className={primary} onClick={() => go('invite-employee')}>Invite employee</button>
    <Pages path={base + '/invitations'} revision={revision} empty="No employee invitations.">
      {(item) => <article className={card + ' grid gap-2'} key={item.id}>
        <h4 className="font-semibold">{item.mobile}</h4>
        <p className="break-words">{item.role} · {item.status}</p>
        <p className="text-sm">Expires {new Date(item.expiresAt).toLocaleDateString()}</p>
        {item.status === 'pending' && <Mutation label="Revoke invitation"
          submit={() => organizationRequest(base + '/invitations/' + item.id + '/revoke','POST',{confirmed:true})}
          onDone={() => done('Invitation revoked.')}>
          <Confirmation>Revoke this invitation.</Confirmation>
        </Mutation>}
      </article>}
    </Pages>
  </>;
}

export default function OrganizationWorkspace({organizationId, route, go, switchWorkspace, onAccount, onSignOut, onSignedOut, mobile}) {
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState('');
  const base = '/' + organizationId;
  const [section = 'home', id] = route;
  const routeKey = route.join('/');
  const profileState = useResource(base, routeKey + ':' + revision);

  useEffect(() => {
    if (profileState.error?.code === 'SIGN_IN_REQUIRED') onSignedOut();
  }, [profileState.error]);

  useEffect(() => {
    function revalidate() {
      if (document.visibilityState === 'visible') setRevision((version) => version + 1);
    }
    document.addEventListener('visibilitychange', revalidate);
    return () => document.removeEventListener('visibilitychange', revalidate);
  }, []);

  function done(message) {
    setNotice(message);
    setRevision((version) => version + 1);
  }
  function navigate(path) {
    setNotice('');
    go(path);
  }

  if (profileState.error) return <div className="grid gap-3">
    <Message error={profileState.error} />
    <button className={button} onClick={() => setRevision(revision + 1)}>Try again</button>
    <button className={button} onClick={() => switchWorkspace()}>Switch workspace</button>
    <button className={button} onClick={() => onSignOut()}>Sign out</button>
  </div>;

  const profile = profileState.data;
  if (!profile) return <Message>Checking organization access…</Message>;
  const can = (permission) => profile.isOwner || profile.permissions.includes(permission);
  const farms = can('farm.profile.read');
  const manage = can('organization.members.manage');
  const roles = can('organization.roles.manage');
  const settings = can('organization.profile.read') || can('organization.profile.update');
  const audit = can('organization.audit.read');
  const createFarm = can('organization.farms.create');
  let body;
  if (section === 'home') {
    body = (settings || createFarm || farms || manage || roles || audit)
      ? <OrganizationHome {...{base,can,go:navigate,revision}} />
      : <><h3 className="text-xl font-bold">Access pending</h3><p>Ask your organization administrator for workspace access.</p></>;
  } else if (['farms','archived'].includes(section) && farms) {
    body = <FarmList key={section} archived={section === 'archived'} {...{base,can,go:navigate,revision}} />;
  } else if (['farm','edit-farm'].includes(section) && farms && id) {
    body = <FarmDetail key={routeKey} edit={section === 'edit-farm'} {...{base,id,can,go:navigate,revision,done}} />;
  } else if (section === 'new-farm' && createFarm) {
    body = <FarmForm {...{base,go:navigate,done}} canRead={profile.isOwner} />;
  } else if (section === 'team' && manage) {
    body = <Team {...{base,go:navigate,revision}} />;
  } else if (section === 'member' && id && manage) {
    body = <Member {...{base,id,go:navigate,revision,done}} />;
  } else if (section === 'roles' && roles) {
    body = <Roles {...{base,go:navigate,revision}} />;
  } else if (['role','new-role'].includes(section) && roles) {
    body = <Role key={routeKey} {...{base,id,go:navigate,done,revision}} />;
  } else if (section === 'invitations' && manage) {
    body = <Invitations {...{base,revision,done,go:navigate}} />;
  } else if (section === 'invite-employee' && manage) {
    body = <InviteEmployee {...{base,revision,go:navigate}} />;
  } else if (section === 'recover-member' && id && manage) {
    body = <RecoverMember key={id} {...{base,id,revision,go:navigate}} />;
  } else if (section === 'settings' && settings) {
    body = <OrganizationSettings {...{profile,base,can,done}} />;
  } else if (section === 'audit' && audit) {
    body = <>
      <h3 className="text-xl font-bold">Organization audit</h3>
      <Pages path={base + '/audit-events'} revision={revision} empty="No tenant audit events.">
        {(event) => <article key={event.id} className={card}>
          <h4 className="break-words font-semibold capitalize">{event.event.replaceAll('_',' ')}</h4>
          <time dateTime={event.occurredAt}>{new Date(event.occurredAt).toLocaleString()}</time>
          {event.farmId && <p className="break-all text-sm">Farm {event.farmId}</p>}
          {event.subjectId && <p className="break-all text-sm">Member {event.subjectId}</p>}
          {event.roleId && <p className="break-all text-sm">Role {event.roleId}</p>}
        </article>}
      </Pages>
    </>;
  } else if (section === 'account') {
    body = <>
      <h3 className="text-xl font-bold">My account</h3>
      <p>{mobile}</p>
      <button className={button} onClick={onAccount}>Change password</button>
      <button className={button} onClick={() => onSignOut()}>Sign out</button>
      <button className={button} onClick={() => onSignOut(true)}>Sign out all devices</button>
    </>;
  } else if (section === 'more') {
    body = <>
      <h3 className="text-xl font-bold">Organization administration</h3>
      {settings && <button className={button} onClick={() => navigate('settings')}>Organization settings</button>}
      {roles && <button className={button} onClick={() => navigate('roles')}>Roles</button>}
      {manage && <button className={button} onClick={() => navigate('invitations')}>Invitations</button>}
      {audit && <button className={button} onClick={() => navigate('audit')}>Security audit</button>}
      <button className={button} onClick={() => navigate('account')}>Account settings</button>
      <button className={button} onClick={() => switchWorkspace()}>Switch workspace</button>
      <button className={button} onClick={() => onSignOut()}>Sign out</button>
    </>;
  } else {
    body = <p role="alert">This workspace or action is unavailable to your account.</p>;
  }

  return <section className="grid min-w-0 gap-4">
    <h2 className="break-words text-2xl font-bold">{profile.name}</h2>
    <nav className="flex flex-wrap gap-2" aria-label="Organization navigation">
      {[['home','Home',true],['farms','Farms',farms],['team','Team',manage],['more','More',true]].filter((entry) => entry[2])
        .map(([path,label]) => <button key={path} className={button} aria-current={section === path ? 'page' : undefined}
          onClick={() => navigate(path)}>{label}</button>)}
    </nav>
    {notice && <p role="status" className="rounded-xl bg-green-100 p-3">{notice}</p>}
    {body}
  </section>;
}
