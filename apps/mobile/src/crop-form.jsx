import React, { useEffect, useId, useRef, useState } from 'react';
import { organizationRequest } from './auth-api.js';
import { useRetryableFarmResource } from './farm-context.js';
import FormPage from './form-page.jsx';
import { newRequestId } from './form-submission.js';
import { areaInSquareMetreThousandths as squareMetres, areaUnits, editableLandArea, exceedsCropArea, landAreaPatch } from './land-area.js';
import { Button, Field, ResourceState } from './workspace-ui.jsx';

const areaWarning = 'A crop or the combined main crop area exceeds the field area.';

function useFields(path,onSignedOut) {
  const [page,setPage] = useState(1);
  const [items,setItems] = useState([]);
  const resource = useRetryableFarmResource(path && path + '?page=' + page,onSignedOut);
  useEffect(() => {
    if (resource.data) setItems((current) => {
      const known = new Set(current.map(({id}) => id));
      return [...current,...resource.data.items.filter(({id}) => !known.has(id))];
    });
  }, [resource.data]);
  return {items,resource,more:() => setPage((value) => value + 1),ready: !path || page > 1 || Boolean(resource.data),
    remember:(field) => setItems((current) => [field,...current.filter(({id}) => id !== field.id)])};
}

function AreaUnit({name,label,...props}) {
  return <Field {...{name,label}} {...props} required>
    <select>{areaUnits.map(([key,text]) => <option key={key} value={key}>{text}</option>)}</select>
  </Field>;
}

function CropName({base, name, setName, historical, onSignedOut}) {
  const listId = useId();
  const [search,setSearch] = useState('');
  useEffect(() => {
    const delay = setTimeout(() => setSearch(name.trim()), 220);
    return () => clearTimeout(delay);
  }, [name]);
  const suggestions = useRetryableFarmResource(historical ? null : base + '/crops?limit=12' +
    (search ? '&search=' + encodeURIComponent(search) : ''),onSignedOut);
  return <>
    <Field name="cropName" label="Crop name" required maxLength={160} list={historical ? undefined : listId}
      readOnly={historical} value={name} onChange={(event) => setName(event.target.value)} />
    {!historical && <datalist id={listId}>
      {suggestions.data?.items.map(({id,name}) => <option key={id} value={name} />)}
    </datalist>}
  </>;
}

