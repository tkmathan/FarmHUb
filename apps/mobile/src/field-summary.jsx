import React from 'react';
import { useRetryableFarmResource } from './farm-context.js';
import { formatLandArea } from './land-area.js';
import { Card, WorkspaceState } from './workspace-ui.jsx';

export default function FieldSummary({organizationId, farm, onSignedOut}) {
  const {data, error, retry} = useRetryableFarmResource(
    '/' + organizationId + '/farms/' + farm.id + '/fields/summary', onSignedOut);
  if (!data) return <WorkspaceState message={error?.message || 'Loading field summary…'} loading={!error}
    error={Boolean(error)} retry={error && retry} />;
  const {declaredAreaM2, registeredAreaM2, areaUnit, activeCount, exceedsDeclared} = data;
  return <Card>
    <h2>Fields</h2>
    <dl className="fh-facts">
      <div><dt>Declared farm area</dt><dd>{formatLandArea(declaredAreaM2, areaUnit)}</dd></div>
      <div><dt>Registered field area</dt><dd className="fh-number">{formatLandArea(registeredAreaM2, areaUnit)}</dd></div>
      <div><dt>Active fields</dt><dd className="fh-number">{activeCount}</dd></div>
    </dl>
    {exceedsDeclared && <p className="fh-badge">Registered field area exceeds the declared farm area.</p>}
  </Card>;
}
