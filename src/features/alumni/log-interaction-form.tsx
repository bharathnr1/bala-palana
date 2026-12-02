"use client";

import { useActionState } from "react";

import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { todayISO } from "@/lib/dates";
import { strings } from "@/lib/strings";
import type { ActionResult } from "@/server/auth/action";

const INPUT = "h-11 w-full rounded-lg border border-input bg-background px-3";

/**
 * Logs one alumni interaction (M8-04): a mode from the lookup, a date and an
 * optional note. It posts to the shared entry writer, so the interaction shows
 * on the Journey timeline like every other entry.
 */
export function LogInteractionForm({
  action,
  childId,
  modes,
}: {
  action: (formData: FormData) => Promise<ActionResult<unknown>>;
  childId: string;
  modes: { key: string; label: string }[];
}) {
  const [state, formAction, pending] = useActionState(
    (_previous: ActionResult<unknown> | null, formData: FormData) => action(formData),
    null,
  );

  const errors = state && !state.ok ? (state.error.fieldErrors ?? {}) : {};

  return (
    <form action={formAction} aria-busy={pending} className="border-border space-y-3 border-t pt-3">
      <input type="hidden" name="childId" value={childId} />

      {state?.ok ? <Alert tone="success">{strings.alumni.logged}</Alert> : null}
      {state && !state.ok ? <Alert tone="error">{state.error.message}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor={`mode-${childId}`} className="text-sm font-medium">
            {strings.alumni.mode}
          </label>
          <select id={`mode-${childId}`} name="modeKey" required defaultValue="" className={INPUT}>
            <option value="" disabled>
              {strings.alumni.mode}
            </option>
            {modes.map((mode) => (
              <option key={mode.key} value={mode.key}>
                {mode.label}
              </option>
            ))}
          </select>
          {errors.modeKey?.[0] ? (
            <p role="alert" className="text-destructive text-xs">
              {errors.modeKey[0]}
            </p>
          ) : null}
        </div>

        <div className="space-y-1">
          <label htmlFor={`date-${childId}`} className="text-sm font-medium">
            {strings.alumni.date}
          </label>
          <input
            id={`date-${childId}`}
            name="occurredAt"
            type="date"
            defaultValue={todayISO()}
            className={INPUT}
          />
          {errors.occurredAt?.[0] ? (
            <p role="alert" className="text-destructive text-xs">
              {errors.occurredAt[0]}
            </p>
          ) : null}
        </div>
      </div>

      <div className="space-y-1">
        <label htmlFor={`note-${childId}`} className="text-sm font-medium">
          {strings.alumni.note}
        </label>
        <textarea
          id={`note-${childId}`}
          name="note"
          rows={2}
          maxLength={2000}
          className="border-input bg-background w-full rounded-lg border p-3"
        />
      </div>

      <Button type="submit" className="h-11" loading={pending}>
        {pending ? strings.alumni.saving : strings.alumni.save}
      </Button>
    </form>
  );
}
