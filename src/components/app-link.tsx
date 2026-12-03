import Link from "next/link";
import type { ComponentProps } from "react";

/**
 * Every signed-in route is dynamic and auth-gated, so a viewport prefetch runs
 * the session and database work for a loading shell that is thrown away. On a
 * list screen that is one server render per row. Default to no prefetch; a
 * caller can still opt in for a cheap destination.
 */
export function AppLink({ prefetch = false, ...props }: ComponentProps<typeof Link>) {
  return <Link prefetch={prefetch} {...props} />;
}