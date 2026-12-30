import { MAX_ATTACHMENT_BYTES } from "./constants";

/** Uploads files one by one. Returns a message for each that failed. */
export async function uploadFiles(issueId: string, files: File[]): Promise<string[]> {
  const problems: string[] = [];
  for (const file of files) {
    if (file.size > MAX_ATTACHMENT_BYTES) {
      problems.push(`${file.name} is over 4 MB.`);
      continue;
    }
    const body = new FormData();
    body.set("file", file);
    try {
      const response = await fetch(`/api/issues/${issueId}/attachments`, { method: "POST", body });
      if (!response.ok) {
        const { error } = (await response.json().catch(() => ({}))) as { error?: string };
        problems.push(`${file.name}: ${error ?? "upload failed."}`);
      }
    } catch {
      problems.push(`${file.name}: could not reach the server.`);
    }
  }
  return problems;
}
