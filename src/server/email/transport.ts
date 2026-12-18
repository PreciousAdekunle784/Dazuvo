import 'server-only';
import nodemailer, { type Transporter } from 'nodemailer';
import { smtpConfig } from '@/server/env';

export type DeliveryResult = { delivered: true } | { delivered: false; reason: 'not_configured' | 'failed' };

let cached: { key: string; transporter: Transporter } | undefined;

function transporter() {
  const cfg = smtpConfig();
  if (!cfg) return null;
  const key = `${cfg.host}:${cfg.port}:${cfg.user ?? ''}`;
  if (cached?.key !== key) {
    cached = {
      key,
      transporter: nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: cfg.user ? { user: cfg.user, pass: cfg.password ?? '' } : undefined,
      }),
    };
  }
  return { cfg, transporter: cached.transporter };
}

export function emailConfigured(): boolean {
  return smtpConfig() !== null;
}

/**
 * Sends one message. Reports what actually happened: never claims delivery
 * when SMTP is missing or the server refused the message.
 */
export async function sendMail(msg: { to: string; subject: string; html: string; text: string }): Promise<DeliveryResult> {
  const t = transporter();
  if (!t) return { delivered: false, reason: 'not_configured' };
  try {
    await t.transporter.sendMail({ from: t.cfg.from, ...msg });
    return { delivered: true };
  } catch (err) {
    console.error('[email] delivery failed:', err instanceof Error ? err.message : err);
    return { delivered: false, reason: 'failed' };
  }
}
