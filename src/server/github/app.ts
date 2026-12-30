import { App } from "@octokit/app";
import { AppError } from "../errors";

export type Repo = { id: number; fullName: string; installationId: number };

export const isGitHubAppConfigured = () => Boolean(process.env.GITHUB_APP_ID && process.env.GITHUB_APP_PRIVATE_KEY);

function githubApp() {
  if (!isGitHubAppConfigured()) throw new AppError("The GitHub App is not set up yet. See the README.", 503);
  return new App({
    appId: process.env.GITHUB_APP_ID!,
    // Most dashboards store the key on one line, with \n written out.
    privateKey: process.env.GITHUB_APP_PRIVATE_KEY!.replace(/\\n/g, "\n"),
  });
}

/** Every repo the App has been installed on. */
export async function listInstalledRepos(): Promise<Repo[]> {
  const app = githubApp();
  const repos: Repo[] = [];
  for await (const { installation } of app.eachInstallation.iterator())
    for await (const { repository } of app.eachRepository.iterator({ installationId: Number(installation.id) }))
      repos.push({ id: Number(repository.id), fullName: repository.full_name, installationId: Number(installation.id) });
  return repos.sort((a, b) => a.fullName.localeCompare(b.fullName));
}
