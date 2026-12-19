'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { AUTO, CATEGORY, findModel, type AiCatalog, type ModelCategory, type ModelOption } from '@/lib/ai';
import { IconCheck, IconChevron } from '@/ui/Icons';

/**
 * Chooses which model answers. Shows DAZUVO Auto and the models administrators
 * have switched on, grouped by what they are for. Models that are switched on
 * but can't be reached right now are listed as unavailable, never as choices.
 * Models the workspace's plan doesn't include are listed as locked, with where
 * to see the plans; the server refuses them whatever the browser sends.
 */
type Entry = { value: string; name: string; description: string; intendedUse: string; chips: string[]; available: boolean; locked: boolean; category?: ModelCategory };

function chipsFor(m: ModelOption) {
  const chips: string[] = [];
  if (m.capabilities.attachments) chips.push('Reads files');
  if (m.capabilities.webSearch) chips.push('Web research');
  if (m.contextWindow) chips.push(`${m.contextWindow >= 1000 ? `${Math.round(m.contextWindow / 1000)}K` : m.contextWindow} context`);
  if (m.isTest) chips.push('Test, not AI');
  return chips;
}

export function ModelPicker({ catalog, value, onChange, disabled }: { catalog: AiCatalog; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  const groups: { label: string; blurb?: string; entries: Entry[] }[] = [];
  if (catalog.auto) {
    groups.push({
      label: 'Automatic',
      entries: [{ value: AUTO, name: 'DAZUVO Auto', description: 'Picks a Fast, Reasoning or Creative model for each message.', intendedUse: 'A good default', chips: [], available: true, locked: false }],
    });
  }
  (Object.keys(CATEGORY) as ModelCategory[]).forEach((cat) => {
    const models = catalog.models.filter((m) => m.category === cat);
    if (!models.length) return;
    groups.push({
      label: CATEGORY[cat].label,
      blurb: CATEGORY[cat].blurb,
      entries: models.map((m) => ({ value: m.id, name: m.name, description: m.description, intendedUse: m.intendedUse, chips: chipsFor(m), available: m.available && !m.locked, locked: m.available && m.locked, category: cat })),
    });
  });
  const flat = groups.flatMap((g) => g.entries);
  const selectable = flat.filter((e) => e.available);

  const current = findModel(catalog, value);
  const label = value === AUTO ? 'Auto' : (current?.name ?? 'Choose a model');
  const unavailable = value === AUTO ? !catalog.auto : !current?.available || current.locked;
  const anyLocked = flat.some((e) => e.locked);

  useEffect(() => {
    if (!open) return;
    const i = Math.max(0, selectable.findIndex((e) => e.value === value));
    setActive(i);
    requestAnimationFrame(() => list.current?.focus());
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (v: string) => {
    setOpen(false);
    button.current?.focus();
    if (v !== value) onChange(v);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, selectable.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(selectable.length - 1);
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const entry = selectable[active];
      if (entry) choose(entry.value);
    } else if (e.key === 'Tab') setOpen(false);
  };

  const activeValue = selectable[active]?.value;

  return (
    <div className="dz-model" ref={root}>
      <button
        ref={button}
        type="button"
        className="dz-model__btn"
        data-warn={unavailable ? '' : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-label={`Model: ${value === AUTO ? 'DAZUVO Auto' : label}${unavailable ? ' (unavailable)' : ''}. Change model`}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="dz-model__name">{label}</span>
        <IconChevron width={14} height={14} />
      </button>
      {open && (
        <div className="dz-model__pop">
          <ul
            ref={list}
            id={`${id}-list`}
            role="listbox"
            aria-label="Models"
            tabIndex={-1}
            aria-activedescendant={activeValue ? `${id}-${activeValue}` : undefined}
            onKeyDown={onKeyDown}
            className="dz-model__list"
          >
            {groups.map((g) => (
              <li key={g.label} role="presentation" className="dz-model__group">
                <p className="dz-model__group-label" aria-hidden="true">
                  {g.label}
                  {g.blurb && <span> · {g.blurb}</span>}
                </p>
                <ul role="group" aria-label={g.label}>
                  {g.entries.map((e) => (
                    <li
                      key={e.value}
                      id={`${id}-${e.value}`}
                      role="option"
                      aria-selected={e.value === value}
                      aria-disabled={!e.available || undefined}
                      data-active={e.value === activeValue ? '' : undefined}
                      className="dz-model__opt"
                      onClick={() => e.available && choose(e.value)}
                      onPointerMove={(ev) => {
                        // Scrolling or opening under a resting pointer isn't the person choosing.
                        if (ev.movementX === 0 && ev.movementY === 0) return;
                        const i = selectable.findIndex((x) => x.value === e.value);
                        if (i >= 0) setActive(i);
                      }}
                    >
                      <span className="dz-model__opt-main">
                        <span className="dz-model__opt-name">{e.name}</span>
                        {e.description && <span className="dz-model__opt-desc">{e.description}</span>}
                        {(e.intendedUse || e.chips.length > 0 || !e.available) && (
                          <span className="dz-model__opt-meta">
                            {e.locked && <span className="dz-tag">Paid plans</span>}
                            {!e.available && !e.locked && <span className="dz-tag dz-tag--warn">Unavailable right now</span>}
                            {e.intendedUse && <span>{e.intendedUse}</span>}
                            {e.chips.map((c) => (
                              <span key={c} className="dz-model__chip">
                                {c}
                              </span>
                            ))}
                          </span>
                        )}
                      </span>
                      {e.value === value && <IconCheck width={16} height={16} className="dz-model__check" />}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          <p className="dz-model__foot">
            Your choice applies to this conversation and becomes your default.
            {anyLocked && (
              <>
                {' '}
                Models marked “Paid plans” need a paid plan. <a href="/app/settings?tab=usage">See your plan</a>
              </>
            )}
          </p>
        </div>
      )}
    </div>
  );
}
