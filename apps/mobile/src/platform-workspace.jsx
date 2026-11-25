import React, { useEffect, useRef, useState } from 'react';
import { platformRequest } from './auth-api.js';

const field = 'min-h-12 w-full rounded-lg border border-stone-400 bg-white px-3 py-2 text-stone-950';
const button = 'min-h-11 rounded-lg border border-green-800 px-3 py-2 font-semibold text-green-950 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-900';
const primary = button + ' bg-green-900 text-white';
const card = 'min-w-0 rounded-xl border border-stone-200 bg-white p-4';
const emptyFilters = Object.freeze({});
const lifecycle = ['pending','active','suspended','archived'];
const sectionLabels = { organizations:'Organizations', users:'Users', invitations:'Invitations', audit:'Security audit' };
const events = [
  'login_succeeded','login_failed','logout','session_revoked','password_changed','invitation_issued',
  'invitation_accepted','invitation_revoked','security_operation_rejected','password_reset_issued',
  'password_reset_completed','password_reset_revoked','account_disabled','platform_admin_granted',
  'platform_admin_revoked','organization_created','organization_updated','organization_suspended',
  'organization_reactivated','account_reactivated','platform_recovery_authorized',
];
const human = (value) => String(value ?? '').replaceAll('_',' ');
const timestamp = (value) => value ? new Date(value).toLocaleString('en-IN') : '—';

function Input({ name, label, value, type='text', required=false, maxLength, placeholder }) {
  return <label className="grid min-w-0 gap-1 font-medium">{label}
    <input className={field} name={name} type={type} defaultValue={value ?? ''} required={required}
      maxLength={maxLength} placeholder={placeholder} />
  </label>;
}

function Select({ name, label, options, value='', optional=false }) {
  return <label className="grid min-w-0 gap-1 font-medium">{label}
    <select className={field} name={name} defaultValue={value}>
      {optional && <option value="">All</option>}
      {options.map(item=><option key={item} value={item}>{human(item)}</option>)}
    </select>
  </label>;
}

function Confirm({ name='confirmed', children }) {
  return <label className="flex min-h-11 items-center gap-3">
    <input name={name} className="size-5 shrink-0 accent-green-900" type="checkbox" required />
    <span>{children}</span>
  </label>;
}

function ProfileForm({ record, run, pending, requestId }) {
  function submit(event){
    event.preventDefault();
    const fields=Object.fromEntries(new FormData(event.currentTarget));
    fields.email=fields.email.trim()||null;
    if(!record) fields.requestId=requestId.current;
    run(record ? '/organizations/'+record.id : '/organizations',record?'PATCH':'POST',fields);
  }
  return <form className={card+' grid gap-3'} onSubmit={submit}>
    <Input name="name" label="Organization name" value={record?.name} maxLength={160} required />
    <Select name="type" label="Organization type" value={record?.organization_type??'individual'} options={['individual','company']} />
    <div className="grid grid-cols-2 gap-2">
      <Input name="country" label="Country code" value={record?.country_code??'IN'} maxLength={2} required />
      <Input name="currency" label="Currency" value={record?.default_currency??'INR'} maxLength={3} required />
    </div>
    <Input name="email" type="email" label="Contact email (optional)" value={record?.contact_email} maxLength={254} />
    {!record && <Input name="mobile" type="tel" label="Intended owner mobile number" maxLength={40} required />}
    <button className={primary} disabled={pending}>{record?'Save profile':'Create and generate invitation'}</button>
  </form>;
}

function ActionForm({ title, pending, onSubmit, children, buttonLabel=title }) {
  return <form className={card+' grid gap-2'} onSubmit={event=>{
    event.preventDefault();onSubmit(new FormData(event.currentTarget));
  }}>
    <h3 className="font-semibold">{title}</h3>
    {children}
    <button className={button} disabled={pending}>{buttonLabel}</button>
  </form>;
}

function Invitation({ item, go, run, pending }) {
  return <article className={card+' grid gap-2'}>
    <h3 className="font-semibold">{item.intended_mobile_number} · {human(item.kind)}</h3>
    <p className="capitalize">{item.status}</p>
    <p className="text-sm">Issued {timestamp(item.created_at)} · Expires {timestamp(item.expires_at)}</p>
    {item.organization_id && <button className={button} onClick={()=>go('organizations/'+item.organization_id)}>
      {item.kind==='owner_onboarding'&&['expired','revoked'].includes(item.status)?'Open organization to replace':'View organization'}
    </button>}
    {item.status==='pending' && <ActionForm title="Revoke invitation" pending={pending}
      onSubmit={()=>run('/invitations/'+item.id+'/revoke','POST',{confirmed:true})}>
      <Confirm>Revoke this invitation link</Confirm>
    </ActionForm>}
  </article>;
}

