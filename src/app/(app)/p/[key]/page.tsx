import type { Metadata } from "next";
import { Board } from "@/components/board";
import { ProjectHeader } from "@/components/project-header";
import { getBoard } from "@/server/services/issues";
import { getProject } from "@/server/services/projects";
import { orNotFound, requireUser } from "@/server/session";

type Props = { params: Promise<{ key: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await orNotFound(getProject(await requireUser(), (await params).key))).name };
}

export default async function BoardPage({ params }: Props) {
  const user = await requireUser();
  const project = await orNotFound(getProject(user, (await params).key));
  const board = await getBoard(user, project.id);
  return (
    <div className="flex min-h-[calc(100dvh-3.5rem)] flex-col md:min-h-dvh">
      <ProjectHeader actor={user} project={project} tab="board" />
      <Board issues={board.issues} moreDone={board.moreDone} projectKey={project.key} readOnly={Boolean(project.archivedAt)} />
    </div>
  );
}
