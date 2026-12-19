'use client';

import { Field } from '@/ui/Form';
import { Result, Save, useKeptForm } from './keptForm';
import { adjustCreditsAction, grantPlanAction, saveBillingSettingsAction, savePlanAction, saveWeightsAction } from './billingActions';

export type PlanInfo = {
  id: string;
  key: string;
  name: string;
  description: string;
  tier: 'free' | 'paid';
  is_default: boolean;
  active: boolean;
  price_amount: number | null;
  currency: string | null;
  billing_interval: string | null;
  models: string[];
  features: string[];
  policy: { hourly_credits: number; monthly_credits: number; purchased_past_hourly: boolean; included_first: boolean } | null;
};
export type ModelChoice = { id: string; name: string; modality: string; enabled: boolean };
export type FeatureChoice = { key: string; name: string; description: string; status: 'available' | 'planned' };

const MODALITY: Record<string, string> = { text: 'Chat', image: 'Images', audio: 'Audio', video: 'Video' };

/** A plan: its details, price, and exactly which models and capabilities it includes. */
export function PlanForm({ plan, models, features }: { plan?: PlanInfo; models: ModelChoice[]; features: FeatureChoice[] }) {
  const { state, pending, onSubmit } = useKeptForm(savePlanAction);
  const e = state.errors ?? {};
  const p = plan ? `plan-${plan.key}` : 'plan-new';
  return (
    <form onSubmit={onSubmit} className="form" noValidate aria-label={plan ? `Plan ${plan.name}` : 'New plan'}>
      <Result state={state} />
      {plan && <input type="hidden" name="id" value={plan.id} />}
      {!plan && (
        <div className="field-row">
          <Field label="ID" htmlFor={`${p}-key`} error={e.key} hint="Lower case, for example “pro”. It can’t be changed later.">
            <input id={`${p}-key`} name="key" className="input mono" maxLength={40} />
          </Field>
          <Field label="Kind" htmlFor={`${p}-tier`} error={e.tier}>
            <select id={`${p}-tier`} name="tier" className="select" defaultValue="paid">
              <option value="paid">Paid</option>
              <option value="free">Free</option>
            </select>
          </Field>
        </div>
      )}
      <Field label="Name" htmlFor={`${p}-name`} error={e.name}>
        <input id={`${p}-name`} name="name" className="input" defaultValue={plan?.name} maxLength={60} />
      </Field>
      <Field label="Description" htmlFor={`${p}-desc`} optional error={e.description}>
        <input id={`${p}-desc`} name="description" className="input" defaultValue={plan?.description} maxLength={300} />
      </Field>
      {(!plan || plan.tier === 'paid') && (
        <div className="field-row">
          <Field label="Price" htmlFor={`${p}-price`} optional error={e.price_amount} hint="Empty until you set it; a plan without a price can’t be bought.">
            <input id={`${p}-price`} name="price_amount" className="input mono" inputMode="decimal" defaultValue={plan?.price_amount ?? ''} />
          </Field>
          <Field label="Currency" htmlFor={`${p}-cur`} optional error={e.currency}>
            <input id={`${p}-cur`} name="currency" className="input mono" maxLength={3} defaultValue={plan?.currency ?? ''} placeholder="NGN" />
          </Field>
          <Field label="Charged" htmlFor={`${p}-int`} optional error={e.billing_interval}>
            <select id={`${p}-int`} name="billing_interval" className="select" defaultValue={plan?.billing_interval ?? ''}>
              <option value="">Not set</option>
              <option value="month">Monthly</option>
              <option value="year">Yearly</option>
            </select>
          </Field>
        </div>
      )}
      <label className="check">
        <input type="checkbox" name="active" defaultChecked={plan ? plan.active : true} />
        <span>Offered to new subscribers</span>
      </label>
      {(!plan || plan.tier === 'free') && (
        <label className="check">
          <input type="checkbox" name="is_default" defaultChecked={plan?.is_default} disabled={plan?.is_default} />
          <span>Default plan: every workspace without a subscription is on it</span>
          {plan?.is_default && <input type="hidden" name="is_default" value="on" />}
        </label>
      )}
      {e.is_default && <p className="field__error">{e.is_default}</p>}

      <fieldset className="fieldset">
        <legend>Allowances</legend>
        <div className="field-row">
          <Field label="Credits an hour" htmlFor={`${p}-hourly`} error={e.hourly_credits} hint="Per person, in a window that starts with their first request and lasts 60 minutes.">
            <input id={`${p}-hourly`} name="hourly_credits" className="input mono" inputMode="numeric" defaultValue={plan?.policy?.hourly_credits ?? ''} />
          </Field>
          <Field label="Credits a month" htmlFor={`${p}-monthly`} error={e.monthly_credits} hint="Shared by the workspace; renews each billing period.">
            <input id={`${p}-monthly`} name="monthly_credits" className="input mono" inputMode="numeric" defaultValue={plan?.policy?.monthly_credits ?? ''} />
          </Field>
        </div>
        <Field label="Used first" htmlFor={`${p}-order`} error={e.consumption_order}>
          <select id={`${p}-order`} name="consumption_order" className="select" defaultValue={plan?.policy?.included_first === false ? 'purchased' : 'included'}>
            <option value="included">The plan’s credits, then purchased credits</option>
            <option value="purchased">Purchased credits, then the plan’s</option>
          </select>
        </Field>
        <label className="check">
          <input type="checkbox" name="purchased_past_hourly" defaultChecked={plan?.policy?.purchased_past_hourly ?? false} />
          <span>Purchased credits can be used after the hourly allowance runs out</span>
        </label>
      </fieldset>

      <fieldset className="fieldset">
        <legend>Models</legend>
        {models.length === 0 ? (
          <p className="small muted">No models yet. Add them under AI models.</p>
        ) : (
          models.map((m) => (
            <label key={m.id} className="check">
              <input type="checkbox" name="models" value={m.id} defaultChecked={plan ? plan.models.includes(m.id) : false} />
              <span>
                {m.name} <span className="muted small">· {MODALITY[m.modality] ?? m.modality}{m.enabled ? '' : ' · switched off'}</span>
              </span>
            </label>
          ))
        )}
      </fieldset>
      <fieldset className="fieldset">
        <legend>Capabilities</legend>
        {features.map((f) => (
          <label key={f.key} className="check">
            <input type="checkbox" name="features" value={f.key} defaultChecked={plan ? plan.features.includes(f.key) : false} />
            <span>
              {f.name}
              {f.status === 'planned' && <span className="muted small"> · not built yet; takes effect when it is</span>}
            </span>
          </label>
        ))}
      </fieldset>
      <Save pending={pending} className="btn btn--secondary">
        {plan ? 'Save plan' : 'Add plan'}
      </Save>
    </form>
  );
}

