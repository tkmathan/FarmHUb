import React, { useEffect, useId, useRef, useState } from 'react';
import { Button } from './workspace-ui.jsx';
import { resetForAnother, singleSubmission } from './form-submission.js';

const snapshot = (form) => JSON.stringify([...new FormData(form)]);

export default function FormPage({ title, label = 'Save', onCancel, registerGuard, submit, onSaved,
  onAnother, safeDefaults, heading: Heading = 'h1', children }) {
  const titleId = useId();
  const form = useRef(null);
  const initial = useRef('');
  const completed = useRef(false);
  const busy = useRef(false);
  const feedback = useRef(null);
  const repeatReset = useRef(false);
  const latestSubmit = useRef(submit);
  latestSubmit.current = submit;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [run] = useState(() => singleSubmission((values) => latestSubmit.current(values)));

  useEffect(() => {
    const element = form.current;
    initial.current = snapshot(element);
    const changed = () => !completed.current && snapshot(element) !== initial.current;
    const guard = () => !busy.current && (!changed() || window.confirm('Discard unsaved changes?'));
    const release = registerGuard?.(guard);
    const beforeUnload = (event) => {
      if (!busy.current && !changed()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      release?.();
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [registerGuard]);

  useEffect(() => { if (error) feedback.current?.focus(); }, [error]);
  useEffect(() => {
    if (pending || !repeatReset.current) return;
    repeatReset.current = false;
    resetForAnother(form.current, safeDefaults);
    initial.current = snapshot(form.current);
    completed.current = false;
  }, [pending, safeDefaults]);

  async function save(event) {
    event.preventDefault();
    if (busy.current) return;
    const element = event.currentTarget;
    const values = new FormData(element);
    const another = event.nativeEvent.submitter?.value === 'another';
    setPending(true);
    setError('');
    setNotice('');
    busy.current = true;
    try {
      await run(values, another, async (result, repeat) => {
        completed.current = true;
        busy.current = false;
        if (repeat && onAnother) {
          const repeatNotice = onAnother(result);
          repeatReset.current = true;
          setNotice(repeatNotice || 'Saved. Ready for another entry.');
        } else {
          onSaved(result);
        }
      });
    } catch (failure) {
      setError(failure.message || 'Could not save. Try again.');
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return <section className="fh-form-page" aria-labelledby={titleId}>
    <Button onClick={onCancel} disabled={pending}>Back</Button>
    <Heading className="fh-form-title" id={titleId}>{title}</Heading>
    <form ref={form} onSubmit={save} aria-busy={pending}>
      {error && <p className="fh-error" tabIndex={-1} ref={feedback} role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <fieldset disabled={pending}>{children}</fieldset>
      <div className="fh-form-actions">
        <Button type="submit" variant="primary" busy={pending}>{label}</Button>
        {onAnother && <Button type="submit" value="another" disabled={pending}>Save and add another</Button>}
        <Button onClick={onCancel} disabled={pending}>Cancel</Button>
      </div>
    </form>
  </section>;
}
