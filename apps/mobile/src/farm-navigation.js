export const farmTabs = ['home', 'operations', 'records', 'more'];
const destinations = [...farmTabs, 'profile', 'edit', 'switch', 'account'];

export function farmLocation([section, id, page, ...rest]) {
  if (!['farm', 'edit-farm'].includes(section) || !id) return null;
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

// Register only shipped modules. An optional loader can use React.lazy.
export const operationalModules = [];

export function availableFeatures(modules, can, { archived } = {}) {
  const eligible = (entry) => (entry.permissions ?? []).every(can);
  const available = modules.filter((entry) => entry.implemented === true && eligible(entry));
  return {
    modules: available.filter((entry) => entry.Destination),
    dashboard: available.filter((entry) => entry.Dashboard),
    records: available.filter((entry) => entry.Records),
    actions: archived ? [] : available.flatMap((entry) => (entry.actions ?? []).filter(eligible)),
  };
}
