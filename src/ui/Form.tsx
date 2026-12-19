'use client';

import { useId, useState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

export function Field({
  label,
  hint,
  error,
  optional,
  children,
  htmlFor,
  srLabel,
}: {
  label: string;
  /** The label is read out but not shown (when a row title already names the field). */
  srLabel?: boolean;
  hint?: ReactNode;
  error?: string;
  optional?: boolean;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label className={srLabel ? 'sr-only' : 'field__label'} htmlFor={htmlFor}>
        {label} {optional && <span className="field__opt">(optional)</span>}
      </label>
      {children}
      {error ? (
        <p className="field__error" id={htmlFor ? `${htmlFor}-error` : undefined} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="field__hint">{hint}</p>
      ) : null}
    </div>
  );
}

export function SubmitButton({
  children,
  pendingLabel,
  className = 'btn btn--primary',
  disabled,
  name,
  value,
}: {
  children: ReactNode;
  pendingLabel?: string;
  className?: string;
  disabled?: boolean;
  name?: string;
  value?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending || disabled} aria-busy={pending || undefined} name={name} value={value}>
      {pending ? (
        <>
          <span className="spin" aria-hidden="true" /> {pendingLabel ?? children}
        </>
      ) : (
        children
      )}
    </button>
  );
}

/** Scores 0–4 for the strength meter. The server enforces the actual policy. */
export function passwordScore(pw: string): number {
  if (!pw) return 0;
  let s = 0;
  if (pw.length >= 10) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (pw.length >= 14 || /[^A-Za-z0-9]/.test(pw)) s++;
  return s;
}

export function PasswordInput({
  name,
  autoComplete,
  error,
  meter,
  id: idProp,
  describedBy,
}: {
  name: string;
  autoComplete: 'new-password' | 'current-password';
  error?: string;
  meter?: boolean;
  id?: string;
  describedBy?: string;
}) {
  const gen = useId();
  const id = idProp ?? gen;
  const [show, setShow] = useState(false);
  const [value, setValue] = useState('');
  const score = passwordScore(value);
  const labels = ['', 'Weak', 'Fair', 'Good', 'Strong'];
  return (
    <>
      <div className="pw">
        <input
          id={id}
          name={name}
          type={show ? 'text' : 'password'}
          className="input"
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={[error ? `${id}-error` : '', describedBy ?? ''].filter(Boolean).join(' ') || undefined}
          required
        />
        <button type="button" className="pw__toggle" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-controls={id}>
          {show ? 'Hide' : 'Show'}
        </button>
      </div>
      {meter && (
        <div aria-live="polite">
          <div className="meter" data-score={score} aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
          <p className="field__hint" style={{ marginTop: 6 }}>
            {value ? `${labels[score] || 'Weak'}. ` : ''}At least 10 characters with upper- and lower-case letters and a number.
          </p>
        </div>
      )}
    </>
  );
}
