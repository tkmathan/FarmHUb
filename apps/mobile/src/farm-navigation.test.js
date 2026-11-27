import assert from 'node:assert/strict';
import test from 'node:test';
import { availableFeatures, farmCapabilities, farmLocation, farmModules, farmPath, farmTabs } from './farm-navigation.js';
import { resetForAnother, singleSubmission } from './form-submission.js';
import { shiftCalendarDay } from './workspace-date.js';

test('day navigation crosses month, leap day and year boundaries', () => {
  assert.equal(shiftCalendarDay('2024-03-01', -1), '2024-02-29');
  assert.equal(shiftCalendarDay('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftCalendarDay('2026-11-01', 1), '2026-11-02');
});

test('farm routes retain their context and switching uses Home', () => {
  assert.deepEqual(farmTabs, ['home', 'operations', 'records', 'more']);
  assert.deepEqual(farmLocation(farmPath('second').split('/')), {id:'second', page:'home'});
  assert.deepEqual(farmLocation(['farm','first','records']), {id:'first', page:'records'});
  assert.deepEqual(farmLocation(['edit-farm','first']), {id:'first', page:'edit'});
  assert.deepEqual(farmLocation(['farm','first','operation','fixture']), {id:'first', page:'operation', moduleId:'fixture'});
  assert.equal(farmLocation(['farm','first','unauthorized']).page,'unavailable');
  assert.equal(farmLocation(['settings']), null);
});

test('capabilities derive from grants and owners cannot edit an archived farm', () => {
  const viewer = {isOwner:false, permissions:['farm.profile.read'], role:'Administrator'};
  const active = farmCapabilities(viewer, {status:'active'});
  assert.equal(active.edit, false);
  assert.equal(active.administer, false);
  assert.equal(active.lifecycle, false);
  assert.equal(farmCapabilities({...viewer, permissions:['organization.profile.update']}, {status:'active'}).administer,true);
  const owner = {isOwner:true, permissions:[]};
  assert.equal(farmCapabilities(owner, {status:'active'}).edit,true);
  assert.equal(farmCapabilities(owner, {status:'archived'}).edit,false);
  assert.equal(farmCapabilities(owner, {status:'archived'}).lifecycle,true);
});

test('the registry only exposes shipped and authorized features', () => {
  const visible = {id:'fixture', implemented:true, permissions:['farm.profile.read'], Destination:()=>null,
    Dashboard:()=>null, Records:()=>null, actions:[{id:'read', permissions:['farm.profile.read']},
      {id:'edit', permissions:['farm.profile.update']}]};
  const can = (code) => code === 'farm.profile.read';
  assert.deepEqual(availableFeatures([visible,{...visible,implemented:false}],can).actions.map(({id})=>id),['read']);
  assert.equal(availableFeatures([visible],can,{archived:true}).actions.length,0);
  const empty = availableFeatures(farmModules,can);
  assert.deepEqual(empty,{modules:[],masters:[],dashboard:[],records:[],actions:[]});
});

test('field masters stay out of daily entry actions', () => {
  const fieldId = '10000000-0000-4000-8000-000000000001';
  assert.deepEqual(farmLocation(['farm','first','masters']), {id:'first', page:'masters'});
  assert.deepEqual(farmLocation(['farm','first','masters','fields']), {id:'first', page:'masters', moduleId:'fields'});
  const detail = {id:'first', page:'masters', moduleId:'fields', subpage:'edit', fieldId};
  assert.deepEqual(farmLocation(farmPath('first', 'masters/fields/edit/' + fieldId).split('/')), detail);
  assert.deepEqual(farmLocation(farmPath('first', 'operation/fields/edit/' + fieldId).split('/')), detail);
  assert.equal(farmLocation(['farm','first','masters','fields','detail','invalid']).page, 'unavailable');
  const create = (code) => code === 'field.create';
  const read = (code) => code === 'field.read';
  const entry = availableFeatures(farmModules, create);
  assert.equal(entry.modules.length, 0);
  assert.equal(entry.actions.length, 0);
  assert.deepEqual(entry.masters.map(({id}) => id), ['fields']);
  assert.equal(availableFeatures(farmModules, create, {archived:true}).masters.length, 0);
  const historical = availableFeatures(farmModules, read, {archived:true});
  assert.equal(historical.masters[0].id, 'fields');
  assert.equal(historical.dashboard[0].id, 'fields');
  assert.equal(availableFeatures(farmModules, read).actions.length, 0);
});

test('crop entry is a master action, with active and previous records in their existing tabs', () => {
  const id = '10000000-0000-4000-8000-000000000001';
  assert.equal(farmLocation(['farm','first','masters','crops']).page, 'unavailable');
  const entry = {id:'first',page:'masters',moduleId:'crop-masters',subpage:'add'};
  assert.deepEqual(farmLocation(['farm','first','masters','crop-masters','add']),entry);
  assert.deepEqual(farmLocation(['farm','first','operation','cultivation','add']),entry);
  assert.deepEqual(farmLocation(['farm','first','masters','crop-masters','edit',id]),
    {id:'first',page:'masters',moduleId:'crop-masters',subpage:'edit',fieldId:id});
  assert.equal(farmLocation(['farm','first','masters','crop-masters','detail','invalid']).page,'unavailable');
  assert.equal(farmLocation(['farm','first','records','cultivation','detail',id]).fieldId, id);
  assert.equal(farmLocation(['farm','first','records','cultivation','add']).page, 'unavailable');
  const grants = new Set(['crop.read','crop.create','cultivation.create','cultivation.read']);
  const visible = availableFeatures(farmModules, (code) => grants.has(code));
  assert.deepEqual(visible.masters.map(({id}) => id), ['crop-masters']);
  assert.deepEqual(visible.modules.map(({id}) => id), ['cultivation']);
  assert.equal(visible.modules[0].label, 'Crops');
  assert.deepEqual(visible.records.map(({id}) => id), ['cultivation']);
  assert.equal(visible.actions.length, 0);
  assert.equal(availableFeatures(farmModules,(code) => grants.has(code),{archived:true}).masters.length, 0);
  assert.equal(availableFeatures(farmModules,(code) => code === 'crop.create').actions.length,0);
  assert.equal(availableFeatures(farmModules,(code) => code === 'crop.read').masters[0].id,'crop-masters');
  assert.deepEqual(availableFeatures(farmModules,(code) => code === 'crop.read').masters[0].formPermissions.edit,
    ['crop.read','crop.update']);
  assert.equal(availableFeatures(farmModules,(code) => code === 'cultivation.create').masters[0].id,'crop-masters');
});

test('submission prevents concurrent duplicates and repeats only after a successful save', async () => {
  let finish;
  let sends = 0;
  const observed = [];
  const submit = singleSubmission(() => {
    sends++;
    return new Promise((resolve) => { finish = resolve; });
  });
  const first = submit({}, true, (...result) => observed.push(result));
  await submit({}, false, () => assert.fail('duplicate submitted'));
  assert.deepEqual(observed,[]);
  finish({id:'first'});
  await first;
  assert.equal(sends,1);
  assert.deepEqual(observed,[[{id:'first'},true]]);
  const fail = singleSubmission(() => Promise.reject(new Error('network')));
  await assert.rejects(fail({},true,()=>assert.fail('failed submissions must preserve values')), /network/);
});

test('repeat form resets record data and applies only explicit context defaults', () => {
  const field = {value:'old'};
  const record = {value:'private record value'};
  let focused = false;
  const form = {
    reset: () => {field.value = ''; record.value = '';},
    elements:{namedItem:(name) => name === 'context' ? field : record},
    querySelector: () => ({focus: () => {focused = true;}}),
  };
  resetForAnother(form,{context:'farm'});
  assert.equal(field.value,'farm');
  assert.equal(record.value,'');
  assert.equal(focused,true);
});
