'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireActiveUser } from '@/server/auth/session';
import { REGION_CODES, timeZones } from '@/lib/regions';
import { DENSITIES, DENSITY_COOKIE, THEMES, THEME_COOKIE } from '@/lib/appearance';
import type { ActionState } from '@/lib/validation';

const generalSchema = z.object({
  locale: z.literal('en', 'DAZUVO is available in English only for now.'),
  region: z.union([z.literal(''), z.enum(REGION_CODES as [string, ...string[]], 'Choose a country or region from the list.')]),
  timezone: z.string().refine((v) => timeZones().includes(v), 'Choose a timezone from the list.'),
  date_format: z.enum(['dmy', 'mdy', 'ymd'], 'Choose a date format.'),
  time_format: z.enum(['12h', '24h'], 'Choose a clock format.'),
});

/** Language, region, timezone and how dates and times are written. */
export async function saveGeneralAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireActiveUser('/app/settings/general');
  const parsed = generalSchema.safeParse({
    locale: fd.get('locale') ?? '',
    region: fd.get('region') ?? '',
    timezone: fd.get('timezone') ?? '',
    date_format: fd.get('date_format') ?? '',
    time_format: fd.get('time_format') ?? '',
  });
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message;
    return { errors };
  }
  const v = parsed.data;
  const { error } = await supabase
    .from('profiles')
    .update({ locale: v.locale, region: v.region || null, timezone: v.timezone === 'UTC' ? null : v.timezone, date_format: v.date_format, time_format: v.time_format })
    .eq('id', profile.id);
  if (error) return { message: 'Your settings couldn’t be saved. Try again.' };
  revalidatePath('/app', 'layout');
  return { ok: true, message: 'Saved.' };
}

const appearanceSchema = z.object({
  theme: z.enum(THEMES),
  density: z.enum(DENSITIES),
  motion: z.enum(['system', 'reduce']),
});

const YEAR = 60 * 60 * 24 * 365;

/** Theme, density and motion. Mirrored in cookies so the next page paints in the right theme. */
export async function saveAppearanceAction(input: { theme: string; density: string; motion: string }): Promise<ActionState> {
  const { supabase, profile } = await requireActiveUser('/app/settings/appearance');
  const parsed = appearanceSchema.safeParse(input);
  if (!parsed.success) return { message: 'That choice isn’t available. Reload the page and try again.' };
  const { error } = await supabase.from('profiles').update(parsed.data).eq('id', profile.id);
  if (error) return { message: 'Your appearance settings couldn’t be saved. Try again.' };
  const jar = await cookies();
  const opts = { path: '/', maxAge: YEAR, sameSite: 'lax' as const, httpOnly: false, secure: process.env.NODE_ENV === 'production' };
  jar.set(THEME_COOKIE, parsed.data.theme, opts);
  jar.set(DENSITY_COOKIE, parsed.data.density, opts);
  revalidatePath('/app', 'layout');
  return { ok: true, message: 'Saved.' };
}

/** Brings this browser's appearance cookies in line with the profile (after a change on another device). */
export async function syncAppearanceAction(): Promise<void> {
  const { profile } = await requireActiveUser();
  const jar = await cookies();
  const opts = { path: '/', maxAge: YEAR, sameSite: 'lax' as const, httpOnly: false, secure: process.env.NODE_ENV === 'production' };
  jar.set(THEME_COOKIE, profile.theme, opts);
  jar.set(DENSITY_COOKIE, profile.density, opts);
}

/** In-app notifications that can be switched off. Account and security emails can't. */
export async function saveNotificationsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, profile } = await requireActiveUser('/app/settings/notifications');
  const usagePopups = fd.get('usage_popups') === 'on';
  const { error } = await supabase.from('profiles').update({ usage_popups: usagePopups }).eq('id', profile.id);
  if (error) return { message: 'Your notification settings couldn’t be saved. Try again.' };
  revalidatePath('/app', 'layout');
  return { ok: true, message: 'Saved' };
}
