import { redirect } from 'next/navigation';

/** The team page moved into Workspace → Members. Query strings (?invite=1, ?email=…) are kept. */
export default async function TeamRedirect({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const qs = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === 'string')).toString();
  redirect(`/app/workspace/members${qs ? `?${qs}` : ''}`);
}
