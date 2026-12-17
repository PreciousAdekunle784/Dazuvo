import { useId, useRef, useState, type FormEvent } from 'react';
import { waitlistEndpoint } from '../config/brand';
import { ArrowRight, Check } from './Icons';

type State = 'idle' | 'submitting' | 'success' | 'preview' | 'error';

const roles = [
  'Business owner or founder',
  'In-house marketer',
  'Agency',
  'Freelancer',
  'Growth or performance team',
  'Enterprise marketing',
  'Other',
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function WaitlistForm() {
  const id = useId();
  const [state, setState] = useState<State>('idle');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const value = email.trim();
    if (!EMAIL_RE.test(value)) {
      setError(value ? 'Enter a complete email address, like name@company.com.' : 'Enter your email address to join.');
      inputRef.current?.focus();
      return;
    }
    setError('');

    // No backend configured: be explicit instead of pretending it worked.
    if (!waitlistEndpoint) {
      setState('preview');
      requestAnimationFrame(() => statusRef.current?.focus());
      return;
    }

    setState('submitting');
    try {
      const res = await fetch(waitlistEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email: value, role }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setState('success');
    } catch {
      setState('error');
    }
    requestAnimationFrame(() => statusRef.current?.focus());
  };

  if (state === 'success' || state === 'preview') {
    return (
      <div className={`wl wl--done ${state === 'preview' ? 'wl--preview' : ''}`} ref={statusRef} tabIndex={-1} role="status">
        <span className="wl__badge">{state === 'success' ? <Check /> : '!'}</span>
        {state === 'success' ? (
          <>
            <p className="wl__title">You’re on the early-access list.</p>
            <p className="wl__text">
              We’ll email <strong>{email.trim()}</strong> when your invitation is ready.
            </p>
          </>
        ) : (
          <>
            <p className="wl__title">Sign-ups aren’t connected yet.</p>
            <p className="wl__text">
              This preview build has no waitlist service configured, so <strong>{email.trim()}</strong> was not sent or stored.
            </p>
          </>
        )}
        <button type="button" className="wl__again" onClick={() => setState('idle')}>
          {state === 'success' ? 'Use a different email' : 'Back to the form'}
        </button>
      </div>
    );
  }

  return (
    <form className="wl" onSubmit={onSubmit} noValidate aria-describedby={`${id}-privacy`}>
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
        <div className="wl__field">
          <label htmlFor={`${id}-role`}>
            I am a… <span className="wl__opt">(optional)</span>
          </label>
          <select id={`${id}-role`} name="role" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">Choose one</option>
            {roles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn btn--primary wl__submit" disabled={state === 'submitting'}>
          {state === 'submitting' ? (
            <>
              <span className="wl__spin" aria-hidden="true" /> Joining…
            </>
          ) : (
            <>
              Get Early Access <ArrowRight />
            </>
          )}
        </button>
      </div>
      {error && (
        <p className="wl__error" id={`${id}-err`} role="alert">
          {error}
        </p>
      )}
      {state === 'error' && (
        <p className="wl__error" role="alert">
          We couldn’t add you just now. Check your connection and try again.
        </p>
      )}
      <p className="wl__privacy" id={`${id}-privacy`}>
        We’ll only use your email to contact you about DAZUVO early access.
        {!waitlistEndpoint && <span className="wl__dev"> Preview build: sign-ups are not stored yet.</span>}
      </p>
    </form>
  );
}
