/** Plain-language names for account and security events in the audit log. */
export const ACCOUNT_EVENT: Record<string, string> = {
  'mfa.enabled': 'Two-step verification turned on',
  'mfa.disabled': 'Two-step verification turned off',
  'mfa.reset_by_admin': 'Two-step verification reset by an administrator',
  'session.revoked': 'Signed out a device',
  'session.signed_out_others': 'Signed out all other devices',
  'session.signed_out_all': 'Signed out everywhere',
  'password.changed': 'Password changed',
  'email.change_requested': 'Email change requested',
  'avatar.updated': 'Profile picture changed',
  'avatar.removed': 'Profile picture removed',
  'account.exported': 'Account data downloaded',
  'account.deleted': 'Account deleted',
};
