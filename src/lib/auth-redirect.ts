/**
 * Where to land after sign-in. Only same-origin absolute paths are allowed,
 * so a crafted `?next=` can never bounce a user to another site.
 */
export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
}