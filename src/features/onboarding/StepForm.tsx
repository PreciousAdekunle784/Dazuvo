'use client';

import { AutosaveForm } from '@/ui/AutosaveForm';
import { TextField as Text, SelectField as Select, FieldError } from '@/ui/AutoFields';
import { SubmitButton } from '@/ui/Form';
import { TagInput, type Tag } from '@/ui/TagInput';
import { ColorList } from '@/ui/ColorList';
import { Uploader } from '@/features/assets/Uploader';
import { saveOnboardingAction } from './actions';
import { BUSINESS_TYPES, CHANNELS, INDUSTRIES, OBJECTIVES, ROLES } from '@/lib/completeness';

export type StepData = {
  fullName: string;
  role: string;
  workspaceName: string;
  hasWorkspace: boolean;
  canRename: boolean;
  business: { business_name: string; website: string; industry: string; business_type: string; description: string };
  offerings: Tag[];
  audience: { name: string; description: string; problems: string; motivations: string };
  marketing: { channels: string[]; challenges: string; growth_priorities: string };
  objectives: Tag[];
  brand: { voice: string; positioning: string; messaging_guidelines: string };
  colors: string[];
  logos: { id: string; file_name: string }[];
  guidelines: { id: string; file_name: string }[];
};

export function StepForm({ step, data }: { step: number; data: StepData }) {
  const last = step === 5;
  return (
    <AutosaveForm
      action={saveOnboardingAction}
      hidden={{ step: String(step) }}
      footer={(status) => (
        <div className="ob__foot">
          {/* Enter in a field continues rather than going back. */}
          <button type="submit" name="intent" value={last ? 'finish' : 'next'} className="sr-only" tabIndex={-1} aria-hidden="true" />
          {step > 1 && (
            <SubmitButton className="btn btn--quiet" name="intent" value="back">
              Back
            </SubmitButton>
          )}
          <span className="spacer" />
          {status}
          {(step > 1 || data.hasWorkspace) && (
            <SubmitButton className="btn btn--secondary" name="intent" value="later" pendingLabel="Saving…">
              Finish later
            </SubmitButton>
          )}
          <SubmitButton className="btn btn--primary" name="intent" value={last ? 'finish' : 'next'} pendingLabel="Saving…">
            {last ? 'Finish setup' : step === 1 && !data.hasWorkspace ? 'Create workspace' : 'Continue'}
          </SubmitButton>
        </div>
      )}
    >
      {step === 1 && (
        <>
          <Text name="fullName" label="Your name" value={data.fullName} optional={false} max={120} required />
          <Select name="role" label="Your role" value={data.role} options={ROLES} />
          <Text
            name="workspaceName"
            label="Workspace name"
            value={data.workspaceName}
            optional={false}
            max={80}
            required
            placeholder="e.g. Northwind Marketing"
            hint={data.hasWorkspace ? (data.canRename ? 'You can rename it later in Settings.' : 'Only workspace owners and admins can rename it.') : 'Usually your company or brand. Your team will see this name.'}
          />
        </>
      )}
      {step === 2 && (
        <>
          <div className="field-row">
            <Text name="business_name" label="Business name" value={data.business.business_name} max={120} />
            <Text name="website" label="Website" value={data.business.website} max={300} placeholder="example.com" />
          </div>
          <div className="field-row">
            <Select name="industry" label="Industry" value={data.business.industry} options={INDUSTRIES} />
            <Select name="business_type" label="Business type" value={data.business.business_type} options={BUSINESS_TYPES} />
          </div>
          <Text name="description" label="What does the business do?" value={data.business.description} area max={4000} hint="Two or three sentences in your own words is plenty." />
          <div className="field">
            <label className="field__label" htmlFor="offering-input">
              Products and services <span className="field__opt">(optional)</span>
            </label>
            <TagInput id="offering-input" name="offering" label="Products and services" initial={data.offerings} placeholder="Add a product or service and press Enter" />
            <p className="field__hint">Add details like pricing later in the Business Brain.</p>
          </div>
        </>
      )}
      {step === 3 && (
        <>
          <Text name="name" label="Who is your target audience?" value={data.audience.name} max={120} placeholder="e.g. Operations leads at mid-size logistics firms" />
          <Text name="description" label="What characterises them?" value={data.audience.description} area max={2000} hint="Demographics, roles, company size, habits: whatever defines them." />
          <Text name="problems" label="What problems do they have?" value={data.audience.problems} area max={2000} />
          <Text name="motivations" label="What do they need, and what motivates them?" value={data.audience.motivations} area max={2000} />
        </>
      )}
      {step === 4 && (
        <>
          <div className="field">
            <span className="field__label">Marketing objectives <span className="field__opt">(optional)</span></span>
            <TagInput id="objective-input" name="objective" label="Objectives" initial={data.objectives} suggestions={OBJECTIVES} placeholder="Add your own objective" max={20} />
          </div>
          <div className="field">
            <span className="field__label">Channels you use today <span className="field__opt">(optional)</span></span>
            <TagInput id="channel-input" name="channel" label="Channels" initial={data.marketing.channels.map((c) => ({ label: c }))} suggestions={CHANNELS} placeholder="Add another channel" />
          </div>
          <Text name="challenges" label="Biggest marketing challenges" value={data.marketing.challenges} area max={2000} />
          <Text name="growth_priorities" label="Growth priorities for the next few months" value={data.marketing.growth_priorities} area max={2000} />
        </>
      )}
      {step === 5 && (
        <>
          <Text name="voice" label="Brand voice" value={data.brand.voice} area max={2000} placeholder="e.g. Plain-spoken, confident, a little dry. Never hype." />
          <Text name="positioning" label="Positioning" value={data.brand.positioning} area max={2000} hint="How you want to be seen compared with alternatives." />
          <div className="field">
            <span className="field__label">Brand colours <span className="field__opt">(optional)</span></span>
            <ColorList initial={data.colors} />
            <FieldError name="colors" />
          </div>
          <div className="field-row">
            <div className="field">
              <span className="field__label">Logo <span className="field__opt">(optional)</span></span>
              {data.logos.length > 0 && <p className="small muted">{data.logos.map((l) => l.file_name).join(', ')}</p>}
              <Uploader kind="brand_logo" label={data.logos.length ? 'Upload another logo' : 'Upload logo'} compact />
            </div>
            <div className="field">
              <span className="field__label">Brand guidelines <span className="field__opt">(optional)</span></span>
              {data.guidelines.length > 0 && <p className="small muted">{data.guidelines.map((l) => l.file_name).join(', ')}</p>}
              <Uploader kind="brand_guideline" label="Upload guidelines" compact />
            </div>
          </div>
          <Text name="messaging_guidelines" label="Messaging guidelines" value={data.brand.messaging_guidelines} area max={4000} hint="Words to use or avoid, claims you can or can’t make, tone rules." />
        </>
      )}
    </AutosaveForm>
  );
}
