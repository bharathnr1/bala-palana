/**
 * Where to land after sign-in. Only same-origin absolute paths are allowed,
 * so a crafted `?next=` can never bounce a user to another site.
 */
export function safeNextPath(value: string | null | undefined): string {
  // WHATWG URL treats "\" as "/" for special schemes, so "/\evil.example"
  // would otherwise resolve to https://evil.example/.
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/";
  }
  return value;
}
