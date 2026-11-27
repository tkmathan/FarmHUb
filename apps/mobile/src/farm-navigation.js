import { lazy } from 'react';
import { MapPin, Sprout } from 'lucide-react';

export const farmTabs = ['home', 'operations', 'records', 'more'];
const destinations = [...farmTabs, 'profile', 'edit', 'switch', 'account', 'masters'];
const recordId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function farmLocation([section, id, page, ...rest]) {
  if (!['farm', 'edit-farm'].includes(section) || !id) return null;
  if (section === 'farm' && (page === 'masters' || page === 'operation') && rest[0] === 'fields') {
    const [, subpage, fieldId] = rest;
    if (rest.length === 1) return {id, page: 'masters', moduleId: 'fields'};
    if ((['add', 'archived'].includes(subpage) && rest.length === 2) ||
        (['detail', 'edit'].includes(subpage) && rest.length === 3 &&
          recordId.test(fieldId))) {
      return {id, page: 'masters', moduleId: 'fields', subpage, fieldId};
    }
  }
  if (section === 'farm' && ((page === 'masters' && rest[0] === 'crop-masters') ||
      (page === 'operation' && rest[0] === 'cultivation' && rest[1] === 'add'))) {
    const [, subpage, fieldId] = rest;
    if (rest.length === 1 || (rest.length === 2 && subpage === 'add') ||
        (page === 'masters' && ['detail','edit'].includes(subpage) && rest.length === 3 && recordId.test(fieldId))) {
      return fieldId ? {id, page:'masters', moduleId:'crop-masters', subpage, fieldId}
        : {id, page:'masters', moduleId:'crop-masters', subpage};
    }
  }
  if (section === 'farm' && ['operation','records'].includes(page) && rest[0] === 'cultivation') {
    const [, subpage, fieldId] = rest;
    if ((subpage === 'detail' || (page === 'operation' && subpage === 'edit')) &&
        rest.length === 3 && recordId.test(fieldId)) {
      return {id, page, moduleId:'cultivation', subpage, fieldId};
    }
  }
  if (section === 'farm' && page === 'operation' && rest.length === 1 && /^[a-z0-9-]+$/.test(rest[0])) {
    return {id, page: 'operation', moduleId: rest[0]};
  }
  const destination = section === 'edit-farm' ? 'edit' : page || 'home';
  return {id, page: !rest.length && destinations.includes(destination) ? destination : 'unavailable'};
}

export function farmPath(id, page = 'home') {
  return 'farm/' + id + (page === 'home' ? '' : '/' + page);
}

export function farmCapabilities(profile, farm) {
  const can = (code) => Boolean(profile.isOwner || profile.permissions.includes(code));
  return {
    can,
    edit: farm.status === 'active' && can('farm.profile.update'),
    lifecycle: can('farm.lifecycle.manage'),
    administer: ['organization.profile.read', 'organization.profile.update', 'organization.farms.create',
      'organization.members.manage', 'organization.roles.manage', 'organization.audit.read'].some(can),
  };
}

const loadFields = () => import('./field-workspace.jsx');
const loadCultivation = () => import('./cultivation-workspace.jsx');
export const farmModules = [{
  id: 'fields', label: 'Fields', Icon: MapPin, implemented: true, master: true, permissions: ['field.read'],
  Destination: lazy(loadFields),
  Dashboard: lazy(() => import('./field-summary.jsx')),
  formPermissions: {add: ['field.create'], edit: ['field.read', 'field.update']},
}, {
  id:'crop-masters', label:'Crop Masters', Icon:Sprout, implemented:true, master:true,
  permissions:['crop.read'], activeFarmOnly:true,
  Destination:lazy(() => loadCultivation().then(({CropMasters}) => ({default:CropMasters}))),
  formPermissions:{add:['cultivation.create'],edit:['crop.read','crop.update']},
}, {
  id:'cultivation', label:'Crops', historyLabel:'Previous crops', Icon:Sprout, implemented:true,
  permissions:['cultivation.read'], Destination:lazy(loadCultivation), Records:lazy(loadCultivation),
  Dashboard:lazy(() => import('./cultivation-summary.jsx')),
  formPermissions:{edit:['cultivation.read','cultivation.update']},
}];

export function availableFeatures(modules, can, { archived } = {}) {
  const eligible = (entry) => (entry.permissions ?? []).every(can);
  const available = modules.filter((entry) => entry.implemented === true && eligible(entry));
  return {
    modules: available.filter((entry) => entry.Destination && !entry.master),
    masters: modules.filter((entry) => entry.implemented === true && entry.master && entry.Destination &&
      (!archived || !entry.activeFarmOnly) &&
      (eligible(entry) || (!archived && entry.formPermissions?.add?.every(can)))),
    dashboard: available.filter((entry) => entry.Dashboard),
    records: available.filter((entry) => entry.Records),
    actions: archived ? [] : modules.filter((entry) => entry.implemented === true && !entry.master)
      .flatMap((entry) => (entry.actions ?? []).filter(eligible)),
  };
}
