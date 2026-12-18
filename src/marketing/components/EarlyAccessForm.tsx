'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { ArrowRight } from './Icons';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Starts registration. A plain GET form to /register, so it works without
 * JavaScript; with JavaScript it validates the address first.
 */
export function EarlyAccessForm() {
  const id = useId();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    const value = email.trim();
    if (!EMAIL_RE.test(value)) {
      e.preventDefault();
      setError(value ? 'Enter a complete email address, like name@company.com.' : 'Enter your email address to continue.');
      inputRef.current?.focus();
    }
  };

  return (
    <form className="wl" action="/register" method="get" onSubmit={onSubmit} noValidate aria-describedby={`${id}-note`}>
      <div className="wl__fields">
        <div className="wl__field wl__field--email">
          <label htmlFor={`${id}-email`}>Work email</label>
          <input
            ref={inputRef}
            id={`${id}-email`}
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            placeholder="name@company.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error) setError('');
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-err` : undefined}
            required
          />
        </div>
        <button type="submit" className="btn btn--primary wl__submit">
          Get Early Access <ArrowRight />
        </button>
      </div>
      {error && (
        <p className="wl__error" id={`${id}-err`} role="alert">
          {error}
        </p>
      )}
      <p className="wl__privacy" id={`${id}-note`}>
        Next you’ll choose a password and confirm your email. Already registered? <a href="/login">Sign in</a>.
      </p>
    </form>
  );
}
