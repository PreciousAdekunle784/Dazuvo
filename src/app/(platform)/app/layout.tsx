import { cookies } from "next/headers";
import { requireWorkspace } from "@/server/auth/session";
import { loadCatalog } from "@/server/ai/provider";
import { listConversations } from "@/features/intelligence/queries";
import { Shell } from "@/features/workspace/Shell";

export default async function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { supabase, profile, workspace, role, workspaces } =
    await requireWorkspace();
  const [recent, jar, ai] = await Promise.all([
    listConversations(supabase, workspace.id, { limit: 8 }),
    cookies(),
    loadCatalog(supabase, profile),
  ]);
  return (
    <>
      <Shell
        user={{
          name: profile.full_name,
          email: profile.email,
          isAdmin: profile.platform_role === "admin",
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
        motion={profile.motion === "reduce" ? "reduce" : "system"}
        initialRail={jar.get("dz_rail")?.value === "1"}
      >
        {children}
      </Shell>
    </>
  );
}