function Organization({ item, run, pending, go }) {
  return <div className="grid gap-3">
    <button className={button+' justify-self-start'} onClick={()=>go('organizations')}>Back to organizations</button>
    <h2 className="text-2xl font-semibold break-words">{item.name}</h2>
    <div className={card+' grid gap-1'}>
      <p className="capitalize">{item.status}</p>
      <p>{item.owner ? 'Owner: '+item.owner.mobile_number+' · '+item.owner.status:'No owner yet'}</p>
      <p>{item.farms} farms · {item.members} active organization members</p>
      <p className="text-sm">Created {timestamp(item.created_at)}</p>
    </div>
    {item.status!=='archived' && <ProfileForm key={item.updated_at} record={item} run={run} pending={pending} />}
    {item.status==='pending' && <ActionForm title="Replace owner invitation" pending={pending}
      onSubmit={form=>run('/organizations/'+item.id+'/owner-invitation','POST',{mobile:form.get('mobile'),confirmed:true})}>
      <Input name="mobile" type="tel" label="Intended owner mobile number" maxLength={40} required />
      <Confirm>Invalidate the previous outstanding invitation</Confirm>
    </ActionForm>}
    {item.status==='active' && <ActionForm title="Suspend organization" pending={pending}
      onSubmit={form=>run('/organizations/'+item.id+'/suspend','POST',{reason:form.get('reason'),confirmed:true})}>
      <Input name="reason" label="Reason for suspension" maxLength={240} required />
      <Confirm>Block this organization’s tenant access</Confirm>
    </ActionForm>}
    {item.status==='suspended' && <ActionForm title="Reactivate organization" pending={pending}
      onSubmit={()=>run('/organizations/'+item.id+'/reactivate','POST',{confirmed:true})}>
      <Confirm>Restore access for eligible memberships</Confirm>
    </ActionForm>}
    <h3 className="text-lg font-semibold">Recent invitations</h3>
    {!item.invitations.length && <p>No invitations yet.</p>}
    {item.invitations.map(invite=><Invitation key={invite.id} item={invite} go={go} run={run} pending={pending} />)}
  </div>;
}

function User({ item, go, run, pending }) {
  return <div className="grid gap-3">
    <button className={button+' justify-self-start'} onClick={()=>go('users')}>Back to users</button>
    <h2 className="text-2xl font-semibold">{item.mobile_number}</h2>
    <div className={card+' grid gap-1'}>
      <p className="capitalize">{item.status}</p>
      <p>{item.platform_access?'Platform administrator':item.platform_assignment?'Revoked platform assignment':item.organization_owner?'Organization owner':'User account'}</p>
      <p className="text-sm">Registered {timestamp(item.created_at)}</p>
      <h3 className="mt-2 font-semibold">Organization memberships</h3>
      {!item.memberships.length && <p>No organization memberships.</p>}
      {item.memberships.map(m=><p key={m.id} className="break-words">{m.name} · {m.status} membership · {m.organization_status}</p>)}
    </div>
    {!item.platform_assignment && !item.organization_owner && <ActionForm
      title={item.status==='active'?'Deactivate account':'Reactivate account'} pending={pending}
      onSubmit={()=>run('/users/'+item.id+(item.status==='active'?'/deactivate':'/reactivate'),'POST',{confirmed:true})}>
      <Confirm>{item.status==='active'?'Revoke all sessions and deactivate memberships':'Restore sign-in. Membership access stays inactive.'}</Confirm>
    </ActionForm>}
    {!item.platform_assignment && item.status==='active' && <ActionForm title="Password recovery" buttonLabel="Generate recovery link" pending={pending}
      onSubmit={form=>run('/users/'+item.id+'/password-recovery','POST',
        {reason:form.get('reason'),reference:form.get('reference'),confirmed:true,verified:true})}>
      <p className="text-sm">Verify identity through a trusted channel and record the verification separately.</p>
      <Input name="reason" label="Recovery reason" maxLength={240} required />
      <Input name="reference" label="Verification reference" maxLength={80} required />
      <Confirm name="verified">I completed the identity verification</Confirm>
      <Confirm>Revoke outstanding reset links and generate a new one</Confirm>
    </ActionForm>}
  </div>;
}

