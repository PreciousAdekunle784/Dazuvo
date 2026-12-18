import 'server-only';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export type EmailContent = {
  subject: string;
  preheader: string;
  heading: string;
  paragraphs: string[];
  cta?: { label: string; href: string };
  footnote: string;
};

/** Same layout as the Supabase Auth templates in supabase/templates. All input is escaped. */
export function renderEmail(c: EmailContent, siteUrl: string): { html: string; text: string } {
  const p = (t: string) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#33373d;">${esc(t)}</p>`;
  const cta = c.cta
    ? `<tr><td style="padding:16px 36px 8px;"><a href="${esc(c.cta.href)}" style="display:inline-block;background:#16181c;color:#ffffff;font-family:Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;text-decoration:none;padding:13px 22px;border-radius:8px;">${esc(c.cta.label)}</a></td></tr>
<tr><td style="padding:16px 36px 0;font-family:Helvetica,Arial,sans-serif;font-size:13px;line-height:1.6;color:#5c6168;">If the button does not work, copy this link into your browser:<br><a href="${esc(c.cta.href)}" style="color:#16181c;word-break:break-all;">${esc(c.cta.href)}</a></td></tr>`
    : '';
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(c.heading)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f1;"><div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(c.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f1;"><tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e3e3de;border-radius:12px;">
<tr><td style="padding:32px 36px 8px;"><img src="${esc(siteUrl)}/brand/dazuvo-logo.png" width="120" height="23" alt="DAZUVO" style="display:block;border:0;"></td></tr>
<tr><td style="padding:24px 36px 8px;font-family:Helvetica,Arial,sans-serif;color:#16181c;"><h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;font-weight:600;letter-spacing:-0.01em;">${esc(c.heading)}</h1>${c.paragraphs.map(p).join('')}</td></tr>
${cta}
<tr><td style="padding:24px 36px 32px;font-family:Helvetica,Arial,sans-serif;font-size:13px;line-height:1.6;color:#5c6168;">${esc(c.footnote)}</td></tr>
</table><p style="margin:20px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:12px;color:#8a8f96;">DAZUVO · This is an automated account message.</p>
</td></tr></table></body></html>`;
  const text = [c.heading, '', ...c.paragraphs, ...(c.cta ? ['', `${c.cta.label}: ${c.cta.href}`] : []), '', c.footnote].join('\n');
  return { html, text };
}
