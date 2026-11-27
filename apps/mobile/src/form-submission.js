export function singleSubmission(submit) {
  let pending = false;
  return async (values, another, onSuccess) => {
    if (pending) return;
    pending = true;
    try {
      const result = await submit(values);
      await onSuccess(result, another);
    } finally {
      pending = false;
    }
  };
}

export function resetForAnother(form, retained = {}) {
  form.reset();
  for (const [name, value] of Object.entries(retained)) {
    const field = form.elements.namedItem(name);
    if (field) field.value = value;
  }
  form.querySelector('input:not([type=hidden]):enabled, select:enabled, textarea:enabled')?.focus();
}

// getRandomValues is also available on trusted LAN HTTP origins.
export function newRequestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
