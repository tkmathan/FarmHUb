import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { House, LayoutGrid, Menu, Notebook, Plus } from 'lucide-react';
import { APP_NAME } from './branding.js';
import { organizationRequest } from './auth-api.js';
import { formatLandArea } from './land-area.js';
import { availableFeatures, farmCapabilities, farmModules, farmPath } from './farm-navigation.js';
import { useFarmResource } from './farm-context.js';
import { ActionGrid, BottomSheet, Button, Card, ChoiceButtons, WorkspaceState } from './workspace-ui.jsx';
const FarmForm = lazy(() => import('./farm-form.jsx'));

const tabs = [
  ['home', 'Home', House], ['operations', 'Operations', LayoutGrid], ['add', 'Add', Plus],
  ['records', 'Records', Notebook], ['more', 'More', Menu],
];
const unavailable = new Set(['FORBIDDEN', 'NOT_FOUND']);

function AppShell({ title, farm, page, go, openAdd, addAvailable, children }) {
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, [page, title]);
  return <main className="fh-shell" id="farm-workspace">
    <header className="fh-header">
      <p>{APP_NAME}</p><h1 tabIndex={-1} ref={heading}>{title}</h1>
      {title !== farm?.name && farm && <p>{farm.name}</p>}
    </header>
    <div className="fh-content">{children}</div>
    <nav className="fh-bottom" aria-label="Farm navigation">
      {tabs.map(([id, label, Icon]) => id === 'add'
        ? <button key={id} type="button" disabled={!addAvailable} onClick={openAdd}
          aria-label={addAvailable ? 'Add' : 'Add (no entry actions available)'}>
          <Icon size={22} aria-hidden="true" /><span>{label}</span>
        </button>
        : <button key={id} type="button" onClick={() => go(id)}
          aria-current={page === id || (id === 'more' &&
            ['switch', 'profile', 'account', 'masters'].includes(page)) || (id === 'operations' && page === 'operation')
            ? 'page' : undefined}>
          <Icon size={22} aria-hidden="true" /><span>{label}</span>
        </button>)}
    </nav>
  </main>;
}

function FarmFacts({ farm, summary = false }) {
  return <Card>
    {summary && <h2>Farm profile</h2>}
    <dl className="fh-facts">
      <div><dt>Declared area</dt><dd className="fh-number">{formatLandArea(farm.areaM2, farm.area_display_unit)}</dd></div>
      <div><dt>Status</dt><dd><span className="fh-badge">{farm.status === 'archived' ? 'Archived · Read-only' : 'Active'}</span></dd></div>
      {!summary && <>
        <div><dt>Location</dt><dd>{[farm.locality, farm.district, farm.region, farm.country_code].filter(Boolean).join(', ') || 'Unknown'}</dd></div>
        <div><dt>Timezone</dt><dd>{farm.timezone}</dd></div>
        {farm.latitude !== null && <div><dt>Coordinates</dt><dd>{farm.latitude}, {farm.longitude}</dd></div>}
      </>}
    </dl>
  </Card>;
}

function FarmProfile({ farm, capabilities, go, base, onChanged }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  const archived = farm.status === 'archived';
  async function changeLifecycle() {
    if (locked.current || !window.confirm(archived ? 'Restore this farm?' : 'Archive this farm and make it read-only?')) return;
    locked.current = true;
    setPending(true);
    setError('');
    try {
      await organizationRequest(base + '/farms/' + farm.id + '/' + (archived ? 'restore' : 'archive'),
        'POST', {confirmed:true});
      onChanged(archived ? 'Farm restored.' : 'Farm archived.');
    } catch (failure) {
      setError(failure.message);
    } finally {
      locked.current = false;
      setPending(false);
    }
  }
  return <>
    <FarmFacts farm={farm} />
    {error && <p className="fh-error" role="alert">{error}</p>}
    {capabilities.edit && <Button onClick={() => go('edit')}>Edit farm</Button>}
    {capabilities.lifecycle && <Button variant={archived ? 'secondary' : 'danger'} busy={pending}
      onClick={changeLifecycle}>{archived ? 'Restore farm' : 'Archive farm'}</Button>}
    <Button onClick={() => go('more')}>Back to More</Button>
  </>;
}

function FarmPicker({ base, farm, goToFarm, go, onSignedOut }) {
  const [filter, setFilter] = useState('active');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const { data, error } = useFarmResource(base + '/farms?status=' + filter + '&limit=25&page=' + page, revision);
  useEffect(() => {
    if (error?.code === 'SIGN_IN_REQUIRED') onSignedOut();
  }, [error]);
  return <>
    <Button onClick={() => go('more')}>Back to More</Button>
    <ChoiceButtons label="Farm status" options={[{value:'active', label:'Active farms'}, {value:'archived', label:'Archived farms'}]}
      value={filter} onChange={(status) => {setFilter(status); setPage(1);}} />
    {error ? <WorkspaceState message={error.message} error retry={() => setRevision(revision + 1)} />
      : !data ? <WorkspaceState message="Loading farms…" loading />
      : <>
        {!data.items.length && <WorkspaceState message={'No ' + filter + ' farms available.'} />}
        <ul className="fh-menu">
          {data.items.map((candidate) => <li key={candidate.id}><Button disabled={candidate.id === farm.id}
            onClick={() => goToFarm(candidate.id)}>{candidate.name}{candidate.id === farm.id ? ' · Current farm' : ''}</Button></li>)}
        </ul>
        <div className="fh-actions">
          {page > 1 && <Button onClick={() => setPage(page - 1)}>Previous</Button>}
          {data.hasMore && <Button onClick={() => setPage(page + 1)}>Next</Button>}
        </div>
      </>}
  </>;
}

