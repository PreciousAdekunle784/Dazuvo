'use client';

import { useActionState, useEffect, useRef, useState, type ReactNode } from 'react';
import { AutosaveForm } from '@/ui/AutosaveForm';
import { TextField, SelectField, FieldError } from '@/ui/AutoFields';
import { TagInput } from '@/ui/TagInput';
import { SubmitButton } from '@/ui/Form';
import { Notice } from '@/ui/Feedback';
import { IconTrash, IconPlus } from '@/ui/Icons';
import { BUSINESS_TYPES, CHANNELS, INDUSTRIES } from '@/lib/completeness';
import type { ActionState } from '@/lib/validation';
import {
  deleteBrainItemAction,
  makePrimaryAudienceAction,
  saveAudienceAction,
  saveBrandAction,
  saveBusinessAction,
  saveKnowledgeAction,
  saveMarketingAction,
  saveObjectiveAction,
  saveOfferingAction,
} from './actions';

type Biz = Record<'business_name' | 'website' | 'industry' | 'business_type' | 'description' | 'value_proposition' | 'differentiators' | 'pricing_notes', string | null>;

export function BusinessEditor({ data }: { data: Biz }) {
  return (
    <AutosaveForm action={saveBusinessAction} footer={(s) => <div className="editor__foot">{s}</div>}>
      <div className="field-row">
        <TextField name="business_name" label="Business name" value={data.business_name} max={120} />
        <TextField name="website" label="Website" value={data.website} max={300} placeholder="example.com" />
      </div>
      <div className="field-row">
        <SelectField name="industry" label="Industry" value={data.industry} options={INDUSTRIES} />
        <SelectField name="business_type" label="Business type" value={data.business_type} options={BUSINESS_TYPES} />
      </div>
      <TextField name="description" label="What the business does" value={data.description} area max={4000} rows={5} />
      <TextField name="value_proposition" label="Value proposition" value={data.value_proposition} area max={2000} hint="Why customers choose you, in a sentence or two." />
      <TextField name="differentiators" label="Differentiators" value={data.differentiators} area max={2000} hint="What sets you apart from the alternatives." />
      <TextField name="pricing_notes" label="Pricing" value={data.pricing_notes} area max={2000} hint="Your pricing model, ranges or tiers." />
    </AutosaveForm>
  );
}

type Brand = { voice: string | null; positioning: string | null; tagline: string | null; messaging_guidelines: string | null };

export function BrandEditor({ data, colors }: { data: Brand; colors: { hex: string; name: string | null }[] }) {
  return (
    <AutosaveForm action={saveBrandAction} footer={(s) => <div className="editor__foot">{s}</div>}>
      <TextField name="tagline" label="Tagline" value={data.tagline} max={200} />
      <TextField name="voice" label="Brand voice" value={data.voice} area max={2000} hint="How you sound: tone, personality, what you never say." />
      <TextField name="positioning" label="Positioning" value={data.positioning} area max={2000} />
      <TextField name="messaging_guidelines" label="Messaging guidelines" value={data.messaging_guidelines} area max={4000} rows={6} />
      <div className="field">
        <span className="field__label">
          Brand colours <span className="field__opt">(optional)</span>
        </span>
        <NamedColors initial={colors} />
        <FieldError name="colors" />
      </div>
    </AutosaveForm>
  );
}

function NamedColors({ initial }: { initial: { hex: string; name: string | null }[] }) {
  const [rows, setRows] = useState(initial.map((c) => ({ hex: c.hex, name: c.name ?? '' })));
  const marker = useRef<HTMLInputElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    marker.current?.dispatchEvent(new Event('input', { bubbles: true }));
  }, [rows.length]);
  const set = (i: number, patch: Partial<{ hex: string; name: string }>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="color-rows">
      <input ref={marker} type="hidden" />
      {rows.map((c, i) => (
        <div className="color-row" key={i}>
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(c.hex) ? c.hex : '#000000'} onChange={(e) => set(i, { hex: e.target.value })} aria-label={`Colour ${i + 1}`} />
          <input className="input mono" name="color" value={c.hex} onChange={(e) => set(i, { hex: e.target.value })} aria-label={`Colour ${i + 1} hex`} maxLength={7} />
          <input className="input" name="color_name" value={c.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Name (optional)" aria-label={`Colour ${i + 1} name`} maxLength={60} />
          <button type="button" className="icon-btn" onClick={() => setRows((r) => r.filter((_, j) => j !== i))} aria-label={`Remove colour ${c.hex}`}>
            <IconTrash />
          </button>
        </div>
      ))}
      {rows.length < 8 && (
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => setRows((r) => [...r, { hex: '#14161a', name: '' }])}>
          <IconPlus /> Add colour
        </button>
      )}
    </div>
  );
}

