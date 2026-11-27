import React, { useState } from 'react';
import { organizationRequest } from './auth-api.js';
import { useConfirmedFarmAction, useRetryableFarmResource } from './farm-context.js';
import CropForm from './crop-form.jsx';
import FormPage from './form-page.jsx';
import { areaInSquareMetreThousandths, formatLandArea } from './land-area.js';
import { Button, Card, ChoiceButtons, Field, Pagination, ResourceState, WorkspaceState } from './workspace-ui.jsx';

const route = 'operation/cultivation';
const historyRoute = 'records/cultivation';
const statuses = {active:'Active',completed:'Completed',discontinued:'Discontinued'};

function CultivationList({base,historyView,go,onSignedOut}) {
  const [page,setPage] = useState(1);
  const result = useRetryableFarmResource(base + '?status=' + (historyView ? 'history' : 'active') + '&page=' + page,onSignedOut);
  if (!result.data) return <ResourceState resource={result} message="Loading crops…" />;
  return <>
    {historyView && <h2>Previous crops</h2>}
    {result.data.items.length ? <ul className="fh-menu">{result.data.items.map((item) => <li key={item.id}>
      <Card>
        <h2 className="break-words">{item.cropName}</h2>
        <p className="break-words">{item.fieldName} · {formatLandArea(item.areaM2,item.areaUnit)}</p>
        {item.closedOn && <p>{statuses[item.status]} · {item.closedOn}</p>}
        <Button onClick={() => go((historyView ? historyRoute : route) + '/detail/' + item.id)}>View crop</Button>
      </Card>
    </li>)}</ul> : <WorkspaceState message={historyView ? 'No previous crops.' : 'No active crops.'} />}
    <Pagination {...{page,setPage}} hasMore={result.data.hasMore} />
  </>;
}

const actions = [
  ['complete','Complete','Complete this crop?', 'cultivation.close'],
  ['discontinue','Discontinue','Discontinue this crop?', 'cultivation.close'],
  ['delete','Permanently delete','Permanently delete this crop? This cannot be undone.', 'cultivation.delete'],
];

function CultivationRecord({base,fieldId,subpage,historyView,farm,go,capabilities,onSignedOut,registerGuard}) {
  const path = base + '/' + fieldId;
  const result = useRetryableFarmResource(path,onSignedOut);
  const change = useConfirmedFarmAction(onSignedOut);
  const record = result.data;
  const writable = farm.status === 'active';
  const active = record?.status === 'active';
  const list = historyView ? 'records' : route;
  if (!record) return <><Button onClick={() => go(list)}>Back to list</Button>
    {result.error?.code === 'NOT_FOUND'
      ? <WorkspaceState message="This crop is unavailable in the selected farm." error />
      : <ResourceState resource={result} message="Loading crop…" />}</>;
  if (subpage === 'edit') return <CropForm {...{base,record,farm,go,capabilities,onSignedOut,registerGuard}} />;
  const fieldArea = areaInSquareMetreThousandths(record.fieldAreaM2);
  const overage = active && (areaInSquareMetreThousandths(record.areaM2) > fieldArea ||
    areaInSquareMetreThousandths(record.activeMainAreaM2) > fieldArea);
  return <>
    <Button onClick={() => go(list)}>Back to list</Button>
    <Card>
      <h2 className="break-words">{record.cropName}</h2>
      <dl className="fh-facts">
        <div><dt>Field</dt><dd className="break-words">{record.fieldName}</dd></div>
        <div><dt>Cultivated area</dt><dd>{formatLandArea(record.areaM2,record.areaUnit)}</dd></div>
        <div><dt>Crop role</dt><dd>{record.isIntercrop ? 'Intercrop' : 'Main crop'}</dd></div>
        <div><dt>Status</dt><dd>{statuses[record.status]}</dd></div>
        {record.variety && <div><dt>Variety</dt><dd className="break-words">{record.variety}</dd></div>}
        {record.plantedOn && <div><dt>Planting or sowing date</dt><dd>{record.plantedOn}</dd></div>}
        {record.expectedHarvestOn && <div><dt>Expected harvest date</dt><dd>{record.expectedHarvestOn}</dd></div>}
        {record.recurringHarvest && <div><dt>Harvest</dt><dd>Perennial or recurring</dd></div>}
        {record.closedOn && <div><dt>Closing date</dt><dd>{record.closedOn}</dd></div>}
      </dl>
      {record.notes && <p className="whitespace-pre-wrap break-words">{record.notes}</p>}
      {overage && <p className="fh-badge">A crop or the combined main crop area exceeds the field area.</p>}
    </Card>
    {change.error && <WorkspaceState message={change.error.message} error retry={change.error.code === 'CONFLICT' ? result.retry : undefined} />}
    {writable && <div className="fh-actions">
      {capabilities.can('cultivation.update') && <Button disabled={change.pending}
        onClick={() => go(route + '/edit/' + record.id)}>Edit crop</Button>}
      {actions.filter(([action,,,permission]) => (active || action === 'delete') && capabilities.can(permission))
        .map(([action,label,confirm]) => <Button key={action} disabled={change.pending} variant={action === 'delete' ? 'danger' : 'secondary'}
          onClick={() => change.run(confirm,path + '/' + action,record.revision,() => {
            if (action === 'delete') go(list);
            else go(historyRoute + '/detail/' + record.id);
          })}>{label}</Button>)}
    </div>}
    {change.pending && <p role="status">Saving changes…</p>}
  </>;
}

