import { initialsOf } from "@/lib/children";
import { cn } from "@/lib/utils";

/**
 * A child's round avatar with an initials fallback (04-ui-spec § Look and
 * feel). `photoUrl` is a short-lived signed link minted by the caller (M6-02).
 */
export function ChildAvatar({
  name,
  photoUrl,
  className,
}: {
  name: string;
  photoUrl?: string | null;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "bg-secondary text-secondary-foreground flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full text-sm font-semibold",
        className,
      )}
    >
      {photoUrl ? (
        // Signed Supabase URLs carry their own host, so the optimizer cannot
        // cache them; a plain img is the right tool here.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoUrl} alt="" className="size-full object-cover" />
      ) : (
        initialsOf(name)
      )}
    </span>
  );
}
