import assert from 'node:assert/strict';
import test from 'node:test';
import { areaInSquareMetreThousandths, editableLandArea, exceedsCropArea, formatLandArea, landAreaPatch } from './land-area.js';

test('summaries round, group thousands, and distinguish unknown, zero and positive values', () => {
  assert.equal(formatLandArea('62200.183', 'acre'), '15.37 acres');
  assert.equal(formatLandArea('1234567.500', 'm2'), '12,34,567.5 square metres');
  assert.equal(formatLandArea('40.469', 'cent'), '1 cent');
  assert.equal(formatLandArea('20000.000', 'hectare'), '2 hectares');
  assert.equal(formatLandArea('92.903', 'ft2'), '1,000 square feet');
  assert.equal(formatLandArea('0.001', 'acre'), '<0.01 acres');
  assert.equal(formatLandArea('0.000', 'acre'), '0 acres');
  assert.equal(formatLandArea(null, 'acre'), 'Unknown');
});

test('unchanged and unit-only edits omit the canonical area field', () => {
  assert.equal(editableLandArea('62200.183', 'acre'), '15.369999948');
  const unchanged = editableLandArea('62200.183', 'acre');
  for (const unit of ['acre','cent','hectare','m2','ft2']) {
    assert.deepEqual({areaUnit:unit, ...landAreaPatch(unchanged, unchanged)}, {areaUnit:unit});
  }
  assert.deepEqual(landAreaPatch('15.38', unchanged), {area:'15.38'});
  assert.deepEqual(landAreaPatch('', unchanged), {area:null});
  assert.deepEqual(landAreaPatch('', editableLandArea(null,'acre')), {});
  assert.deepEqual(landAreaPatch('', undefined), {area:null});
});

test('cultivation warning arithmetic matches canonical database rounding', () => {
  assert.equal(areaInSquareMetreThousandths('1', 'acre'), 4046856n);
  assert.equal(areaInSquareMetreThousandths('1', 'cent'), 40469n);
  assert.equal(areaInSquareMetreThousandths('1', 'hectare'), 10000000n);
  assert.equal(areaInSquareMetreThousandths('0.0005'), 1n);
  assert.equal(areaInSquareMetreThousandths('1', 'ft2'), 93n);
  assert.equal(areaInSquareMetreThousandths('1e3'), null);
});

test('crop warnings count main crop area and check each crop against the field', () => {
  const area = {declared:100n,activeMain:70n,entered:60n};
  assert.equal(exceedsCropArea({...area,intercrop:true}),false);
  assert.equal(exceedsCropArea({...area,intercrop:false}),true);
  assert.equal(exceedsCropArea({...area,entered:101n,intercrop:true}),true);
  assert.equal(exceedsCropArea({...area,previousMain:30n,intercrop:false}),false);
});
