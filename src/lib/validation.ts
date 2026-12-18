import { z } from 'zod';

export const TERMS_VERSION = '2026-12-draft';

const email = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Enter your email address.')
  .max(320, 'That email address is too long.')
  .pipe(z.email('Enter a complete email address, like name@company.com.'));

/** Mirrors the Supabase Auth policy (minimum 10, upper, lower, digit). Auth enforces it too. */
export const password = z
  .string()
  .min(10, 'Use at least 10 characters.')
  .max(128, 'Use 128 characters or fewer.')
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v), 'Include both upper- and lower-case letters.')
  .refine((v) => /\d/.test(v), 'Include at least one number.');

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(1, 'Enter your full name.').max(120, 'Use 120 characters or fewer.'),
    email,
    password,
    confirmPassword: z.string(),
    terms: z.literal('on', { error: 'Accept the Terms and Privacy Policy to continue.' }),
    invite: z.string().trim().max(128).optional(),
  })
  .refine((v) => v.password === v.confirmPassword, { path: ['confirmPassword'], message: 'The passwords don’t match.' });

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Enter your password.').max(128),
  next: z.string().optional(),
});

export const emailOnlySchema = z.object({ email });

export const resetSchema = z
  .object({ password, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, { path: ['confirmPassword'], message: 'The passwords don’t match.' });

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

export const url = z
  .string()
  .trim()
  .max(300)
  .transform((v) => (v && !/^https?:\/\//i.test(v) ? `https://${v}` : v))
  .refine((v) => v === '' || /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(v), 'Enter a valid web address, like example.com.')
  .transform((v) => (v === '' ? null : v));

export const text = optionalText;

export const workspaceNameSchema = z.string().trim().min(1, 'Name your workspace.').max(80, 'Use 80 characters or fewer.');

export const hexColor = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^#[0-9a-f]{6}$/, 'Use a 6-digit hex colour, like #82ea0e.');

export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export type ActionState = {
  ok?: boolean;
  message?: string;
  errors?: Record<string, string>;
  values?: Record<string, string>;
};
