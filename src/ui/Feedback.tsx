import type { ReactNode } from 'react';

export function Notice({ tone = 'info', children, title }: { tone?: 'info' | 'error' | 'warn' | 'success'; title?: string; children?: ReactNode }) {
  return (
    <div className={`notice ${tone !== 'info' ? `notice--${tone}` : ''}`} role={tone === 'error' ? 'alert' : 'status'}>
      <span className="notice__dot" aria-hidden="true" />
      <div>
        {title && <strong>{title} </strong>}
        {children}
      </div>
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty__title">{title}</p>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

const statusText: Record<string, string> = {
  pending_verification: 'Unverified',
  active: 'Active',
  waitlisted: 'Waitlisted',
  suspended: 'Suspended',
  planned: 'Planned',
  on_hold: 'On hold',
  completed: 'Completed',
  archived: 'Archived',
  pending: 'Uploading',
  ready: 'Ready',
  revoked: 'Revoked',
  expired: 'Expired',
  exhausted: 'Used up',
  valid: 'Live',
};

export function StatusPill({ status }: { status: string }) {
  const tone =
    status === 'pending_verification' ? 'pending' : status === 'expired' || status === 'exhausted' ? 'plain' : status === 'valid' ? 'active' : status;
  return <span className={`pill pill--${tone}`}>{statusText[status] ?? status.replace(/_/g, ' ')}</span>;
}

export function PageHead({ eyebrow, title, children, actions }: { eyebrow?: string; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="page-head__text">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 className="display-2">{title}</h1>
        {children && <p className="muted">{children}</p>}
      </div>
      {actions && <div className="page-head__actions">{actions}</div>}
    </header>
  );
}
