// Exact conversion factors in billionths of a square metre.
export const areaUnits = [
  ['acre', 'Acres', 4046856422400n],
  ['cent', 'Cents', 40468564224n],
  ['hectare', 'Hectares', 10000000000000n],
  ['m2', 'Square metres', 1000000000n],
  ['ft2', 'Square feet', 92903040n],
];

function convert(areaM2, unit, places) {
  const [whole, decimal = ''] = areaM2.split('.');
  const [, label, factor] = areaUnits.find(([key]) => key === unit);
  const value = BigInt(whole + decimal);
  const divisor = factor * 10n ** BigInt(decimal.length);
  const scaled = value * 10n ** BigInt(9 + places);
  const rounded = (scaled + divisor / 2n) / divisor;
  const digits = rounded.toString().padStart(places + 1, '0');
  const fraction = digits.slice(-places).replace(/0+$/, '');
  return {whole: digits.slice(0, -places), fraction, label: label.toLowerCase(), tiny: value > 0n && rounded === 0n};
}

export function formatLandArea(areaM2, unit) {
  if (areaM2 == null) return 'Unknown';
  const {whole, fraction, label, tiny} = convert(areaM2, unit, 2);
  const amount = tiny ? '<0.01' : BigInt(whole).toLocaleString('en-IN') + (fraction ? '.' + fraction : '');
  const displayLabel = amount === '1' ? label.replace(/feet$/, 'foot').replace(/s$/, '') : label;
  return amount + ' ' + displayLabel;
}

export function editableLandArea(areaM2, unit) {
  if (areaM2 == null) return '';
  const {whole, fraction} = convert(areaM2, unit, 9);
  return whole + (fraction ? '.' + fraction : '');
}

// Omit the area field for an unchanged edit, including a unit-only change.
export function landAreaPatch(value, originalValue) {
  return value === originalValue ? {} : {area: value || null};
}

export function areaInSquareMetreThousandths(value, unit = 'm2') {
  if (typeof value !== 'string' || !/^\d+(?:\.\d{1,9})?$/.test(value)) return null;
  const factor = areaUnits.find(([key]) => key === unit)?.[2];
  if (!factor) return null;
  const [whole, decimal = ''] = value.split('.');
  const divisor = 10n ** BigInt(6 + decimal.length);
  return (BigInt(whole + decimal) * factor + divisor / 2n) / divisor;
}

export function exceedsCropArea({declared,activeMain,previousMain = 0n,entered,intercrop}) {
  return declared != null && activeMain != null && entered > 0n &&
    (entered > declared || activeMain - previousMain + (intercrop ? 0n : entered) > declared);
}
