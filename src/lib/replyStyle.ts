/** How a person likes DAZUVO's replies (Settings → AI preferences). */
export const RESPONSE_STYLES = {
  balanced: { label: 'Balanced', hint: 'DAZUVO’s standard: clear and practical.' },
  direct: { label: 'Direct', hint: 'The answer first, with little preamble.' },
  detailed: { label: 'Detailed', hint: 'Reasoning, steps and examples included.' },
  friendly: { label: 'Friendly', hint: 'Warm and conversational.' },
  formal: { label: 'Formal', hint: 'Professional and measured, suitable to share.' },
} as const;
export type ResponseStyle = keyof typeof RESPONSE_STYLES;

export const RESPONSE_LENGTHS = {
  auto: { label: 'Fit the question', hint: 'Short for simple questions, longer when it needs it.' },
  short: { label: 'Short', hint: 'A few sentences or a brief list where possible.' },
  long: { label: 'Thorough', hint: 'Complete answers, even for simple questions.' },
} as const;
export type ResponseLength = keyof typeof RESPONSE_LENGTHS;

export const asStyle = (v: unknown): ResponseStyle => (typeof v === 'string' && v in RESPONSE_STYLES ? (v as ResponseStyle) : 'balanced');
export const asLength = (v: unknown): ResponseLength => (typeof v === 'string' && v in RESPONSE_LENGTHS ? (v as ResponseLength) : 'auto');

const STYLE_TEXT: Record<ResponseStyle, string | null> = {
  balanced: null,
  direct: 'Lead with the answer. Skip preamble, restating the question and closing offers of further help.',
  detailed: 'Explain your reasoning and include the steps and a concrete example where they help.',
  friendly: 'Use a warm, conversational tone, while staying accurate and useful.',
  formal: 'Use a formal, professional tone suitable for sharing with colleagues or clients.',
};
const LENGTH_TEXT: Record<ResponseLength, string | null> = {
  auto: null,
  short: 'Keep replies short: a few sentences or a brief list, unless the person asks for more.',
  long: 'Give thorough, complete replies, covering the important details and caveats.',
};

/**
 * The part of the system prompt that carries the person's reply preferences, or
 * null for the defaults. It goes after DAZUVO's own instructions, so it shapes
 * tone and length without overriding safety or accuracy rules.
 */
export function replyStyleBlock(style: unknown, length: unknown): string | null {
  const lines = [STYLE_TEXT[asStyle(style)], LENGTH_TEXT[asLength(length)]].filter(Boolean);
  return lines.length ? `# How this person likes replies\n${lines.join('\n')}` : null;
}
