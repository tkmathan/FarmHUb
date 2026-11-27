import React, { useRef, useState } from 'react';
import { organizationRequest } from './auth-api.js';
import { useRetryableFarmResource } from './farm-context.js';
import { newRequestId } from './form-submission.js';
import FormPage from './form-page.jsx';
import { areaUnits, editableLandArea, formatLandArea, landAreaPatch } from './land-area.js';
import { Button, Card, ChoiceButtons, Field, WorkspaceState } from './workspace-ui.jsx';

const route = 'masters/fields';
const tenures = {owned: 'Owned', leased: 'Leased', managed: 'Managed'};
const statuses = [{value: 'active', label: 'Active'}, {value: 'archived', label: 'Archived'}];
const basePath = ({organizationId, farm}) => '/' + organizationId + '/farms/' + farm.id + '/fields';

function ResourceState({resource, message}) {
  return <WorkspaceState message={resource.error?.message || message} loading={!resource.error}
    error={Boolean(resource.error)} retry={resource.error && resource.retry} />;
}

function FieldList({subpage, go, onSignedOut, capabilities, ...context}) {
  const status = subpage === 'archived' ? 'archived' : 'active';
  const [page, setPage] = useState(1);
  const readable = capabilities.can('field.read');
  const canAdd = context.farm.status === 'active' && capabilities.can('field.create');
  const result = useRetryableFarmResource(
    readable ? basePath(context) + '?status=' + status + '&page=' + page : null, onSignedOut);
  return <>
    <div className="fh-actions">
      <Button onClick={() => go('masters')}>Back to Masters</Button>
      {canAdd && <Button variant="primary" onClick={() => go(route + '/add')}>Add field</Button>}
    </div>
    {readable && <><ChoiceButtons label="Field status" options={statuses} value={status}
      onChange={(value) => go(value === 'archived' ? route + '/archived' : route)} />
    {!result.data ? <ResourceState resource={result} message="Loading fields…" />
      : result.data.items.length ? <ul className="fh-menu">
        {result.data.items.map((field) => <li key={field.id}><Card>
          <h2 className="break-words">{field.name}</h2>
          <p>{formatLandArea(field.areaM2, field.areaUnit)} · {tenures[field.tenure]}</p>
          <Button onClick={() => go(route + '/detail/' + field.id)} aria-label={'View ' + field.name}>View field</Button>
        </Card></li>)}
      </ul> : <WorkspaceState message={status === 'archived' ? 'No archived fields.' : 'No active fields.'} />}
    {(page > 1 || result.data?.hasMore) && <div className="fh-actions">
      <Button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous page</Button>
      <Button disabled={!result.data?.hasMore} onClick={() => setPage(page + 1)}>Next page</Button>
    </div>}</>}
  </>;
}

