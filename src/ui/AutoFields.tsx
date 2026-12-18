'use client';

import { useFormErrors } from './AutosaveForm';

export function TextField({
  name,
  label,
  value,
  hint,
  optional = true,
  area,
  rows = 4,
  placeholder,
  max,
  required,
  idPrefix = '',
}: {
  name: string;
  label: string;
  value: string | null | undefined;
  hint?: string;
  optional?: boolean;
  area?: boolean;
  rows?: number;
  placeholder?: string;
  max: number;
  required?: boolean;
  idPrefix?: string;
}) {
  const errors = useFormErrors();
  const err = errors[name];
  const id = `${idPrefix}${name}`;
  const common = {
    id,
    name,
    defaultValue: value ?? '',
    placeholder,
    maxLength: max,
    'aria-invalid': err ? true : undefined,
    'aria-describedby': err ? `${id}-error` : undefined,
    required,
  } as const;
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label} {optional && <span className="field__opt">(optional)</span>}
      </label>
      {area ? <textarea className="textarea" rows={rows} {...common} /> : <input className="input" {...common} />}
      {err ? (
        <p className="field__error" id={`${id}-error`} role="alert">
          {err}
        </p>
      ) : hint ? (
        <p className="field__hint">{hint}</p>
      ) : null}
    </div>
  );
}

export function SelectField({ name, label, value, options, idPrefix = '', optional = true }: { name: string; label: string; value: string | null | undefined; options: string[] | { value: string; label: string }[]; idPrefix?: string; optional?: boolean }) {
  const opts = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  const id = `${idPrefix}${name}`;
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label} {optional && <span className="field__opt">(optional)</span>}
      </label>
      <select id={id} name={name} className="select" defaultValue={value ?? ''}>
        {optional && <option value="">Choose one</option>}
        {opts.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
        {value && !opts.some((o) => o.value === value) && <option value={value}>{value}</option>}
      </select>
    </div>
  );
}

export function FieldError({ name }: { name: string }) {
  const errors = useFormErrors();
  return errors[name] ? (
    <p className="field__error" role="alert">
      {errors[name]}
    </p>
  ) : null;
}
