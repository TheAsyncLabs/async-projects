/** Splits "WEB-12" (any case) into its project key and number. */
export function parseIssueRef(ref: string): { key: string; number: number } | null {
  const match = /^([a-z][a-z0-9]{1,5})-([1-9]\d{0,8})$/i.exec(ref);
  return match ? { key: match[1].toUpperCase(), number: Number(match[2]) } : null;
}