export function BillingSettingsForm({ graceDays }: { graceDays: number }) {
  const { state, pending, onSubmit } = useKeptForm(saveBillingSettingsAction);
  const e = state.errors ?? {};
  return (
    <form onSubmit={onSubmit} className="form" noValidate>
      <Result state={state} />
      <Field label="Days a paid plan keeps working after a failed renewal" htmlFor="b-grace" error={e.past_due_grace_days}>
        <input id="b-grace" name="past_due_grace_days" className="input mono" inputMode="numeric" defaultValue={graceDays} />
      </Field>
      <Save pending={pending} className="btn btn--secondary">
        Save settings
      </Save>
    </form>
  );
}

/** Gives a workspace a plan without payment. */
export function GrantPlanForm({ workspaceId, plans }: { workspaceId: string; plans: { id: string; name: string }[] }) {
  const { state, pending, onSubmit } = useKeptForm(grantPlanAction);
  const e = state.errors ?? {};
  return (
    <form onSubmit={onSubmit} className="form" noValidate aria-label="Give a plan">
      <Result state={state} />
      <input type="hidden" name="workspace_id" value={workspaceId} />
      <Field label="Plan" htmlFor="g-plan" error={e.plan_id}>
        <select id="g-plan" name="plan_id" className="select" defaultValue="">
          <option value="" disabled>
            Choose a plan
          </option>
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Ends on" htmlFor="g-ends" optional error={e.ends_on} hint="Empty for no end date. Ends at midnight UTC.">
        <input id="g-ends" name="ends_on" type="date" className="input" />
      </Field>
      <Field label="Reason" htmlFor="g-notes" error={e.notes} hint="Kept with the grant and in the audit log.">
        <input id="g-notes" name="notes" className="input" maxLength={300} />
      </Field>
      <Save pending={pending} className="btn btn--secondary">
        Give plan
      </Save>
    </form>
  );
}