function FieldForm({field, farm, base, go, registerGuard, onSignedOut}) {
  const requestId = useRef(null);
  const preferredUnit = field?.areaUnit ?? farm.area_display_unit;
  const originalArea = editableLandArea(field?.areaM2, preferredUnit);
  const detail = field && route + '/detail/' + field.id;
  const destination = detail || route;
  async function submit(form) {
    const value = form.get('area').trim();
    const input = {name: form.get('name'), areaUnit: form.get('areaUnit'),
      tenure: form.get('tenure'), notes: form.get('notes')};
    if (field) {
      Object.assign(input, landAreaPatch(value, originalArea), {revision: field.revision});
    } else {
      requestId.current ??= newRequestId();
      Object.assign(input, {area: value, requestId: requestId.current});
    }
    try {
      return await organizationRequest(base + (field ? '/' + field.id : ''), field ? 'PATCH' : 'POST', input);
    } catch (error) {
      if (error.code === 'SIGN_IN_REQUIRED') onSignedOut();
      throw error;
    }
  }
  return <FormPage title={field ? 'Edit field' : 'Add field'} label="Save field" submit={submit}
    registerGuard={registerGuard} onCancel={() => go(destination)} onSaved={() => go(destination)}
    onAnother={field ? undefined : () => { requestId.current = null; }}>
    <Field name="name" label="Field name" required maxLength={160} defaultValue={field?.name} />
    <Field name="area" label="Area" inputMode="decimal" required maxLength={25} defaultValue={originalArea} />
    <Field name="areaUnit" label="Area unit" required defaultValue={preferredUnit}>
      <select>{areaUnits.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
    </Field>
    <Field name="tenure" label="Land tenure" required defaultValue={field?.tenure || ''}>
      <select>
        <option value="" disabled>Select tenure</option>
        {Object.entries(tenures).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </Field>
    <Field name="notes" label="Notes (optional)" maxLength={2000} defaultValue={field?.notes || ''}>
      <textarea rows={4} />
    </Field>
  </FormPage>;
}

const confirmations = {
  archive: 'Archive this field? It will be read-only and excluded from registered field area.',
  restore: 'Restore this field to the active list?',
  delete: 'Permanently delete this archived field? This cannot be undone.',
};

function FieldRecord({subpage, fieldId, go, farm, capabilities, onSignedOut, organizationId, registerGuard}) {
  const base = basePath({farm, organizationId});
  const resource = useRetryableFarmResource(base + '/' + fieldId, onSignedOut);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const locked = useRef(false);
  const field = resource.data;
  const editable = farm.status === 'active';
  const archived = field?.status === 'archived';
  const returnToList = () => go(archived ? route + '/archived' : route);

  async function change(action) {
    if (locked.current || !window.confirm(confirmations[action])) return;
    locked.current = true;
    setPending(true);
    setError(null);
    try {
      await organizationRequest(base + '/' + field.id + '/' + action, 'POST', {confirmed: true, revision: field.revision});
      if (action === 'delete') returnToList();
      else resource.retry();
    } catch (failure) {
      if (failure.code === 'SIGN_IN_REQUIRED') onSignedOut();
      setError(failure);
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  if (!field) return <><Button onClick={returnToList}>Back to fields</Button>
    <ResourceState resource={resource} message="Loading field…" /></>;
  if (subpage === 'edit' && editable && !archived && capabilities.can('field.update')) {
    return <FieldForm {...{field, farm, base, go, registerGuard, onSignedOut}} />;
  }
  return <>
    <Button onClick={returnToList}>Back to fields</Button>
    <Card>
      <h2 className="break-words">{field.name}</h2>
      <dl className="fh-facts">
        <div><dt>Area</dt><dd className="fh-number">{formatLandArea(field.areaM2, field.areaUnit)}</dd></div>
        <div><dt>Land tenure</dt><dd>{tenures[field.tenure]}</dd></div>
        <div><dt>Status</dt><dd>{archived ? 'Archived · Read-only' : 'Active'}</dd></div>
      </dl>
      {field.notes && <><h3>Notes</h3><p className="whitespace-pre-wrap break-words">{field.notes}</p></>}
    </Card>
    {error && <WorkspaceState message={error.message} error retry={error.code === 'CONFLICT' ? () => {
      setError(null);
      resource.retry();
    } : undefined} />}
    {editable && <div className="fh-actions">
      {!archived && capabilities.can('field.update') &&
        <Button disabled={pending} onClick={() => go(route + '/edit/' + field.id)}>Edit field</Button>}
      {capabilities.can('field.archive') &&
        <Button disabled={pending} onClick={() => change(archived ? 'restore' : 'archive')}>
          {archived ? 'Restore field' : 'Archive field'}
        </Button>}
      {archived && capabilities.can('field.delete') &&
        <Button variant="danger" disabled={pending} onClick={() => change('delete')}>Permanently delete</Button>}
    </div>}
    {pending && <p role="status">Saving changes…</p>}
  </>;
}

export default function FieldWorkspace(context) {
  if (context.subpage === 'add') return <FieldForm {...context} base={basePath(context)} />;
  if (context.fieldId) return context.capabilities.can('field.read') ? <FieldRecord {...context} />
    : <WorkspaceState message="This action is unavailable to your account." error />;
  return <FieldList {...context} />;
}
