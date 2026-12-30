/** Finds @handles in a comment, ignoring code and things like email addresses. */
export function findMentions(markdown: string): string[] {
  const text = markdown.replace(/```[\s\S]*?(```|$)/g, " ").replace(/`[^`\n]*`/g, " ");
  const found = text.matchAll(/(?<![\w@./-])@([a-z0-9]+(?:-[a-z0-9]+)*)/gi);
  return [...new Set([...found].map((match) => match[1].toLowerCase()))];
}