function Filters({ section, onSubmit }) {
  return <form className={card+' grid grid-cols-1 gap-2 sm:grid-cols-2'} onSubmit={event=>{
    event.preventDefault();onSubmit(Object.fromEntries(new FormData(event.currentTarget)));
  }}>
    {['organizations','users'].includes(section) && <Input name="search" label={section==='users'?'Search mobile numbers':'Search names'} maxLength={100} />}
    {section==='organizations' && <Select name="status" label="Organization status" options={lifecycle} optional />}
    {section==='users' && <Select name="status" label="Account status" options={['active','disabled']} optional />}
    {section==='invitations' && <Select name="status" label="Invitation status" options={['pending','accepted','revoked','expired']} optional />}
    {['invitations','audit'].includes(section) && <Input name="organizationId" label="Organization ID (optional)" maxLength={36} />}
    {section==='audit' && <>
      <Input name="userId" label="User ID (optional)" maxLength={36} />
      <Select name="event" label="Event" options={events} optional />
      <Input name="from" type="date" label="From (UTC)" />
      <Input name="to" type="date" label="Before (UTC)" />
    </>}
    <button className={button}>Apply filters</button>
  </form>;
}

function OneTimeLink({ link }) {
  const [message,setMessage]=useState('');
  const input=useRef(null);
  async function copy() {
    try { await navigator.clipboard.writeText(link); setMessage('Link copied.'); }
    catch { input.current.select(); setMessage('The link is selected. Copy it from the field.'); }
  }
  async function share(){
    try { await navigator.share({url:link}); }
    catch (error) { if (error.name!=='AbortError') await copy(); }
  }
  return <div className={card+' grid gap-2'} role="region" aria-label="One-time link">
    <label className="grid gap-1 font-semibold">One-time link
      <input className={field} ref={input} readOnly value={link} />
    </label>
    <p className="text-sm">Share privately. This link is shown only here.</p>
    <div className="flex flex-wrap gap-2">
      <button className={button} onClick={copy}>Copy link</button>
      {navigator.share && <button className={button} onClick={share}>Share link</button>}
    </div>
    {message && <p role="status">{message}</p>}
  </div>;
}