type Mkt = { channels: string[]; challenges: string | null; current_activities: string | null; growth_priorities: string | null };

export function MarketingEditor({ data }: { data: Mkt }) {
  return (
    <AutosaveForm action={saveMarketingAction} footer={(s) => <div className="editor__foot">{s}</div>}>
      <div className="field">
        <span className="field__label">
          Channels <span className="field__opt">(optional)</span>
        </span>
        <TagInput id="channel-input" name="channel" label="Channels" initial={data.channels.map((c) => ({ label: c }))} suggestions={CHANNELS} placeholder="Add another channel" />
      </div>
      <TextField name="current_activities" label="Current activities" value={data.current_activities} area max={2000} hint="What you do regularly today: newsletters, ads, events…" />
      <TextField name="challenges" label="Challenges" value={data.challenges} area max={2000} />
      <TextField name="growth_priorities" label="Growth priorities" value={data.growth_priorities} area max={2000} />
    </AutosaveForm>
  );
}

function DeleteButton({ type, id, label }: { type: string; id: string; label: string }) {
  return (
    <form
      action={deleteBrainItemAction}
      onSubmit={(e) => {
        if (!confirm(`Delete ${label}? This can’t be undone.`)) e.preventDefault();
      }}
    >
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="btn btn--quiet btn--sm" aria-label={`Delete ${label}`}>
        <IconTrash /> Delete
      </button>
    </form>
  );
}

/** Collapsible editor for one list item, saving itself as you type. */
function ItemCard({ anchor, title, meta, open, children, del, extra }: { anchor: string; title: string; meta?: ReactNode; open?: boolean; children: ReactNode; del: ReactNode; extra?: ReactNode }) {
  return (
    <details className="item" id={anchor} open={open}>
      <summary className="item__sum">
        <span className="item__title">{title}</span>
        {meta}
      </summary>
      <div className="item__body">
        {children}
        <div className="item__actions">
          {extra}
          <span className="spacer" />
          {del}
        </div>
      </div>
    </details>
  );
}

function AddForm({ action, label, children, defaultOpen }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; label: string; children: (errors: Record<string, string>) => ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(Boolean(defaultOpen));
  const [k, setK] = useState(0);
  if (!open)
    return (
      <button type="button" className="btn btn--secondary" onClick={() => setOpen(true)}>
        <IconPlus /> {label}
      </button>
    );
  return <AddFormInner key={k} action={action} label={label} onDone={() => setK((x) => x + 1)} onCancel={() => setOpen(false)}>{children}</AddFormInner>;
}

