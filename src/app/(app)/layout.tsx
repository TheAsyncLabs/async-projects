import { Shell } from "@/components/shell";
import { RefreshOnFocus } from "@/components/ui";
import { countUnreadMentions } from "@/server/services/comments";
import { listProjects } from "@/server/services/projects";
import { requireUser } from "@/server/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [projects, unread] = await Promise.all([listProjects(user), countUnreadMentions(user)]);
  return (
    <Shell
      user={{ id: user.id, name: user.name, handle: user.handle, image: user.image, role: user.role }}
      projects={projects.map(({ key, name, private: isPrivate }) => ({ key, name, isPrivate }))}
      unread={unread}
    >
      <RefreshOnFocus />
      {children}
    </Shell>
  );
}