export default function PlatformWorkspace({ path, go, leave, onAccount, onSignOut, onDenied, canSwitch }) {
  const [section,id]=path.split('/');
  const list=Boolean(sectionLabels[section]&&!id);
  const endpoint=section==='home'?'/overview'
    : section==='audit'?'/audit-events'
    : list?'/'+section
    : id&&id!=='new'&&['organizations','users'].includes(section)?'/'+section+'/'+id:null;
  const [revision,setRevision]=useState(0);
  const [criteria,setCriteria]=useState(null);
  const page=criteria?.path===path?criteria.page:1;
  const filters=criteria?.path===path?criteria.filters:emptyFilters;
  const setPage=next=>setCriteria({path, page:next, filters});
  const [payload,setPayload]=useState(null);
  const [loading,setLoading]=useState(false);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [link,setLink]=useState(null);
  const busy=useRef(false);
  const requestId=useRef(null);
  if (section==='organizations' && id==='new' && requestId.current===null) requestId.current=crypto.randomUUID();

  useEffect(()=>{
    setError('');setNotice('');setPayload(null);setLink(previous=>previous?.path===path?previous:null);
    if (id!=='new') requestId.current=null;
  },[path]);

  useEffect(()=>{
    if(!endpoint)return;
    let current=true;
    const search=new URLSearchParams();
    if(list){
      search.set('page',String(page));
      for(const [key,value] of Object.entries(filters)) if(value)search.set(key,value);
    }
    setLoading(true);
    platformRequest(endpoint+(search.size?'?'+search:'')).then(result=>{
      if(current)setPayload({endpoint,result});
    }).catch(err=>{
      if(current){
        setError(err.message);
        if(err.code==='FORBIDDEN'||err.code==='SIGN_IN_REQUIRED')void onDenied();
      }
    }).finally(()=>{if(current)setLoading(false);});
    return ()=>{current=false;};
  },[endpoint,list,page,filters,revision]);

  const data=payload?.endpoint===endpoint?payload.result:null;
  function navigate(next){setLink(null);go(next);}
  async function run(url,method,body){
    if(busy.current)return;
    busy.current=true;setPending(true);setError('');setNotice('');setLink(null);
    try {
      const result=await platformRequest(url,method,body);
      if(result.link)setLink({url:result.link,path:url==='/organizations'&&method==='POST'?'organizations/'+result.id:path});
      if(url==='/organizations'&&method==='POST')go('organizations/'+result.id);
      else {setNotice('Changes saved.');setRevision(value=>value+1);}
    } catch(err) {
      setError(err.message);
      if(err.code==='FORBIDDEN'||err.code==='SIGN_IN_REQUIRED')void onDenied();
    } finally {busy.current=false;setPending(false);}
  }

  let content;
  if(section==='home') content=<>
    <h2 className="text-2xl font-semibold">Platform overview</h2>
    {data&&<dl className="grid grid-cols-2 gap-2">
      {[
        ['totalOrganizations','Total organizations'],['activeOrganizations','Active organizations'],
        ['pendingOrganizations','Pending organizations'],['suspendedOrganizations','Suspended organizations'],
        ['activeFarms','Active farms'],['registeredUsers','Registered users'],['pendingInvitations','Pending invitations'],
      ].map(([key,label])=><div className={card} key={key}><dt className="text-sm">{label}</dt><dd className="text-2xl font-semibold">{data[key]}</dd></div>)}
    </dl>}
  </>;
  if(list) content=<>
    <h2 className="text-2xl font-semibold">{sectionLabels[section]}</h2>
    {section==='organizations'&&<button className={primary} onClick={()=>navigate('organizations/new')}>Create organization</button>}
    <Filters key={section} section={section} onSubmit={value=>setCriteria({path,page:1,filters:value})} />
    {data&&!data.items.length&&<p>No matching records.</p>}
    {data?.items.map(item=>{
      if(section==='invitations')return <Invitation key={item.id} item={item} go={navigate} run={run} pending={pending} />;
      if(section==='audit')return <article className={card+' grid gap-1 break-words text-sm'} key={item.id}>
        <h3 className="font-semibold capitalize">{human(item.event_type)}</h3><p>{timestamp(item.occurred_at)}</p>
        {item.actor_user_id&&<p>Actor {item.actor_user_id}</p>}
        {item.subject_user_id&&<p>Subject {item.subject_user_id}</p>}
        {item.organization_id&&<p>Organization {item.organization_id}</p>}
        {item.reason&&<p>{item.reason}</p>}
      </article>;
      return <button className={card+' min-h-12 text-left hover:border-green-900 focus-visible:outline-2'} key={item.id}
        onClick={()=>navigate(section+'/'+item.id)}>
        <span className="block break-words font-semibold">{item.name??item.mobile_number}</span>
        <span className="capitalize">{item.status}{item.platform_access?' · Platform administrator':''}</span>
      </button>;
    })}
    {data && (page>1||data.hasMore) && <nav aria-label="Pagination" className="flex items-center justify-between gap-2">
      <button className={button} disabled={page===1||loading} onClick={()=>setPage(page-1)}>Previous</button>
      <span>Page {page}</span>
      <button className={button} disabled={!data.hasMore||loading} onClick={()=>setPage(page+1)}>Next</button>
    </nav>}
  </>;
  if(section==='organizations'&&id==='new')content=<>
    <button className={button+' justify-self-start'} onClick={()=>navigate('organizations')}>Back to organizations</button>
    <h2 className="text-2xl font-semibold">Create organization</h2>
    <ProfileForm run={run} pending={pending} requestId={requestId}/>
  </>;
  if(section==='organizations'&&id&&id!=='new'&&data)content=<Organization item={data} run={run} pending={pending} go={navigate} />;
  if(section==='users'&&id&&data)content=<User item={data} run={run} pending={pending} go={navigate}/>;
  if(section==='more')content=<>
    <h2 className="text-2xl font-semibold">More</h2>
    <button className={button} onClick={()=>navigate('invitations')}>Invitations</button>
    <button className={button} onClick={()=>navigate('recovery')}>Password recovery</button>
    <button className={button} onClick={()=>navigate('audit')}>Security audit</button>
    <button className={button} onClick={onAccount}>My account</button>
    <button className={button} onClick={onSignOut}>Sign out</button>
  </>;
  if(section==='recovery')content=<>
    <h2 className="text-2xl font-semibold">Password recovery</h2>
    <p>Find the person in Users, confirm their identity privately, and use their profile to generate a recovery link.</p>
    <button className={button} onClick={()=>navigate('users')}>Find user</button>
  </>;
  const navSection=['home','organizations','users'].includes(section)?section:'more';
  return <div className="grid gap-3">
    <nav aria-label="Platform navigation" className="grid grid-cols-4 gap-1">
      {[['home','Home'],['organizations','Organizations'],['users','Users'],['more','More']].map(([destination,label])=>
        <button key={destination} className={(navSection===destination?primary:button)+' px-1 text-[0.72rem] sm:text-sm'}
          aria-current={navSection===destination?'page':undefined} onClick={()=>navigate(destination)}>{label}</button>)}
    </nav>
    {canSwitch&&<button className={button+' justify-self-start'} onClick={leave}>Switch workspace</button>}
    {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-red-950">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {link?.path===path&&<OneTimeLink key={link.url} link={link.url}/>}
    {loading&&<p role="status">Loading…</p>}
    {content??(!loading&&!error&&<p>Choose a platform section.</p>)}
  </div>;
}