function More({ go, capabilities, goOrganization, switchWorkspace, canSwitchWorkspace, onSignOut, alternate, choicesError, retry, hasMasters }) {
  return <>
    <Card>
      <h2>Farm and workspace</h2>
      <ul className="fh-menu">
        <li><Button onClick={() => go('profile')}>Farm profile</Button></li>
        {hasMasters && <li><Button onClick={() => go('masters')}>Masters</Button></li>}
        {alternate && <li><Button onClick={() => go('switch')}>Switch farm</Button></li>}
        {capabilities.administer && <li><Button onClick={goOrganization}>Organization administration</Button></li>}
        {canSwitchWorkspace && <li><Button onClick={switchWorkspace}>Switch workspace</Button></li>}
      </ul>
      {choicesError && <WorkspaceState message="Could not check other farms." error retry={retry} />}
    </Card>
    <Card>
      <h2>Account</h2>
      <ul className="fh-menu">
        <li><Button onClick={() => go('account')}>Account settings</Button></li>
        <li><Button onClick={() => onSignOut()}>Sign out</Button></li>
      </ul>
    </Card>
  </>;
}

function QuickActions({ actions, open, dismiss, select }) {
  return open && <BottomSheet title="Add" onDismiss={dismiss}>
    <ul className="fh-menu">{actions.map((action) => <li key={action.id}>
      <Button onClick={() => select(action)}>{action.Icon && <action.Icon size={20} aria-hidden="true" />}{action.label}</Button>
    </li>)}</ul>
  </BottomSheet>;
}