export default function CultivationWorkspace(context) {
  const base = '/' + context.organizationId + '/farms/' + context.farm.id + '/cultivations';
  if (context.fieldId) return <CultivationRecord {...context} base={base} />;
  return <CultivationList {...context} base={base} />;
}

const masterRoute = 'masters/crop-masters';
const cropTypes = {seasonal:'Seasonal/Annual',perennial:'Perennial'};
const masterStatuses = [{value:'active',label:'Active'},{value:'archived',label:'Archived'}];

export function CropMasters(context) {
  if (context.subpage === 'add') {
    const base = '/' + context.organizationId + '/farms/' + context.farm.id + '/cultivations';
    return <CropForm {...context} base={base} />;
  }
  if (context.fieldId) return context.capabilities.can('crop.read') ? <CropMasterDetail {...context} />
    : <WorkspaceState message="This action is unavailable to your account." error />;
  return <CropMasterList {...context} />;
}

function CropMasterList({organizationId,farm,go,capabilities,onSignedOut}) {
  const [page,setPage] = useState(1);
  const [status,setStatus] = useState('active');
  const canRead = capabilities.can('crop.read');
  const organization = '/' + organizationId;
  const path = canRead ? organization + '/crops?status=' + status : organization + '/farms/' + farm.id + '/cultivations/crops?limit=25';
  const resource = useRetryableFarmResource(path + '&page=' + page,onSignedOut);
  return <>
    <div className="fh-actions">
      <Button onClick={() => go('masters')}>Back to Masters</Button>
      {capabilities.can('cultivation.create') &&
        <Button variant="primary" onClick={() => go(masterRoute + '/add')}>Add Crop</Button>}
    </div>
    {canRead && <ChoiceButtons label="Crop master status" options={masterStatuses} value={status}
      onChange={(value) => { setStatus(value); setPage(1); }} />}
    {!resource.data ? <ResourceState resource={resource} message="Loading crop names…" />
      : resource.data.items.length ? <ul className="fh-menu" aria-label="Registered crop names">
        {resource.data.items.map(({id,name,cropType}) => <li key={id}><Card>
          {canRead ? <Button onClick={() => go(masterRoute + '/detail/' + id)}>{name}</Button>
            : <p className="break-words">{name}</p>}
          {cropType && <p>{cropTypes[cropType]}</p>}
        </Card></li>)}
      </ul> : <WorkspaceState message={status === 'archived' ? 'No archived crop names.' : 'No active crop names registered yet.'} />}
    <Pagination {...{page,setPage}} hasMore={resource.data?.hasMore} />
  </>;
}

function CropMasterDetail({organizationId,fieldId,subpage,go,capabilities,onSignedOut,registerGuard}) {
  const path = '/' + organizationId + '/crops/' + fieldId;
  const detail = masterRoute + '/detail/' + fieldId;
  const resource = useRetryableFarmResource(path,onSignedOut);
  const change = useConfirmedFarmAction(onSignedOut);
  const crop = resource.data;
  const back = <Button onClick={() => go(masterRoute)}>Back to Crop Masters</Button>;
  if (!crop) return <>{back}<ResourceState resource={resource} message="Loading crop master…" /></>;
  const archived = crop.status === 'archived';
  if (subpage === 'edit' && !archived) return <FormPage title="Edit crop master" label="Save Crop Master"
    registerGuard={registerGuard} onCancel={() => go(detail)} onSaved={() => go(detail)}
    submit={(form) => organizationRequest(path,'PATCH',{
      name:form.get('name'),cropType:form.get('cropType'),revision:crop.revision,
    })}>
    <Field name="name" label="Crop name" required maxLength={160} defaultValue={crop.name} />
    <Field name="cropType" label="Crop type" required defaultValue={crop.cropType}>
      <select>{Object.entries(cropTypes).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select>
    </Field>
  </FormPage>;
  const action = archived ? 'restore' : 'archive';
  return <>
    {back}
    <Card>
      <h2 className="break-words">{crop.name}</h2>
      <dl className="fh-facts">
        <div><dt>Crop type</dt><dd>{cropTypes[crop.cropType]}</dd></div>
        <div><dt>Status</dt><dd>{archived ? 'Archived' : 'Active'}</dd></div>
      </dl>
      <p>For field-specific details, open Operations → Crops or Records → Previous crops.</p>
    </Card>
    {change.error && <WorkspaceState message={change.error.message} error retry={resource.retry} />}
    <div className="fh-actions">
      {!archived && capabilities.can('crop.update') &&
        <Button disabled={change.pending} onClick={() => go(masterRoute + '/edit/' + fieldId)}>Edit crop master</Button>}
      {capabilities.can('crop.archive') && <Button disabled={change.pending} onClick={() => change.run(
        archived ? 'Restore this crop name?' : 'Archive this crop name? Existing crop records will be kept.',
        path + '/' + action,crop.revision,resource.retry)}>
        {archived ? 'Restore crop' : 'Archive crop'}
      </Button>}
    </div>
  </>;
}
