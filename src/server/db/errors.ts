import "server-only";

/**
 * Postgres error codes from Drizzle. The driver wraps errors, so the code can
 * sit on the error itself or on its `cause` (M1, M6-02).
 */
export function postgresErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;

  const code = (error as { code?: unknown }).code;
  if (typeof code === "string") return code;

  const cause = (error as { cause?: unknown }).cause;
  if (typeof cause === "object" && cause !== null) {
    const causeCode = (cause as { code?: unknown }).code;
    if (typeof causeCode === "string") return causeCode;
  }
  return undefined;
}

/** A unique-key conflict, e.g. a retried upload of the same row. */
export function isUniqueViolation(error: unknown): boolean {
  return postgresErrorCode(error) === "23505";
}
