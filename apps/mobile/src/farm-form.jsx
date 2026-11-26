import React, { useRef } from 'react';
import { organizationRequest } from './auth-api.js';
import { areaUnits, editableLandArea, landAreaPatch } from './land-area.js';
import FormPage from './form-page.jsx';
import { Field } from './workspace-ui.jsx';

export default function FarmForm({farm, base, onSaved, onCancel, registerGuard}) {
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
  return <FormPage title={farm ? 'Edit farm' : 'Add farm'} heading={farm ? 'h1' : 'h3'} label={farm ? 'Save farm' : 'Create farm'}
    submit={submit} onSaved={onSaved} onCancel={onCancel} registerGuard={registerGuard}>
      <Field name="name" label="Farm name" required maxLength={160} defaultValue={farm?.name} />
      <Field name="area" label="Declared total area" inputMode="decimal" maxLength={25} defaultValue={originalArea} />
      <Field label="Area unit" name="areaUnit" defaultValue={preferredUnit}>
        <select>
          {areaUnits.map(([key,label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </Field>
      <p className="text-sm">Leave area blank if unknown. Changing only the unit keeps the stored area.</p>
      <Field name="locality" label="Village or locality" maxLength={120} defaultValue={farm?.locality || ''} />
      <Field name="district" label="District" maxLength={120} defaultValue={farm?.district || ''} />
      <Field name="region" label="State or region" maxLength={120} defaultValue={farm?.region || ''} />
      <Field name="country" label="Country code" maxLength={2} defaultValue={farm?.country_code} placeholder="Organization default" />
      <Field name="timezone" label="Timezone" maxLength={100} defaultValue={farm?.timezone} placeholder="Asia/Kolkata" />
      <Field name="latitude" label="Latitude" inputMode="decimal" maxLength={12} defaultValue={farm?.latitude ?? ''} />
      <Field name="longitude" label="Longitude" inputMode="decimal" maxLength={12} defaultValue={farm?.longitude ?? ''} />
  </FormPage>;
}
