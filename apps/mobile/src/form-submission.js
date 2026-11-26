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
