'use client';

import { useActionState, useTransition } from 'react';
import { Field } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import type { ActionState } from '@/lib/validation';
import { savePriceAction, saveWorkspaceQuotaAction } from './usageActions';
import { PRICE_UNITS, PRICE_UNIT_KEYS, type PriceUnit } from './priceUnits';

export type PriceValues = Record<PriceUnit, number | null> & { source_url: string | null; notes: string };

function Result({ state }: { state: ActionState }) {
  if (!state.message) return null;
  return <Notice tone={state.ok ? 'success' : 'error'}>{state.message}</Notice>;
}

/**
 * Submitted by hand rather than through the form's action, so a refused save
 * keeps everything as typed (a form action resets the fields).
 */
function useKeptForm(save: (s: ActionState, fd: FormData) => Promise<ActionState>) {
  const [state, action] = useActionState<ActionState, FormData>(save, {});
  const [pending, start] = useTransition();
  const onSubmit = (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const fd = new FormData(ev.currentTarget);
    start(() => action(fd));
  };
  return { state, pending, onSubmit };
}

function Save({ pending, className, children }: { pending: boolean; className: string; children: string }) {
  return (
    <div>
      <button type="submit" className={className} disabled={pending} aria-busy={pending || undefined}>
        {pending ? 'Saving…' : children}
      </button>
    </div>
  );
}

const asInput = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(Number(n)));

/**
 * One deployment's price. Only the units this kind of model is charged in are shown;
 * any other unit already stored is carried through unchanged, so saving here never
 * clears a figure the form doesn't display.
 */
export function PriceForm({ providerId, providerModelId, units, price, idPrefix }: { providerId: string; providerModelId: string; units: PriceUnit[]; price: PriceValues | null; idPrefix: string }) {
  const { state, pending, onSubmit } = useKeptForm(savePriceAction);
  const e = state.errors ?? {};
  const hidden = PRICE_UNIT_KEYS.filter((u) => !units.includes(u));
  return (
    <form onSubmit={onSubmit} className="form" noValidate>
      <Result state={state} />
      <input type="hidden" name="provider_id" value={providerId} />
      <input type="hidden" name="provider_model_id" value={providerModelId} />
      {hidden.map((u) => (
        <input key={u} type="hidden" name={u} value={asInput(price?.[u])} />
      ))}
      <div className="field-row">
        {units.map((u) => (
          <Field key={u} label={PRICE_UNITS[u]} htmlFor={`${idPrefix}-${u}`} error={e[u]}>
            <input id={`${idPrefix}-${u}`} name={u} className="input mono" inputMode="decimal" defaultValue={asInput(price?.[u])} placeholder="Not entered" />
          </Field>
        ))}
      </div>
      <div className="field-row">
        <Field label="Where the price is published" htmlFor={`${idPrefix}-src`} optional error={e.source_url}>
          <input id={`${idPrefix}-src`} name="source_url" className="input" type="url" defaultValue={price?.source_url ?? ''} placeholder="https://" maxLength={500} />
        </Field>
        <Field label="Notes" htmlFor={`${idPrefix}-notes`} optional error={e.notes}>
          <input id={`${idPrefix}-notes`} name="notes" className="input" defaultValue={price?.notes ?? ''} maxLength={300} />
        </Field>
      </div>
      <Save pending={pending} className="btn btn--secondary btn--sm">
        Save price
      </Save>
    </form>
  );
}

export type QuotaValues = { monthly_requests: number | null; monthly_cost_usd: number | null; notes: string };

/** A workspace's monthly AI limits. Either limit may be left empty. */
export function QuotaForm({ workspaceId, quota }: { workspaceId: string; quota: QuotaValues | null }) {
  const { state, pending, onSubmit } = useKeptForm(saveWorkspaceQuotaAction);
  const e = state.errors ?? {};
  return (
    <form onSubmit={onSubmit} className="form" noValidate>
      <Result state={state} />
      <input type="hidden" name="workspace_id" value={workspaceId} />
      <Field label="AI requests per month" htmlFor="q-requests" optional error={e.monthly_requests} hint="Replies, images, transcriptions, spoken replies and videos, from the dashboard and the API. Failed requests don’t count.">
        <input id="q-requests" name="monthly_requests" className="input mono" inputMode="numeric" defaultValue={quota?.monthly_requests ?? ''} placeholder="No limit" />
      </Field>
      <Field label="Spend per month (US$)" htmlFor="q-cost" optional error={e.monthly_cost_usd} hint="Counted from external provider prices and the self-hosted estimate. Unpriced requests add nothing to it.">
        <input id="q-cost" name="monthly_cost_usd" className="input mono" inputMode="decimal" defaultValue={quota?.monthly_cost_usd === null || quota?.monthly_cost_usd === undefined ? '' : String(Number(quota.monthly_cost_usd))} placeholder="No limit" />
      </Field>
      <Field label="Notes" htmlFor="q-notes" optional error={e.notes}>
        <input id="q-notes" name="notes" className="input" defaultValue={quota?.notes ?? ''} maxLength={300} />
      </Field>
      <Save pending={pending} className="btn btn--secondary">
        Save limits
      </Save>
    </form>
  );
}