export default function CropForm({base,record,farm,go,capabilities,onSignedOut,registerGuard,setNotice}) {
  const farmUnit = farm.area_display_unit;
  const historical = Boolean(record && record.status !== 'active');
  const canAddField = !record && capabilities.can('field.create');
  const fields = useFields(historical ? null : base + '/fields',onSignedOut);
  const requestId = useRef(null);
  const originalArea = editableLandArea(record?.areaM2,record?.areaUnit);
  const [name,setName] = useState(record?.cropName ?? '');
  const [selectedField,setSelectedField] = useState(record?.fieldId ?? '');
  const [unit,setUnit] = useState(record?.areaUnit ?? farmUnit);
  const [area,setArea] = useState(originalArea);
  const [fieldArea,setFieldArea] = useState('');
  const [fieldUnit,setFieldUnit] = useState(farmUnit);
  const [isIntercrop,setIsIntercrop] = useState(record?.isIntercrop ?? false);
  const [existingCrop,setExistingCrop] = useState(record?.existingCrop ?? false);
  const inline = selectedField === 'new';
  const sameField = record?.fieldId === selectedField;
  const initialField = record && {
    id:record.fieldId,name:record.fieldName,areaUnit:record.fieldUnit,areaM2:record.fieldAreaM2,
    activeMainAreaM2:record.activeMainAreaM2,
  };
  const fieldOptions = initialField && !fields.items.some(({id}) => id === initialField.id)
    ? [initialField,...fields.items] : fields.items;
  const field = fieldOptions.find(({id}) => id === selectedField);
  const entered = sameField && area.trim() === originalArea ? squareMetres(record.areaM2) : squareMetres(area.trim(),unit);
  const exceeds = !historical && exceedsCropArea({
    declared:inline ? squareMetres(fieldArea.trim(),fieldUnit) : squareMetres(field?.areaM2),
    activeMain:inline ? 0n : squareMetres(field?.activeMainAreaM2),
    previousMain:sameField && !record.isIntercrop ? squareMetres(record.areaM2) : 0n,
    entered, intercrop:isIntercrop,
  });

  const route = 'operation/cultivation';
  const detailRoute = historical ? 'records/cultivation' : route;
  const returnTo = record ? detailRoute + '/detail/' + record.id : 'masters/crop-masters';
  async function submit(form) {
    const input = {
      cropName:name,isIntercrop,existingCrop,recurringHarvest:form.has('recurringHarvest'),
      areaUnit:unit,variety:form.get('variety'),plantedOn:form.get('plantedOn') || null,
      expectedHarvestOn:form.get('expectedHarvestOn') || null,notes:form.get('notes'),
    };
    if (inline) input.newField = {name:form.get('fieldName'),area:fieldArea.trim(),areaUnit:fieldUnit,tenure:form.get('tenure')};
    else input.fieldId = selectedField;
    if (record) Object.assign(input,landAreaPatch(area.trim(),sameField ? originalArea : undefined),{revision:record.revision});
    else {
      requestId.current ??= newRequestId();
      Object.assign(input,{requestId:requestId.current,area:area.trim()});
    }
    try {
      return await organizationRequest(base + (record ? '/' + record.id : ''),record ? 'PATCH' : 'POST',input);
    } catch (error) {
      if (error.code === 'SIGN_IN_REQUIRED') onSignedOut();
      if (error.code === 'NOT_FOUND') {
        throw new Error(record ? 'This crop or its selected field is unavailable.'
          : 'The selected farm or field is unavailable. Check the field selection and try again.');
      }
      throw error;
    }
  }
  function another({exceedsDeclared,field: savedField}) {
    requestId.current = null;
    if (savedField) fields.remember(savedField);
    setName('');
    setSelectedField(savedField?.id ?? '');
    setUnit(savedField?.areaUnit ?? farmUnit);
    setArea('');
    setFieldArea('');
    setFieldUnit(farmUnit);
    setIsIntercrop(false);
    setExistingCrop(false);
    return exceedsDeclared ? 'Crop saved. ' + areaWarning : undefined;
  }
  if (!fields.ready) return <><Button onClick={() => go(returnTo)}>Back</Button>
    <ResourceState resource={fields.resource} message="Loading fields…" /></>;
  return <FormPage title={record ? 'Edit crop' : 'Add Crop'} label="Save Crop" submit={submit}
    registerGuard={registerGuard} onCancel={() => go(returnTo)} onAnother={record ? undefined : another}
    safeDefaults={{fieldId:selectedField,areaUnit:unit,cropRole:isIntercrop ? 'intercrop' : 'main'}}
    onSaved={({exceedsDeclared}) => {
      if (!record) setNotice(exceedsDeclared ? 'Crop saved. ' + areaWarning : 'Crop saved.');
      go(returnTo);
    }}>
    <CropName {...{base,name,setName,historical,onSignedOut}} />
    <Field name="cropRole" label="Crop role" value={isIntercrop ? 'intercrop' : 'main'}
      onChange={(event) => setIsIntercrop(event.target.value === 'intercrop')}>
      <select><option value="main">Main crop</option><option value="intercrop">Intercrop</option></select>
    </Field>
    <label className="fh-check">
      <input type="checkbox" name="existingCrop" checked={existingCrop} onChange={(event) => setExistingCrop(event.target.checked)} />
      Existing crop
    </label>
    <Field name="plantedOn" label={existingCrop ? 'Sowing or planting date (optional)' : 'Sowing or planting date'}
      type="date" required={!existingCrop} defaultValue={record?.plantedOn || ''} />
    {historical ? <p className="break-words">Field: {record.fieldName}</p> : <>
      <Field name="fieldId" label="Field name" required value={selectedField} onChange={(event) => {
        const value = event.target.value;
        setSelectedField(value);
        setUnit(value === 'new' ? fieldUnit : (fieldOptions.find(({id}) => id === value)?.areaUnit ?? farmUnit));
      }}>
        <select><option value="" disabled>Choose a field</option>
          {fieldOptions.map(({id,name}) => <option key={id} value={id}>{name}</option>)}
          {canAddField && <option value="new">Add a new field</option>}
        </select>
      </Field>
      {fields.resource.error && <ResourceState resource={fields.resource} message="Loading fields…" />}
      {fields.resource.data?.hasMore && <Button onClick={fields.more}>Load more fields</Button>}
      {!canAddField && !fieldOptions.length && <p>Ask an administrator to register a field for this farm.</p>}
    </>}
    {inline && <>
      <Field name="fieldName" label="New field name" required maxLength={160} />
      <Field name="fieldArea" label="Declared field area" required inputMode="decimal" maxLength={25} value={fieldArea}
        onChange={(event) => setFieldArea(event.target.value)} />
      <AreaUnit name="fieldUnit" label="Field area unit" value={fieldUnit} onChange={(event) => {
        setFieldUnit(event.target.value);
        setUnit(event.target.value);
      }} />
      <Field name="tenure" label="Land tenure" required defaultValue="">
        <select><option value="" disabled>Choose tenure</option>
          <option value="owned">Owned</option><option value="leased">Leased</option><option value="managed">Managed</option>
        </select>
      </Field>
    </>}
    <Field name="area" label="Cultivated area" required inputMode="decimal" maxLength={25} value={area}
      onChange={(event) => setArea(event.target.value)} />
    <AreaUnit name="areaUnit" label="Area unit" value={unit} onChange={(event) => setUnit(event.target.value)} />
    {exceeds && <p role="status" className="fh-badge">{areaWarning} You can still save.</p>}
    <Field name="expectedHarvestOn" label="Expected harvest date (optional)" type="date" defaultValue={record?.expectedHarvestOn || ''} />
    <label className="fh-check">
      <input type="checkbox" name="recurringHarvest" defaultChecked={record?.recurringHarvest} />
      Perennial or recurring harvest
    </label>
    <Field name="variety" label="Variety (optional)" maxLength={160} defaultValue={record?.variety || ''} />
    <Field name="notes" label="Notes (optional)" maxLength={2000} defaultValue={record?.notes || ''}><textarea rows={3} /></Field>
  </FormPage>;
}