function AddFormInner({ action, label, children, onDone, onCancel }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; label: string; children: (errors: Record<string, string>) => ReactNode; onDone: () => void; onCancel: () => void }) {
  const [state, formAction] = useActionState(action, {});
  useEffect(() => {
    if (state.ok) onDone();
  }, [state, onDone]);
  return (
    <form action={formAction} className="form add-form" noValidate>
      {state.message && !state.ok && <Notice tone="error">{state.message}</Notice>}
      {children(state.errors ?? {})}
      <div className="row">
        <SubmitButton pendingLabel="Saving…">{label}</SubmitButton>
        <button type="button" className="btn btn--quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Plain({ name, label, err, area, max, value, placeholder, required }: { name: string; label: string; err?: string; area?: boolean; max: number; value?: string; placeholder?: string; required?: boolean }) {
  const id = `new-${name}`;
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label} {!required && <span className="field__opt">(optional)</span>}
      </label>
      {area ? (
        <textarea id={id} name={name} className="textarea" maxLength={max} defaultValue={value} placeholder={placeholder} aria-invalid={err ? true : undefined} />
      ) : (
        <input id={id} name={name} className="input" maxLength={max} defaultValue={value} placeholder={placeholder} aria-invalid={err ? true : undefined} required={required} />
      )}
      {err && (
        <p className="field__error" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}

type Offering = { id: string; name: string; kind: string; description: string | null; pricing: string | null; value_proposition: string | null };

export function OfferingsEditor({ items, newName, startOpen }: { items: Offering[]; newName?: string; startOpen?: boolean }) {
  return (
    <div className="stack">
      {items.map((o) => (
        <ItemCard key={o.id} anchor={`o-${o.id}`} title={o.name} meta={<span className="pill pill--plain">{o.kind}</span>} del={<DeleteButton type="offering" id={o.id} label={o.name} />}>
          <AutosaveForm action={saveOfferingAction} hidden={{ id: o.id }}>
            <div className="field-row">
              <TextField idPrefix={`${o.id}-`} name="name" label="Name" value={o.name} max={120} optional={false} />
              <SelectField idPrefix={`${o.id}-`} name="kind" label="Type" value={o.kind} optional={false} options={[{ value: 'product', label: 'Product' }, { value: 'service', label: 'Service' }]} />
            </div>
            <TextField idPrefix={`${o.id}-`} name="description" label="Description" value={o.description} area max={2000} />
            <div className="field-row">
              <TextField idPrefix={`${o.id}-`} name="pricing" label="Pricing" value={o.pricing} max={300} placeholder="e.g. $24 / bag, or from $400 / month" />
            </div>
            <TextField idPrefix={`${o.id}-`} name="value_proposition" label="Value proposition" value={o.value_proposition} area max={1000} rows={3} />
          </AutosaveForm>
        </ItemCard>
      ))}
      <AddForm action={saveOfferingAction} label="Add product or service" defaultOpen={startOpen}>
        {(e) => (
          <>
            <div className="field-row">
              <Plain name="name" label="Name" err={e.name} max={120} value={newName} required />
              <div className="field">
                <label className="field__label" htmlFor="new-kind">
                  Type
                </label>
                <select id="new-kind" name="kind" className="select" defaultValue="product">
                  <option value="product">Product</option>
                  <option value="service">Service</option>
                </select>
              </div>
            </div>
            <Plain name="description" label="Description" err={e.description} area max={2000} />
            <Plain name="pricing" label="Pricing" err={e.pricing} max={300} />
          </>
        )}
      </AddForm>
    </div>
  );
}

type Audience = { id: string; name: string; is_primary: boolean; description: string | null; problems: string | null; motivations: string | null; needs: string | null; objections: string | null };

export function AudiencesEditor({ items, newName, startOpen }: { items: Audience[]; newName?: string; startOpen?: boolean }) {
  return (
    <div className="stack">
      {items.map((a) => (
        <ItemCard
          key={a.id}
          anchor={`a-${a.id}`}
          title={a.name}
          open={items.length === 1}
          meta={a.is_primary ? <span className="pill pill--dark">Primary</span> : null}
          del={<DeleteButton type="audience" id={a.id} label={a.name} />}
          extra={
            !a.is_primary ? (
              <form action={makePrimaryAudienceAction}>
                <input type="hidden" name="id" value={a.id} />
                <button className="btn btn--secondary btn--sm" type="submit">
                  Make primary
                </button>
              </form>
            ) : null
          }
        >
          <AutosaveForm action={saveAudienceAction} hidden={{ id: a.id }}>
            <TextField idPrefix={`${a.id}-`} name="name" label="Audience" value={a.name} max={120} optional={false} />
            <TextField idPrefix={`${a.id}-`} name="description" label="Who they are" value={a.description} area max={2000} />
            <TextField idPrefix={`${a.id}-`} name="problems" label="Problems" value={a.problems} area max={2000} />
            <div className="field-row">
              <TextField idPrefix={`${a.id}-`} name="motivations" label="Motivations" value={a.motivations} area max={2000} />
              <TextField idPrefix={`${a.id}-`} name="needs" label="Needs" value={a.needs} area max={2000} />
            </div>
            <TextField idPrefix={`${a.id}-`} name="objections" label="Objections" value={a.objections} area max={2000} hint="What stops them from buying." />
          </AutosaveForm>
        </ItemCard>
      ))}
      <AddForm action={saveAudienceAction} label="Add audience" defaultOpen={startOpen}>
        {(e) => (
          <>
            <Plain name="name" label="Audience" err={e.name} max={120} value={newName} placeholder="e.g. Procurement managers in hospitality" required />
            <Plain name="description" label="Who they are" err={e.description} area max={2000} />
            <Plain name="problems" label="Problems" err={e.problems} area max={2000} />
          </>
        )}
      </AddForm>
    </div>
  );
}

type Objective = { id: string; title: string; detail: string | null; status: string };

export function ObjectivesEditor({ items }: { items: Objective[] }) {
  return (
    <div className="stack">
      {items.map((o) => (
        <ItemCard key={o.id} anchor={`obj-${o.id}`} title={o.title} meta={<span className={`pill ${o.status === 'achieved' ? 'pill--good' : 'pill--plain'}`}>{o.status}</span>} del={<DeleteButton type="objective" id={o.id} label={o.title} />}>
          <AutosaveForm action={saveObjectiveAction} hidden={{ id: o.id }}>
            <div className="field-row">
              <TextField idPrefix={`${o.id}-`} name="title" label="Objective" value={o.title} max={160} optional={false} />
              <SelectField idPrefix={`${o.id}-`} name="status" label="Status" value={o.status} optional={false} options={[{ value: 'active', label: 'Active' }, { value: 'achieved', label: 'Achieved' }, { value: 'paused', label: 'Paused' }]} />
            </div>
            <TextField idPrefix={`${o.id}-`} name="detail" label="Detail" value={o.detail} area max={1000} rows={3} hint="Targets, timeframe, how you’ll know it worked." />
          </AutosaveForm>
        </ItemCard>
      ))}
      <AddForm action={saveObjectiveAction} label="Add objective">
        {(e) => (
          <>
            <Plain name="title" label="Objective" err={e.title} max={160} required />
            <Plain name="detail" label="Detail" err={e.detail} area max={1000} />
          </>
        )}
      </AddForm>
    </div>
  );
}

type Knowledge = { id: string; kind: string; title: string; body: string | null; url: string | null; category: string; asset_id: string | null; updated_at: string };

const CATS = [
  { value: 'general', label: 'General' },
  { value: 'business', label: 'Business' },
  { value: 'offerings', label: 'Products & services' },
  { value: 'audience', label: 'Audience' },
  { value: 'brand', label: 'Brand' },
  { value: 'marketing', label: 'Marketing' },
];

export function KnowledgeEditor({ items, startNew, newTitle, newUrl, fileLink }: { items: Knowledge[]; startNew?: 'note' | 'link'; newTitle?: string; newUrl?: string; fileLink: (id: string) => ReactNode }) {
  const [kind, setKind] = useState<'note' | 'link'>(startNew ?? 'note');
  return (
    <div className="stack">
      <AddForm action={saveKnowledgeAction} label={kind === 'link' ? 'Save link' : 'Save note'} defaultOpen={Boolean(startNew)}>
        {(e) => (
          <>
            <div className="tabs" role="tablist" aria-label="Item type">
              <button type="button" role="tab" aria-selected={kind === 'note'} onClick={() => setKind('note')}>
                Note
              </button>
              <button type="button" role="tab" aria-selected={kind === 'link'} onClick={() => setKind('link')}>
                Link
              </button>
            </div>
            <input type="hidden" name="kind" value={kind} />
            <div className="field-row">
              <Plain name="title" label="Title" err={e.title} max={160} value={newTitle} required />
              <div className="field">
                <label className="field__label" htmlFor="new-category">
                  Category
                </label>
                <select id="new-category" name="category" className="select" defaultValue="general">
                  {CATS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {kind === 'link' && <Plain name="url" label="Web address" err={e.url} max={600} value={newUrl} placeholder="https://" required />}
            <Plain name="body" label={kind === 'link' ? 'Why it matters' : 'Note'} err={e.body} area max={20000} />
          </>
        )}
      </AddForm>
      {items.length === 0 ? null : (
        <div className="stack">
          {items.map((k) =>
            k.kind === 'document' ? (
              <div className="item item--static" id={`k-${k.id}`} key={k.id}>
                <div className="item__sum">
                  <span className="item__title">{k.title}</span>
                  <span className="pill pill--plain">Document</span>
                  <span className="pill pill--plain">{CATS.find((c) => c.value === k.category)?.label}</span>
                  <span className="spacer" />
                  {k.asset_id && fileLink(k.asset_id)}
                  <DeleteButton type="knowledge" id={k.id} label={k.title} />
                </div>
              </div>
            ) : (
              <ItemCard
                key={k.id}
                anchor={`k-${k.id}`}
                title={k.title}
                meta={
                  <>
                    <span className="pill pill--plain">{k.kind}</span>
                    <span className="pill pill--plain">{CATS.find((c) => c.value === k.category)?.label}</span>
                  </>
                }
                del={<DeleteButton type="knowledge" id={k.id} label={k.title} />}
              >
                <AutosaveForm action={saveKnowledgeAction} hidden={{ id: k.id, kind: k.kind }}>
                  <div className="field-row">
                    <TextField idPrefix={`${k.id}-`} name="title" label="Title" value={k.title} max={160} optional={false} />
                    <SelectField idPrefix={`${k.id}-`} name="category" label="Category" value={k.category} optional={false} options={CATS} />
                  </div>
                  {k.kind === 'link' && <TextField idPrefix={`${k.id}-`} name="url" label="Web address" value={k.url} max={600} optional={false} />}
                  <TextField idPrefix={`${k.id}-`} name="body" label={k.kind === 'link' ? 'Why it matters' : 'Note'} value={k.body} area rows={6} max={20000} />
                </AutosaveForm>
              </ItemCard>
            ),
          )}
        </div>
      )}
    </div>
  );
}
