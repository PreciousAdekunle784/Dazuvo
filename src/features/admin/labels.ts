import { ACCOUNT_EVENT } from '@/lib/accountEvents';

export const PLATFORM_ACTION: Record<string, string> = {
  'user.registered': 'Registered',
  'user.status_resolved': 'Access decided after verification',
  'user.suspended': 'Suspended an account',
  'user.reactivated': 'Reactivated an account',
  'user.activated': 'Granted access',
  'user.waitlisted': 'Moved to the waitlist',
  'user.unsuspended': 'Lifted a suspension (awaiting verification)',
  'waitlist.released': 'Released people from the waitlist',
  'registration.settings_changed': 'Changed registration settings',
  'invitation.created': 'Created an invitation',
  'invitation.revoked': 'Revoked an invitation',
  'invitation.updated': 'Changed an invitation',
  'admin.granted': 'Granted platform admin',
  'admin.revoked': 'Removed platform admin',
  ...ACCOUNT_EVENT,
};

export const MODE_LABEL: Record<string, string> = {
  open: 'Open',
  controlled: 'Controlled Early Access',
  invite_only: 'Invite-only',
};

export const ERROR_TEXT: Record<string, string> = {
  invalid: 'That request wasn’t valid.',
  cannot_change_own_status: 'You can’t change your own account status.',
  not_verified: 'This person hasn’t verified their email yet, so they can’t be given access.',
  not_found: 'That account no longer exists.',
  invalid_status: 'That status can’t be set for this account.',
  failed: 'The change couldn’t be made. Try again.',
};

export function inviteState(i: { revoked_at: string | null; expires_at: string | null; max_uses: number | null; use_count: number }) {
  if (i.revoked_at) return 'revoked';
  if (i.expires_at && new Date(i.expires_at) <= new Date()) return 'expired';
  if (i.max_uses !== null && i.use_count >= i.max_uses) return 'exhausted';
  return 'valid';
}
