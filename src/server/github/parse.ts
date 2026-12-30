export type IssueRef = { key: string; number: number };

const KEY = "([a-z][a-z0-9]{1,5})-([1-9]\\d{0,8})";
const CLOSING = "(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)";

const visible = (markdown: string) => markdown.replace(/<!--[\s\S]*?(-->|$)/g, " ");

function collect(text: string, pattern: RegExp) {
  const refs = new Map<string, IssueRef>();
  for (const match of text.matchAll(pattern)) {
    const ref = { key: match[1].toUpperCase(), number: Number(match[2]) };
    refs.set(`${ref.key}-${ref.number}`, ref);
  }
  return [...refs.values()];
}

/** Issues a pull request talks about, in its title, description or branch name. */
export function mentionedIssues(pr: { title: string; body: string | null; branch: string }): IssueRef[] {
  const text = `${pr.title}\n${visible(pr.body ?? "")}\n${pr.branch}`;
  return collect(text, new RegExp(`(?<![a-z0-9])${KEY}(?![a-z0-9])`, "gi"));
}

/** Issues a pull request says it finishes, such as "Fixes WEB-12". Hidden template comments do not count. */
export function closedIssues(pr: { title: string; body: string | null }): IssueRef[] {
  const text = `${pr.title}\n${visible(pr.body ?? "")}`;
  return collect(text, new RegExp(`(?<![a-z0-9-])${CLOSING}:?[ \\t]+${KEY}(?![a-z0-9])`, "gi"));
}