export default function FarmWorkspace({ organizationId, location, go: navigate, registerGuard, switchWorkspace,
  canSwitchWorkspace, onAccount, onSignOut, onSignedOut, mobile, notice: appNotice, appError }) {
  const {id, page, moduleId, subpage, fieldId} = location;
  const requestedModule = farmModules.find((entry) => entry.id === moduleId && entry.implemented);
  const formPermissions = requestedModule?.formPermissions?.[subpage];
  const base = '/' + organizationId;
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState('');
  const [sheet, setSheet] = useState(false);
  const [choicesRequested, setChoicesRequested] = useState(false);
  const nextAction = useRef(null);
  const profile = useFarmResource(base, revision);
  const result = useFarmResource(base + '/farms/' + id, revision);
  const active = useFarmResource(choicesRequested ? base + '/farms?status=active&limit=2' : null, revision);
  const archived = useFarmResource(choicesRequested ? base + '/farms?status=archived&limit=2' : null, revision);
  const error = profile.error || result.error;
  const retry = () => setRevision((value) => value + 1);
  const go = (next) => navigate(farmPath(id, next));

  useEffect(() => {
    if ([error, active.error, archived.error].some((failure) => failure?.code === 'SIGN_IN_REQUIRED')) onSignedOut();
  }, [error, active.error, archived.error]);
  useEffect(() => {
    if (page === 'more' && profile.data && result.data) setChoicesRequested(true);
  }, [page, profile.data, result.data]);
  useEffect(() => {
    // Preserve in-progress form fields when a keyboard or external dialog changes focus.
    if (page === 'edit' || formPermissions) return;
    const recheck = () => { if (document.visibilityState === 'visible') retry(); };
    document.addEventListener('visibilitychange', recheck);
    return () => document.removeEventListener('visibilitychange', recheck);
  }, [page, formPermissions]);
  useEffect(() => {
    if (!sheet) return;
    const close = () => {
      setSheet(false);
      const action = nextAction.current;
      nextAction.current = null;
      action?.run({go});
    };
    window.addEventListener('popstate', close, {once:true});
    return () => window.removeEventListener('popstate', close);
  }, [sheet, id]);

  if (error || !profile.data || !result.data) return <main className="fh-shell fh-content">
    <h1>{APP_NAME}</h1>
    <WorkspaceState message={error?.message || 'Loading farm…'} error={Boolean(error)} loading={!error}
      retry={error && !unavailable.has(error.code) ? retry : undefined} />
    {error && <Button onClick={() => profile.data ? navigate('farms') : switchWorkspace()}>Choose a workspace</Button>}
  </main>;

  const farm = result.data;
  const capabilities = farmCapabilities(profile.data, farm);
  const features = availableFeatures(farmModules, capabilities.can, {archived: farm.status === 'archived'});
  const context = {farm, organizationId, go, registerGuard, capabilities, subpage, fieldId, onSignedOut, setNotice};
  const alternate = [active.data, archived.data].some((data) =>
    data?.hasMore || data?.items.some((item) => item.id !== farm.id));
  const changed = (message) => { setNotice(message); retry(); };

  if (page === 'edit' && capabilities.edit) return <main className="fh-shell fh-content">
    <Suspense fallback={<WorkspaceState message="Loading form…" loading />}>
      <FarmForm base={base} farm={farm} registerGuard={registerGuard}
        onCancel={() => go('profile')} onSaved={() => {go('profile'); changed('Farm updated.');}} />
    </Suspense>
  </main>;
  if (formPermissions && farm.status === 'active' && formPermissions.every(capabilities.can)) {
    return <main className="fh-shell fh-content">
      <Suspense fallback={<WorkspaceState message="Loading form…" loading />}>
        <requestedModule.Destination key={subpage + '/' + (fieldId || '')} {...context} />
      </Suspense>
    </main>;
  }

  const titles = {home:farm.name, operations:'Operations', records:'Records', more:'More',
    profile:'Farm profile', account:'Account settings', switch:'Switch farm', masters:'Masters'};
  let content;
  switch (page) {
    case 'home':
      content = <><FarmFacts farm={farm} summary /><Button onClick={() => go('profile')}>View farm profile</Button>
        {features.dashboard.map(({id, Dashboard}) => <Suspense key={id} fallback={<WorkspaceState message="Loading summary…" loading />}>
          <Dashboard {...context} />
        </Suspense>)}</>;
      break;
    case 'profile':
      content = <FarmProfile {...{farm, capabilities, go, base}} onChanged={changed} />;
      break;
    case 'operations':
      content = features.modules.length ? <ActionGrid label="Available operations" actions={features.modules.map((module) => ({
        ...module, onSelect: () => go('operation/' + module.id),
      }))} /> : <WorkspaceState message="No available operations." />;
      break;
    case 'masters':
    case 'operation': {
      if (page === 'masters' && !moduleId) {
        if (features.masters.length) content = <ActionGrid label="Available masters"
          actions={features.masters.map((module) => ({...module, onSelect: () => go('masters/' + module.id)}))} />;
        break;
      }
      const module = (page === 'masters' ? features.masters : features.modules).find((entry) => entry.id === moduleId);
      if (module && !formPermissions) {
        titles[page] = module.label;
        content = <Suspense fallback={<WorkspaceState message="Loading operation…" loading />}>
          <module.Destination key={moduleId + '/' + (subpage || '') + '/' + (fieldId || '')} {...context} /></Suspense>;
      }
      break;
    }
    case 'records':
      if (moduleId) {
        const module = features.records.find((entry) => entry.id === moduleId);
        if (module) {
          titles.records = module.historyLabel ?? module.label;
          content = <Suspense fallback={<WorkspaceState message="Loading records…" loading />}>
            <module.Records key={fieldId} {...context} historyView />
          </Suspense>;
        }
        break;
      }
      content = features.records.length
        ? features.records.map(({id, Records}) => <Suspense key={id} fallback={<WorkspaceState message="Loading records…" loading />}>
          <Records {...context} historyView />
        </Suspense>)
        : <WorkspaceState message="No operational records are available." />;
      break;
    case 'more':
      content = <More {...{go, capabilities, switchWorkspace, canSwitchWorkspace, onSignOut, alternate, retry}}
        hasMasters={features.masters.length > 0}
        choicesError={active.error || archived.error}
        goOrganization={() => navigate('home')} />;
      break;
    case 'switch':
      content = <FarmPicker {...{base, farm, go, onSignedOut}} goToFarm={(nextId) => navigate(farmPath(nextId))} />;
      break;
    case 'account':
      content = <Card><p>{mobile}</p><ul className="fh-menu">
        <li><Button onClick={onAccount}>Change password</Button></li>
        <li><Button onClick={() => onSignOut()}>Sign out</Button></li>
        <li><Button onClick={() => onSignOut(true)}>Sign out all devices</Button></li>
      </ul></Card>;
      break;
  }
  return <AppShell title={titles[page] || 'Unavailable'} {...{farm, page, go}}
    addAvailable={features.actions.length > 0} openAdd={() => {
      if (sheet || !features.actions.length) return;
      history.pushState(history.state, '');
      setSheet(true);
    }}>
    {appError && <p className="fh-error" role="alert">{appError}</p>}
    {(notice || appNotice) && <p role="status">{notice || appNotice}</p>}
    {farm.status === 'archived' && page !== 'home' && page !== 'profile' &&
      <p className="fh-badge">Archived · Read-only</p>}
    {content || <WorkspaceState message="This action is unavailable to your account." error />}
    <QuickActions actions={features.actions} open={sheet} dismiss={() => history.back()}
      select={(action) => {nextAction.current = action; history.back();}} />
  </AppShell>;
}
