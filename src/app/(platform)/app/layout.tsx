import { cookies } from "next/headers";
import { requireWorkspace } from "@/server/auth/session";
import { loadCatalog } from "@/server/ai/provider";
import { listConversations } from "@/features/intelligence/queries";
import { Shell } from "@/features/workspace/Shell";
import { loadUsageSnapshot } from "@/server/billing/usageStatus";
import { AppearanceSync } from "@/features/account/PreferenceForms";
import { asDensity, asTheme } from "@/lib/appearance";
import { avatarSrc } from "@/lib/avatar";

export default async function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { supabase, profile, workspace, role, workspaces } =
    await requireWorkspace();
  const [recent, jar, ai, usage] = await Promise.all([
    listConversations(supabase, workspace.id, { limit: 8 }),
    cookies(),
    loadCatalog(supabase, profile),
    loadUsageSnapshot(supabase, { workspaceId: workspace.id, userId: profile.id }),
  ]);
  return (
    <>
      <AppearanceSync theme={asTheme(profile.theme)} density={asDensity(profile.density)} />
      <Shell
        user={{
          name: profile.display_name || profile.full_name,
          email: profile.email,
          isAdmin: profile.platform_role === "admin",
          avatar: avatarSrc(profile),
          usagePopups: profile.usage_popups,
        }}
        workspace={{ id: workspace.id, name: workspace.name, role }}
        workspaces={workspaces}
        recent={recent.map((c) => ({
          id: c.id,
          title: c.title,
          mode: c.mode,
          saved: c.saved,
        }))}
        ai={ai}
        usage={usage}
        motion={profile.motion === "reduce" ? "reduce" : "system"}
        initialRail={jar.get("dz_rail")?.value === "1"}
      >
        {children}
      </Shell>
    </>
  );
}
