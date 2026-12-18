import 'server-only';
import { siteUrl } from '@/lib/site';
import { renderEmail, type EmailContent } from './layout';
import { sendMail, type DeliveryResult } from './transport';

/**
 * The single entry point for notifications. Each function maps an event to a
 * message; later channels (in-app, digest) can be added here without touching callers.
 */
async function deliver(to: string, content: EmailContent): Promise<DeliveryResult> {
  const { html, text } = renderEmail(content, siteUrl());
  return sendMail({ to, subject: content.subject, html, text });
}

const first = (name?: string | null) => (name?.trim() ? name.trim().split(/\s+/)[0] : 'there');

export function notifyWaitlisted(to: string, name?: string | null) {
  return deliver(to, {
    subject: 'You’re on the DAZUVO waitlist',
    preheader: 'Your email is confirmed. We’ll email you when your access opens.',
    heading: 'You’re on the waitlist',
    paragraphs: [
      `Hi ${first(name)}, your email is confirmed and your account is reserved.`,
      'Early-access places are limited right now, so your account is on the waitlist. We’ll email you as soon as it’s activated. There’s nothing else you need to do.',
    ],
    footnote: 'You can sign in at any time to check your status.',
  });
}

export function notifyAccessGranted(to: string, name?: string | null) {
  return deliver(to, {
    subject: 'Your DAZUVO access is ready',
    preheader: 'Your account is active. Sign in to set up your workspace.',
    heading: 'Your access is ready',
    paragraphs: [`Hi ${first(name)}, your DAZUVO account is now active.`, 'Sign in to set up your workspace and Business Brain.'],
    cta: { label: 'Sign in', href: `${siteUrl()}/login` },
    footnote: 'If you didn’t create a DAZUVO account, you can ignore this email.',
  });
}

export function notifyPlatformInvitation(to: string, link: string, expiresAt?: string | null) {
  return deliver(to, {
    subject: 'You’re invited to DAZUVO',
    preheader: 'Use this invitation to create your DAZUVO account.',
    heading: 'You’re invited to DAZUVO',
    paragraphs: [
      'You’ve been invited to create a DAZUVO account. The link below holds your invitation.',
      ...(expiresAt ? [`The invitation expires on ${new Date(expiresAt).toUTCString()}.`] : []),
    ],
    cta: { label: 'Accept invitation', href: link },
    footnote: 'If you weren’t expecting this invitation, you can ignore this email.',
  });
}

export function notifyWorkspaceInvitation(to: string, workspace: string, inviter: string, link: string) {
  return deliver(to, {
    subject: `${inviter} invited you to ${workspace} on DAZUVO`,
    preheader: `Join the ${workspace} workspace on DAZUVO.`,
    heading: `Join ${workspace}`,
    paragraphs: [
      `${inviter} invited you to the ${workspace} workspace on DAZUVO.`,
      'Sign in with this email address (or create an account with it) to accept. The invitation expires in 14 days.',
    ],
    cta: { label: 'Accept invitation', href: link },
    footnote: 'If you weren’t expecting this, you can ignore this email.',
  });
}

export function notifyDuplicateRegistration(to: string) {
  return deliver(to, {
    subject: 'Someone tried to register with your email',
    preheader: 'An account already exists for this email address.',
    heading: 'You already have an account',
    paragraphs: [
      'Someone, probably you, just tried to create a DAZUVO account with this email address. An account already exists, so nothing was changed.',
      'If you’ve forgotten your password, you can reset it from the sign-in page.',
    ],
    cta: { label: 'Sign in', href: `${siteUrl()}/login` },
    footnote: 'If this wasn’t you, no action is needed. Your account is unchanged.',
  });
}

export function notifySuspended(to: string) {
  return deliver(to, {
    subject: 'Your DAZUVO account has been suspended',
    preheader: 'Access to your DAZUVO account has been suspended.',
    heading: 'Your account is suspended',
    paragraphs: ['An administrator has suspended access to your DAZUVO account. You won’t be able to sign in while it is suspended.'],
    footnote: 'If you think this is a mistake, reply to the person who manages your access.',
  });
}

export function notifyReactivated(to: string, name?: string | null) {
  return deliver(to, {
    subject: 'Your DAZUVO account is active again',
    preheader: 'Access to your DAZUVO account has been restored.',
    heading: 'Your account is active again',
    paragraphs: [`Hi ${first(name)}, access to your DAZUVO account has been restored.`],
    cta: { label: 'Sign in', href: `${siteUrl()}/login` },
    footnote: 'If you didn’t expect this email, sign in and review your account.',
  });
}
