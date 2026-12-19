'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { describeCountdown, formatCountdown, limitCopy, share, USAGE_EVENTS, type LimitNotice, type UsageSnapshot } from '@/lib/usage';
import { IconClose } from '@/ui/Icons';
import { usageStatusAction } from './actions';

/**
 * The AI allowance on the dashboard: a quiet meter in the composer, and the
 * pop-up shown when the server refuses a request because the allowance is
 * spent. Every number and every reset time comes from the server; the browser
 * only counts down, corrected for the device clock, and asks the server again
 * when the countdown ends instead of assuming the reset happened.
 */

type Ctx = {
  usage: UsageSnapshot | null;
  /** Milliseconds until a server time, by the server's clock. */
  until: (iso: string | null) => number | null;
  openDetails: () => void;
};

const UsageCtx = createContext<Ctx>({ usage: null, until: () => null, openDetails: () => {} });
export const useUsage = () => useContext(UsageCtx);

const skewOf = (u: UsageSnapshot | null) => (u ? Date.parse(u.serverNow) - Date.now() : 0);

/** Re-renders every second while `on`. */
function useTick(on: boolean) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setN((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [on]);
}

/**
 * popups: whether a refused message opens the limit window (a setting under
 * Notifications). Either way the notice under the composer says what happened.
 */
