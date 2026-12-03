/** Feedback voice notes stop at three minutes (M1-02, 04-ui-spec § RecordButton). */
export const MAX_FEEDBACK_SECONDS = 180;

export const FEEDBACK_STATUSES = ["new", "triaged", "done"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

/**
 * What the recorder knows about the page it was opened from, stored as JSON in
 * `feedback.page_context` so the admin sees where the note came from (M1-02).
 */
export type PageContext = { route: string; childId?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Hand-rolled because this module is imported by the recorder on every screen:
 * a schema library here put ~30 KB gzipped of validation into the shared client
 * bundle. Server actions still validate their own inputs with Zod.
 */
function parsePageContext(raw: unknown): PageContext | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { route, childId } = raw as { route?: unknown; childId?: unknown };
  if (typeof route !== "string" || route.length === 0 || route.length > 300) return undefined;
  if (childId === undefined) return { route };
  if (typeof childId !== "string" || !UUID.test(childId)) return undefined;
  return { route, childId };
}

/** The readable route for a stored page context; old plain paths still work. */
export function pageContextLabel(value: string | null | undefined): string {
  if (!value) return "";
  try {
    const parsed = parsePageContext(JSON.parse(value));
    if (parsed) return parsed.route;
  } catch {
    // Not JSON: fall through to the value as stored.
  }
  return value;
}

/** Seconds as `m:ss`, for the recorder timer and the feedback list. */
export function formatDuration(seconds: number | null | undefined): string {
  const total = Math.max(0, Math.round(seconds ?? 0));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

const CHILD_ROUTE =
  /^\/children\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/;

/** The child a route is about, when the recorder opens on a profile (M1-02). */
export function childIdFromPath(pathname: string): string | undefined {
  return CHILD_ROUTE.exec(pathname)?.[1];
}
