import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowLeft, Eye, EyeOff, Sprout } from 'lucide-react';
import { AuthError, currentUser, postAuth } from './auth-api.js';
import { APP_NAME } from './branding.js';
import { farmLocation } from './farm-navigation.js';
import './styles.css';

const PlatformWorkspace = lazy(() => import('./platform-workspace.jsx'));
const OrganizationWorkspace = lazy(() => import('./organization-workspace.jsx'));
const FarmWorkspace = lazy(() => import('./farm-workspace.jsx'));
const OrganizationSelector = lazy(() => import('./organization-workspace.jsx').then((module) => ({default: module.OrganizationSelector})));
const platformLocation = () => /^#platform(?:\/|$)/.test(location.hash) ? location.hash.slice(10) || 'home' : '';
const organizationLocation = () => /^#organization\/[0-9a-f-]{36}(?:\/|$)/i.test(location.hash)
  ? location.hash.slice(14).split('/') : [];

const inputClass = 'min-h-12 w-full rounded-xl border border-stone-400 bg-white px-3 py-2 text-stone-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-800';
const primary = 'min-h-12 w-full rounded-xl bg-green-900 px-4 py-3 font-semibold text-white hover:bg-green-800 disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-900';
const secondary = 'min-h-11 rounded-lg px-2 font-semibold text-green-900 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-green-900';

function takePrivateLink() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const invite = fragment.get('invite');
  const reset = fragment.get('reset');
  if (!invite && !reset) return null;
  history.replaceState(history.state, '', location.pathname + location.search);
  return invite && reset ? null : { type: invite ? 'invite' : 'reset', token: invite || reset };
}

