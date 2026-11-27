import React from 'react';
import { useRetryableFarmResource } from './farm-context.js';
import { formatLandArea } from './land-area.js';
import { Card, ResourceState } from './workspace-ui.jsx';

export default function CultivationSummary({organizationId,farm,onSignedOut}) {
  const resource = useRetryableFarmResource('/' + organizationId + '/farms/' + farm.id + '/cultivations/summary',onSignedOut);
  if (!resource.data) return <ResourceState resource={resource} message="Loading crops…" />;
  return <Card>
    <h2>Active crops</h2>
    <dl className="fh-facts">
      <div><dt>Crop count</dt><dd className="fh-number">{resource.data.count}</dd></div>
      <div><dt>Main crop area</dt><dd>{formatLandArea(resource.data.areaM2,farm.area_display_unit)}</dd></div>
    </dl>
  </Card>;
}