export type WeightsInfo = {
  id: string;
  model_id: string | null;
  per_1k_input: number;
  per_1k_output: number;
  per_image: number;
  per_audio_minute: number;
  per_1k_characters: number;
  per_video_second: number;
  minimum: number;
};

const RATES: [keyof WeightsInfo, string][] = [
  ['per_1k_input', 'Per 1,000 tokens read'],
  ['per_1k_output', 'Per 1,000 tokens written'],
  ['per_image', 'Per image'],
  ['per_audio_minute', 'Per minute of audio transcribed'],
  ['per_1k_characters', 'Per 1,000 characters spoken'],
  ['per_video_second', 'Per second of video made'],
  ['minimum', 'Least a request costs'],
];

/** What requests cost in credits: the default weights, one model's own, or a new model override (`models` given). */
export function WeightsForm({ weights, label, models }: { weights?: WeightsInfo; label: string; models?: { id: string; name: string }[] }) {
  const { state, pending, onSubmit } = useKeptForm(saveWeightsAction);
  const e = state.errors ?? {};
  const p = weights ? `w-${weights.id.slice(0, 8)}` : 'w-new';
  return (
    <form onSubmit={onSubmit} className="form" noValidate aria-label={label}>
      <Result state={state} />
      {weights && <input type="hidden" name="id" value={weights.id} />}
      {weights?.model_id && <input type="hidden" name="model_id" value={weights.model_id} />}
      {models && (
        <>
          <input type="hidden" name="scope" value="model" />
          <Field label="Model" htmlFor={`${p}-model`} error={e.model_id}>
            <select id={`${p}-model`} name="model_id" className="select" defaultValue="">
              <option value="" disabled>
                Choose a model
              </option>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
        </>
      )}
      <div className="field-row">
        {RATES.map(([k, l]) => (
          <Field key={k} label={l} htmlFor={`${p}-${k}`} error={e[k]}>
            <input id={`${p}-${k}`} name={k} className="input mono" inputMode="decimal" defaultValue={weights ? String(weights[k]) : k === 'minimum' ? '1' : '0'} />
          </Field>
        ))}
      </div>
      <Save pending={pending} className="btn btn--secondary">
        {weights ? 'Save weights' : 'Add weights'}
      </Save>
    </form>
  );
}

/** Adds credits to a workspace, or removes unspent ones, with a reason. */
export function AdjustCreditsForm({ workspaceId }: { workspaceId: string }) {
  const { state, pending, onSubmit } = useKeptForm(adjustCreditsAction);
  const e = state.errors ?? {};
  return (
    <form onSubmit={onSubmit} className="form" noValidate aria-label="Change credits">
      <Result state={state} />
      <input type="hidden" name="workspace_id" value={workspaceId} />
      <div className="field-row">
        <Field label="Change" htmlFor="c-dir" error={e.direction}>
          <select id="c-dir" name="direction" className="select" defaultValue="add">
            <option value="add">Add credits</option>
            <option value="remove">Remove unspent credits</option>
          </select>
        </Field>
        <Field label="Credits" htmlFor="c-amount" error={e.amount}>
          <input id="c-amount" name="amount" className="input mono" inputMode="numeric" />
        </Field>
      </div>
      <Field label="Expires on" htmlFor="c-exp" optional error={e.expires_on} hint="Added credits only. Empty: they don’t expire.">
        <input id="c-exp" name="expires_on" type="date" className="input" />
      </Field>
      <Field label="Reason" htmlFor="c-note" error={e.note} hint="Kept with the credits and in the audit log.">
        <input id="c-note" name="note" className="input" maxLength={300} />
      </Field>
      <Save pending={pending} className="btn btn--secondary">
        Change credits
      </Save>
    </form>
  );
}