export function UsageProvider({ initial, popups = true, children }: { initial: UsageSnapshot | null; popups?: boolean; children: ReactNode }) {
  const [usage, setUsage] = useState(initial);
  const skew = useRef(skewOf(initial));
  const [dialog, setDialog] = useState<{ mode: 'limit'; notice: LimitNotice } | { mode: 'details' } | null>(null);
  const lastRead = useRef(Date.now());

  const take = useCallback((u: UsageSnapshot | null) => {
    skew.current = skewOf(u);
    lastRead.current = Date.now();
    setUsage(u);
  }, []);

  // A fresh server render (after a reply, or navigating) brings fresh numbers.
  useEffect(() => take(initial), [initial, take]);

  const refresh = useCallback(async () => {
    try {
      const u = await usageStatusAction();
      take(u);
      return u;
    } catch {
      return null;
    }
  }, [take]);

  useEffect(() => {
    const onLimit = (e: Event) => {
      const notice = (e as CustomEvent<LimitNotice>).detail;
      if (!notice) return;
      if (popups) setDialog({ mode: 'limit', notice });
      void refresh();
    };
    const onChanged = () => void refresh();
    // Back from another tab or device: read again, at most every 15 seconds.
    const onFocus = () => {
      if (Date.now() - lastRead.current > 15_000) void refresh();
    };
    window.addEventListener(USAGE_EVENTS.limit, onLimit);
    window.addEventListener(USAGE_EVENTS.changed, onChanged);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener(USAGE_EVENTS.limit, onLimit);
      window.removeEventListener(USAGE_EVENTS.changed, onChanged);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh, popups]);

  const until = useCallback((iso: string | null) => (iso ? Date.parse(iso) - (Date.now() + skew.current) : null), []);

  // When the server's reset time passes, ask the server again rather than assume.
  const resetAt = usage?.blocked?.resetsAt ?? usage?.hourly.resetsAt ?? null;
  useEffect(() => {
    const ms = until(resetAt);
    if (ms === null) return;
    const t = setTimeout(() => void refresh(), Math.min(Math.max(ms + 1000, 1000), 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [resetAt, until, refresh]);

  return (
    <UsageCtx.Provider value={{ usage, until, openDetails: () => setDialog({ mode: 'details' }) }}>
      {children}
      {dialog && <UsageDialog usage={usage} until={until} state={dialog} onClose={() => setDialog(null)} onRecheck={refresh} />}
    </UsageCtx.Provider>
  );
}

const num = (n: number) => n.toLocaleString('en-US');
const clock = (ms: number) => new Date(Date.now() + ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const dateOf = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

/** The meter in the composer: how much of this hour's allowance is used. Opens the details. */
export function UsageMeter() {
  const { usage, until, openDetails } = useUsage();
  useTick(!!usage?.blocked);
  if (!usage) return null;
  const h = usage.hourly;
  const blocked = usage.blocked;
  const part = blocked ? 1 : share(h.used, h.allowance);
  const tone = blocked ? 'blocked' : part >= 0.8 ? 'low' : 'ok';
  const ms = blocked ? until(blocked.resetsAt) : null;
  const label = blocked
    ? `Usage limit reached${ms !== null ? `, resets in ${describeCountdown(ms)}` : ''}. Show usage`
    : `AI usage: ${num(h.used)} of ${num(h.allowance)} credits used this hour. Show usage`;
  const r = 7;
  const c = 2 * Math.PI * r;
  return (
    <button type="button" className="dz-meter" data-tone={tone} onClick={openDetails} aria-label={label} title={label.replace(/\. Show usage$/, '')} data-testid="usage-meter">
      <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
        <circle cx="9" cy="9" r={r} className="dz-meter__track" />
        <circle cx="9" cy="9" r={r} className="dz-meter__fill" strokeDasharray={`${c * part} ${c}`} transform="rotate(-90 9 9)" />
      </svg>
      {blocked && ms !== null && <span className="dz-meter__time">{formatCountdown(ms)}</span>}
    </button>
  );
}

/** A line under the composer while the server would refuse an ordinary message. */
export function UsageNotice() {
  const { usage, until, openDetails } = useUsage();
  useTick(!!usage?.blocked);
  if (!usage?.blocked) return null;
  const ms = until(usage.blocked.resetsAt);
  return (
    <div className="dz-composer__notice dz-composer__notice--limit" role="status" data-testid="usage-notice">
      <span>
        {usage.blocked.reason === 'hourly' ? 'You’ve used this hour’s AI allowance.' : 'This workspace has used its AI credits for this period.'}
        {ms !== null && <> {usage.blocked.reason === 'hourly' ? 'It resets' : 'They renew'} in {describeCountdown(ms)}.</>}
      </span>
      <button type="button" className="btn btn--sm" onClick={openDetails}>
        Details
      </button>
    </div>
  );
}

function Bar({ part, tone }: { part: number; tone: string }) {
  return (
    <span className="dz-usagebar" data-tone={tone} aria-hidden="true">
      <span style={{ width: `${Math.round(part * 1000) / 10}%` }} />
    </span>
  );
}

function UsageDialog({
  usage,
  until,
  state,
  onClose,
  onRecheck,
}: {
  usage: UsageSnapshot | null;
  until: Ctx['until'];
  state: { mode: 'limit'; notice: LimitNotice } | { mode: 'details' };
  onClose: () => void;
  onRecheck: () => Promise<UsageSnapshot | null>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [checking, setChecking] = useState(false);
  const [cleared, setCleared] = useState(false);
  const checked = useRef<string | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  // A refusal, or the server still saying a message would be refused, shows the limit; otherwise the details.
  const limit = state.mode === 'limit' ? (usage?.blocked ?? (cleared ? null : state.notice)) : usage?.blocked ?? null;
  const target = limit?.resetsAt ?? null;
  const ms = until(target);
  useTick(ms !== null);

  // At zero, ask the server whether the allowance is back.
  useEffect(() => {
    if (ms === null || ms > 0 || checking || checked.current === target) return;
    checked.current = target;
    setChecking(true);
    void onRecheck().then((u) => {
      setChecking(false);
      if (u && !u.blocked) setCleared(true);
    });
  }, [ms, checking, target, onRecheck]);

  const tier = usage?.tier ?? 'free';
  const can = usage?.can ?? { upgrade: false, buyCredits: false, extend: false };
  const copy = limit ? limitCopy(tier, limit.reason, can) : null;
  const titleId = 'dz-usage-title';
  const close = () => ref.current?.close();

  const facts = usage && (
    <dl className="dz-usage__facts">
      <div>
        <dt>This hour</dt>
        <dd>
          <Bar part={share(usage.hourly.used, usage.hourly.allowance)} tone={usage.blocked?.reason === 'hourly' ? 'blocked' : 'ok'} />
          <span className="mono" data-testid="usage-hourly">
            {num(usage.hourly.used)} of {num(usage.hourly.allowance)} credits used
          </span>
          <span className="dz-usage__sub">
            {usage.hourly.resetsAt
              ? (() => {
                  const left = until(usage.hourly.resetsAt) ?? 0;
                  return left > 0 ? `Resets at ${clock(left)}` : 'Resetting now';
                })()
              : 'The hour starts with your next request'}
          </span>
        </dd>
      </div>
      <div>
        <dt>This period</dt>
        <dd>
          <Bar part={share(usage.monthly.used, usage.monthly.allowance)} tone={usage.blocked?.reason === 'monthly' ? 'blocked' : 'ok'} />
          <span className="mono" data-testid="usage-monthly">
            {num(usage.monthly.used)} of {num(usage.monthly.allowance)} credits used
          </span>
          <span className="dz-usage__sub">
            {num(Math.max(usage.monthly.allowance - usage.monthly.used, 0))} left · renews on {dateOf(usage.monthly.renewsAt)}
          </span>
        </dd>
      </div>
      {(usage.purchased.balance > 0 || tier === 'paid') && (
        <div>
          <dt>Added credits</dt>
          <dd>
            <span className="mono" data-testid="usage-added">
              {num(usage.purchased.balance)}
            </span>
            <span className="dz-usage__sub">Kept when the hour or the period resets</span>
          </dd>
        </div>
      )}
    </dl>
  );

  return (
    <dialog ref={ref} className="dialog dz-usage" aria-labelledby={titleId} onClose={onClose} onClick={(e) => e.target === ref.current && close()} data-testid="usage-dialog" data-mode={copy ? 'limit' : cleared ? 'cleared' : 'details'}>
      <div className="dialog__head">
        <h2 className="dz-usage__title" id={titleId}>
          {copy ? copy.title : cleared ? 'Your allowance is back' : 'AI usage'}
        </h2>
        <button type="button" className="dz-icon-btn" onClick={close} aria-label="Close">
          <IconClose />
        </button>
      </div>
      <div className="dialog__body">
        {copy && <p className="dz-usage__message">{copy.message}</p>}
        {cleared && !copy && <p className="dz-usage__message">You can send messages again.</p>}
        {copy && (
          <div className="dz-usage__countdown">
            {ms === null ? (
              <p className="dz-usage__sub">The reset time isn’t known yet. Try again shortly.</p>
            ) : ms > 0 ? (
              <>
                <span className="dz-usage__clock mono" role="timer" aria-label={`${limit!.reason === 'hourly' ? 'Resets' : 'Renews'} in ${describeCountdown(ms)}`} data-testid="usage-countdown">
                  {formatCountdown(ms)}
                </span>
                <span className="dz-usage__sub">{limit!.reason === 'hourly' ? `Resets at ${clock(ms)}` : `Renews on ${dateOf(target!)}`}</span>
              </>
            ) : (
              <p className="dz-usage__sub" role="status">
                Checking your allowance…
              </p>
            )}
          </div>
        )}
        {(!copy || tier === 'paid') && facts}
      </div>
      <div className="dialog__foot">
        <a className="btn btn--quiet btn--sm" href="/app/settings/billing">
          Plan &amp; usage
        </a>
        {copy && tier === 'free' && can.upgrade && (
          <a className="btn btn--secondary btn--sm" href="/app/settings/billing#plan">
            Upgrade
          </a>
        )}
        {copy && can.buyCredits && (
          <a className="btn btn--secondary btn--sm" href="/app/settings/billing#credits">
            Buy credits
          </a>
        )}
        {copy && tier === 'paid' && can.extend && (
          <a className="btn btn--secondary btn--sm" href="/app/settings/billing#extend">
            Extend usage
          </a>
        )}
        <button type="button" className="btn btn--primary btn--sm" onClick={close} autoFocus>
          {copy ? 'Wait for the reset' : cleared ? 'Continue' : 'Done'}
        </button>
      </div>
    </dialog>
  );
}