function Password({ id, label, current = false }) {
  const [show, setShow] = useState(false);
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-semibold">{label}</label>
      <div className="relative">
        <input id={id} name={id} required maxLength={256} autoComplete={current ? 'current-password' : 'new-password'}
          type={show ? 'text' : 'password'} className={inputClass + ' pr-14'} />
        <button type="button" aria-label={show ? 'Hide ' + label.toLowerCase() : 'Show ' + label.toLowerCase()}
          onClick={() => setShow(!show)} className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-xl text-green-900 focus-visible:outline-2 focus-visible:outline-green-900">
          {show ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

function Back({ children, onClick, disabled }) {
  return <button type="button" disabled={disabled} className={secondary + ' inline-flex items-center gap-2'} onClick={onClick}>
    <ArrowLeft size={17} aria-hidden="true" />{children}
  </button>;
}

function App() {
  const [link, setLink] = useState(takePrivateLink);
  const [invitation, setInvitation] = useState(null);
  const [identity, setIdentity] = useState(undefined);
  const [view, setView] = useState('');
  const [workspace, setWorkspace] = useState('');
  const [platformPath, setPlatformPath] = useState(platformLocation);
  const [organizationPath, setOrganizationPath] = useState(organizationLocation);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const busy = useRef(false);
  const routeGuard = useRef(null);
  const acceptedHash = useRef(location.hash);
  const acceptedIndex = useRef(history.state?.farmRouteIndex ?? 0);
  const registerGuard = useCallback((guard) => {
    routeGuard.current = guard;
    return () => { if (routeGuard.current === guard) routeGuard.current = null; };
  }, []);
  const canLeave = () => !routeGuard.current || routeGuard.current();

  function updateHash(path) {
    const next = '#' + path;
    if (location.hash === next) return;
    acceptedHash.current = next;
    acceptedIndex.current++;
    history.pushState({...history.state, farmRouteIndex: acceptedIndex.current}, '', next);
  }

  async function loadIdentity() {
    try {
      const account = await currentUser();
      setIdentity(account);
      return account;
    } catch (err) {
      if (err.code === 'SIGN_IN_REQUIRED') {
        setIdentity(null);
        return null;
      }
      throw err;
    }
  }

  async function run(action) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError('');
    try {
      await action();
    } catch (err) {
      if (err.code === 'SIGN_IN_REQUIRED') {
        setIdentity(null);
        setView('');
        setWorkspace('');
        setNotice('Your session ended. Sign in again to continue.');
      } else {
        setError(err instanceof AuthError ? err.message : `Could not reach ${APP_NAME}. Try again.`);
      }
    } finally {
      setPending(false);
      busy.current = false;
    }
  }

  async function initialize(activeLink = link) {
    await loadIdentity();
    if (activeLink?.type === 'invite') {
      setInvitation(await postAuth('/invitations/validate', { token: activeLink.token }));
    }
  }

  useEffect(() => {
    if (!Number.isInteger(history.state?.farmRouteIndex)) {
      history.replaceState({...history.state, farmRouteIndex:acceptedIndex.current}, '');
    }
    void run(initialize);
    function openLink() {
      const index = history.state?.farmRouteIndex;
      if (location.hash !== acceptedHash.current && !canLeave()) {
        if (Number.isInteger(index) && index !== acceptedIndex.current) {
          history.go(acceptedIndex.current - index);
        } else {
          history.replaceState({...history.state, farmRouteIndex: acceptedIndex.current}, '',
            location.pathname + location.search + acceptedHash.current);
        }
        return;
      }
      if (Number.isInteger(index)) acceptedIndex.current = index;
      else history.replaceState({...history.state, farmRouteIndex: ++acceptedIndex.current}, '');
      acceptedHash.current = location.hash;
      setPlatformPath(platformLocation());
      setOrganizationPath(organizationLocation());
      const next = takePrivateLink();
      acceptedHash.current = location.hash;
      if (!next) { setView(''); return; }
      setLink(next);
      setInvitation(null);
      setView('');
      setNotice('');
      void run(() => initialize(next));
    }
    window.addEventListener('hashchange', openLink);
    return () => window.removeEventListener('hashchange', openLink);
  }, []);

  useEffect(() => {
    if (!identity) return;
    function recheck() {
      if (document.visibilityState !== 'visible' || busy.current) return;
      void run(async () => {
        if (!await loadIdentity()) {
          setWorkspace('');
          setView('');
          setNotice('Your session ended. Sign in again to continue.');
        }
      });
    }
    document.addEventListener('visibilitychange', recheck);
    return () => document.removeEventListener('visibilitychange', recheck);
  }, [identity]);

  function submit(action) {
    return (event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      void run(() => action(data));
    };
  }

  function leaveLink() {
    setLink(null);
    setInvitation(null);
    setError('');
  }

  function show(next) {
    setView(next);
    setError('');
    setNotice('');
  }

  function goPlatform(path) {
    if (!canLeave()) return;
    setOrganizationPath([]);
    setWorkspace('');
    setPlatformPath(path);
    setView('');
    updateHash('platform/' + path);
  }

  function goOrganization(org, route = org.farms?.length === 1 ? 'farm/' + org.farms[0].id : org.farms?.length ? 'farms' : 'home') {
    if (!canLeave()) return;
    setWorkspace('');
    setPlatformPath('');
    setView('');
    setOrganizationPath([org.id, ...route.split('/')]);
    updateHash('organization/' + org.id + '/' + route);
  }

  function switchWorkspace(message) {
    if (!canLeave()) return;
    leavePlatform();
    if (organizationLocation().length) history.replaceState(history.state, '', location.pathname + location.search);
    setOrganizationPath([]);
    acceptedHash.current = location.hash;
    setWorkspace('chooser');
    if (message) setNotice(message);
    void run(loadIdentity);
  }

  function leavePlatform() {
    setPlatformPath('');
    setView('');
    if (platformLocation()) history.replaceState(history.state, '', location.pathname + location.search);
  }

  function checkPlatform() {
    return run(async () => {
      const account = await loadIdentity();
      if (!account) markSignedOut('Your session ended. Sign in again to continue.');
      else if (!account.platformAccess) {
        leavePlatform();
        setNotice('Platform access is no longer available.');
      }
    });
  }

  function markSignedOut(message) {
    leavePlatform();
    if (organizationLocation().length) history.replaceState(history.state, '', location.pathname + location.search);
    setOrganizationPath([]);
    setIdentity(null);
    setWorkspace('');
    setView('');
    setNotice(message);
  }

  const signIn = submit(async (form) => {
    await postAuth('/login', { mobileNumber: form.get('mobile'), password: form.get('password') });
    await loadIdentity();
    setNotice('');
  });
  const acceptInvite = submit(async (form) => {
    const data = { token: link.token };
    if (!invitation.requiresLogin) data.password = form.get('newPassword');
    const result = await postAuth('/invitations/accept', data);
    leaveLink();
    if (result.signInRequired) markSignedOut('Invitation accepted. Sign in with your new password.');
    else {
      await loadIdentity();
      setNotice('Invitation accepted.');
    }
  });
  const signOut = (all = false) => run(async () => {
    await postAuth(all ? '/logout-all' : '/logout', {});
    markSignedOut(all ? 'Signed out on all devices.' : 'Signed out.');
  });

  const organizations = identity?.organizations ?? [];
  const platformActive = Boolean(identity?.platformAccess && !link && (
    platformPath || (!organizationPath.length && organizations.length === 0)));
  const autoOrganization = !identity?.platformAccess && organizations.length === 1 && workspace !== 'chooser'
    ? organizations[0] : null;
  const chosenId = organizationPath[0] || autoOrganization?.id;
  const automaticRoute = autoOrganization?.farms.length === 1 ? ['farm', autoOrganization.farms[0].id]
    : autoOrganization?.farms.length ? ['farms'] : ['home'];
  const selectedRoute = organizationPath.length ? organizationPath.slice(1) : automaticRoute;
  const selectedFarm = farmLocation(selectedRoute);
  let content;

  if (identity === undefined || (link?.type === 'invite' && !invitation && !view)) {
    content = pending ? <p role="status">Checking access…</p> : (
      <div className="grid gap-3">
        <button className={primary} onClick={() => run(initialize)}>Try again</button>
        {link && <Back onClick={leaveLink}>Back to {APP_NAME}</Back>}
      </div>
    );
  } else if (view === 'forgot') {
    content = <div className="grid gap-4">
      <h2 className="text-2xl font-semibold">Password assistance</h2>
      <p>Ask an authorized {APP_NAME} administrator for a reset link. They will verify your identity before issuing one.</p>
      <Back onClick={() => show('')}>Back to sign in</Back>
    </div>;
  } else if (link?.type === 'reset') {
    content = <form className="grid gap-4" aria-busy={pending} onSubmit={submit(async (form) => {
      await postAuth('/reset-password', { token: link.token, password: form.get('newPassword') });
      leaveLink();
      markSignedOut('Password reset. Sign in with your new password.');
    })}>
      <h2 className="text-2xl font-semibold">Reset password</h2>
      <Password id="newPassword" label="New password" />
      <p className="text-sm text-stone-700">Use 15–128 characters. Spaces and Unicode are allowed.</p>
      <button className={primary} disabled={pending}>{pending ? 'Resetting…' : 'Reset password'}</button>
      <Back disabled={pending} onClick={leaveLink}>Back to {APP_NAME}</Back>
    </form>;
  } else if (link?.type === 'invite' && (!invitation.requiresLogin || identity)) {
    content = <form className="grid gap-4" aria-busy={pending} onSubmit={acceptInvite}>
      <h2 className="text-2xl font-semibold">Accept invitation</h2>
      {invitation.requiresLogin
        ? <p>You are signed in as {identity.mobileNumber}. Use the account this invitation was sent to.</p>
        : <>
          <Password id="newPassword" label="Create password" />
          <p className="text-sm text-stone-700">Use 15–128 characters. Spaces and Unicode are allowed.</p>
        </>}
      <button className={primary} disabled={pending}>{pending ? 'Accepting…' : 'Accept invitation'}</button>
      {identity && <button className={secondary} type="button" disabled={pending} onClick={() => signOut()}>Use a different account</button>}
      <Back disabled={pending} onClick={leaveLink}>Back to {APP_NAME}</Back>
    </form>;
  } else if (!identity) {
    content = <form className="grid gap-4" aria-busy={pending} onSubmit={signIn}>
      <h2 className="text-2xl font-semibold">Sign in</h2>
      {link?.type === 'invite' && <p>Sign in with the invited account to accept the invitation.</p>}
      <div className="grid gap-1.5">
        <label htmlFor="mobile" className="font-semibold">Mobile number</label>
        <input className={inputClass} id="mobile" name="mobile" type="tel" autoComplete="username"
          inputMode="tel" required maxLength={40} placeholder="+91" aria-describedby="mobile-help" />
        <p id="mobile-help" className="text-sm text-stone-700">India (+91) is the default. Include + and the country code for other numbers.</p>
      </div>
      <Password id="password" label="Password" current />
      <button className={primary} disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
      <button className={secondary} disabled={pending} type="button" onClick={() => show('forgot')}>Forgot password?</button>
      {link && <Back disabled={pending} onClick={leaveLink}>Leave invitation</Back>}
    </form>;
  } else if (view === 'change') {
    content = <form className="grid gap-4" aria-busy={pending} onSubmit={submit(async (form) => {
      await postAuth('/change-password', { currentPassword: form.get('currentPassword'), newPassword: form.get('newPassword') });
      markSignedOut('Password changed. Sign in again on each device.');
    })}>
      <h2 className="text-2xl font-semibold">Change password</h2>
      <Password id="currentPassword" label="Current password" current />
      <Password id="newPassword" label="New password" />
      <p className="text-sm text-stone-700">Use 15–128 characters. Changing your password signs out all devices.</p>
      <button className={primary} disabled={pending}>{pending ? 'Saving…' : 'Change password'}</button>
      <Back disabled={pending} onClick={() => show('')}>{platformActive ? 'Back to my account' : 'Back to workspaces'}</Back>
    </form>;
  } else if (platformActive && platformPath === 'account') {
    content = <div className="grid gap-3">
      <h2 className="text-2xl font-semibold">My account</h2>
      <p>{identity.mobileNumber}</p>
      <button className={secondary} onClick={() => show('change')}>Change password</button>
      <button className={secondary} onClick={() => signOut()}>Sign out</button>
      <button className={secondary} onClick={() => signOut(true)}>Sign out all devices</button>
      <Back onClick={() => goPlatform('more')}>Back to platform administration</Back>
    </div>;
  } else if (platformActive) {
    content = <Suspense fallback={<p role="status">Loading platform administration…</p>}>
      <PlatformWorkspace path={platformPath || 'home'} go={goPlatform} leave={leavePlatform}
        onAccount={() => goPlatform('account')} onSignOut={() => signOut()} onDenied={checkPlatform} canSwitch={organizations.length > 0} />
    </Suspense>;
  } else if (chosenId && selectedFarm) {
    return <Suspense fallback={<main className="fh-shell fh-content"><p role="status">Loading farm workspace…</p></main>}>
      <FarmWorkspace key={chosenId + '/' + selectedFarm.id} organizationId={chosenId} location={selectedFarm}
        go={(route) => goOrganization({id:chosenId}, route)} registerGuard={registerGuard}
        switchWorkspace={switchWorkspace} canSwitchWorkspace={identity.platformAccess || organizations.length > 1}
        onSignedOut={() => markSignedOut('Your session ended. Sign in again to continue.')}
        onAccount={() => show('change')} onSignOut={signOut} mobile={identity.mobileNumber} notice={notice} appError={error} />
    </Suspense>;
  } else if (chosenId) {
    content = <Suspense fallback={<p role="status">Loading organization workspace…</p>}>
      <OrganizationWorkspace key={chosenId} organizationId={chosenId}
        route={selectedRoute} registerGuard={registerGuard}
        go={(route) => goOrganization({id: chosenId}, route)}
        switchWorkspace={switchWorkspace} onSignedOut={() => markSignedOut('Your session ended. Sign in again to continue.')}
        onAccount={() => show('change')} onSignOut={signOut} mobile={identity.mobileNumber} />
    </Suspense>;
  } else {
    content = <div className="grid gap-4">
      {organizations.length ? <>
        <h2 className="text-2xl font-semibold">Choose a workspace</h2>
        <div className="grid gap-2">
          {identity.platformAccess && <button className={inputClass + ' text-left font-semibold text-green-950'}
            disabled={pending} onClick={() => goPlatform('home')}>Platform administration</button>}
          <Suspense fallback={<p role="status">Loading organizations…</p>}>
            <OrganizationSelector choose={goOrganization} />
          </Suspense>
        </div>
      </> : <>
        <h2 className="text-2xl font-semibold">Access pending</h2>
        <p>Your account is signed in. Ask your organization administrator for workspace access.</p>
      </>}
      <div className="flex flex-wrap gap-x-2 border-t border-stone-200 pt-2">
        <button className={secondary} disabled={pending} onClick={() => show('change')}>Change password</button>
        <button className={secondary} disabled={pending} onClick={() => signOut()}>Sign out</button>
        <button className={secondary} disabled={pending} onClick={() => signOut(true)}>Sign out all devices</button>
      </div>
    </div>;
  }

  return <main className="grid min-h-dvh place-items-center bg-green-950 px-4 py-7 font-sans text-stone-950 sm:py-12">
    <section className="w-full max-w-md rounded-3xl bg-stone-50 p-5 shadow-xl sm:p-8">
      <header className="mb-6 flex items-center gap-3 border-b border-stone-200 pb-5">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-green-100 text-green-950"><Sprout size={25} aria-hidden="true" /></span>
        <div><h1 className="text-2xl font-bold tracking-tight">{APP_NAME}</h1><p className="text-sm text-stone-700">{identity ? 'Mobile Farm Operations' : 'Made by a Farmer, For Farmers'}</p></div>
      </header>
      {error && <p className="mb-4 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-red-950" role="alert">{error}</p>}
      {notice && <p className="mb-4 rounded-xl bg-green-100 px-3 py-2 text-green-950" role="status">{notice}</p>}
      {content}
    </section>
  </main>;
}

createRoot(document.getElementById('root')).render(<App />);
