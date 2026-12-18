/** A short greeting for the local hour, with the person's first name when known. */
export function greetingFor(hour: number, name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? '';
  const part = hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 17 ? 'Good afternoon' : hour >= 17 && hour < 22 ? 'Good evening' : 'Hello';
  return first ? `${part}, ${first}.` : `${part}.`;
}

/** The hour in a time zone, or null when the zone isn't valid. */
export function hourIn(timeZone: string | undefined, now = new Date()): number | null {
  if (!timeZone) return null;
  try {
    if (timeZone.includes('%')) timeZone = decodeURIComponent(timeZone);
    const h = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(now);
    return Number(h);
  } catch {
    return null;
  }
}
