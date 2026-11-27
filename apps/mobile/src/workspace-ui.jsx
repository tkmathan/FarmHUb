import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { shiftCalendarDay } from './workspace-date.js';

export function Button({ variant = 'secondary', busy = false, disabled, type = 'button', children, ...props }) {
  return <button className={'fh-button fh-' + variant} type={type} disabled={disabled || busy}
    aria-busy={busy || undefined} {...props}>{children}{busy && <span aria-hidden="true">…</span>}</button>;
}

export function Card({ children }) {
  return <section className="fh-card">{children}</section>;
}

const actionTones = new Set(['green', 'blue', 'amber', 'purple']);

export function ActionGrid({ label, actions }) {
  if (!actions.length) return null;
  return <ul className="fh-action-grid" aria-label={label}>
    {actions.map(({id, label: actionLabel, Icon, tone, onSelect}) => <li key={id}>
      <button className="fh-action-card" type="button" onClick={onSelect}>
        {Icon && <span className="fh-action-icon" data-tone={actionTones.has(tone) ? tone : 'green'}>
          <Icon size={22} aria-hidden="true" />
        </span>}
        {actionLabel}
      </button>
    </li>)}
  </ul>;
}

export function ChoiceButtons({ label, options, value, onChange }) {
  return <div className="fh-actions" role="group" aria-label={label}>
    {options.map((option) => <Button key={option.value} aria-pressed={option.value === value}
      onClick={() => onChange(option.value)}>{option.label}</Button>)}
  </div>;
}

export function DateNavigation({ value, today, onChange }) {
  return <div className="fh-date-navigation" role="group" aria-label="Date navigation">
    <Field label="Date" type="date" value={value} required
      onChange={(event) => { if (event.target.value) onChange(event.target.value); }} />
    <div className="fh-actions">
      <Button onClick={() => onChange(shiftCalendarDay(value, -1))}>Previous day</Button>
      <Button onClick={() => onChange(today)} disabled={value === today}>Today</Button>
      <Button onClick={() => onChange(shiftCalendarDay(value, 1))}>Next day</Button>
    </div>
  </div>;
}

export function WorkspaceState({ message, retry, loading, error }) {
  return <Card>
    <p role={error ? 'alert' : loading ? 'status' : undefined}>{message}</p>
    {retry && <Button onClick={retry}>Try again</Button>}
  </Card>;
}

export function ResourceState({resource, message}) {
  return <WorkspaceState message={resource.error?.message || message} loading={!resource.error}
    error={Boolean(resource.error)} retry={resource.error && resource.retry} />;
}

export function Pagination({page, setPage, hasMore}) {
  if (page === 1 && !hasMore) return null;
  return <div className="fh-actions">
    <Button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous page</Button>
    <Button disabled={!hasMore} onClick={() => setPage(page + 1)}>Next page</Button>
  </div>;
}

export function Field({ label, help, error, children, ...props }) {
  const id = useId();
  const fieldProps = { ...props, id, 'aria-invalid': error ? true : undefined,
    'aria-describedby': [help && id + '-help', error && id + '-error'].filter(Boolean).join(' ') || undefined };
  return <div className="fh-field">
    <label htmlFor={id}>{label}{props.required && <span aria-hidden="true"> *</span>}</label>
    {children ? React.cloneElement(children, fieldProps) : <input {...fieldProps} />}
    {help && <p id={id + '-help'}>{help}</p>}
    {error && <p id={id + '-error'} role="alert">{error}</p>}
  </div>;
}

export function BottomSheet({ title, onDismiss, children }) {
  const dialog = useRef(null);
  const label = useId();
  useEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    element.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      element.close();
      document.body.style.overflow = previousOverflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return <dialog ref={dialog} className="fh-sheet" aria-labelledby={label}
    onCancel={(event) => { event.preventDefault(); onDismiss(); }}>
    <header><h2 id={label}>{title}</h2><Button aria-label="Close" onClick={onDismiss}><X size={20} aria-hidden="true" /></Button></header>
    {children}
  </dialog>;
}
