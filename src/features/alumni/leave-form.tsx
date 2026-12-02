"use client";

import Link from "next/link";
import { useActionState } from "react";

import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { strings } from "@/lib/strings";
import type { ActionResult } from "@/server/auth/action";

const INPUT = "h-11 w-full rounded-lg border border-input bg-background px-3";

/**
 * The "mark as alumna / withdrawn" form (M8-04). It records the leaving date,
 * the reason and, once she is an alumna, her own contact details. The journey
 * and history stay attached to the same child record (D5).
 */
export function LeaveForm({
  action,
  values,
  cancelHref,
}: {
  action: (formData: FormData) => Promise<ActionResult<unknown>>;
  values: {
    id: string;
    stage: "alumna" | "withdrawn";
    leftOn: string;
    reason: string;
    ownPhone: string;
    ownEmail: string;
  };
  cancelHref: string;
}) {
  const [state, formAction, pending] = useActionState(
    (_previous: ActionResult<unknown> | null, formData: FormData) => action(formData),
    null,
  );

  const errors = state && !state.ok ? (state.error.fieldErrors ?? {}) : {};
  const message = state && !state.ok ? state.error.message : null;

  return (
    <form action={formAction} aria-busy={pending} className="max-w-2xl space-y-4">
      <input type="hidden" name="id" value={values.id} />

      {message ? <Alert tone="error">{message}</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="stage" className="text-sm font-medium">
            {strings.children.fields.stage}
          </label>
          <select id="stage" name="stage" defaultValue={values.stage} className={INPUT}>
            <option value="alumna">{strings.children.stage.alumna}</option>
            <option value="withdrawn">{strings.children.stage.withdrawn}</option>
          </select>
          {errors.stage?.[0] ? (
            <p role="alert" className="text-destructive text-xs">
              {errors.stage[0]}
            </p>
          ) : null}
        </div>

        <div className="space-y-1">
          <label htmlFor="leftOn" className="text-sm font-medium">
            {strings.alumni.leftOn}
          </label>
          <input
            id="leftOn"
            name="leftOn"
            type="date"
            defaultValue={values.leftOn}
            className={INPUT}
          />
          {errors.leftOn?.[0] ? (
            <p role="alert" className="text-destructive text-xs">
              {errors.leftOn[0]}
            </p>
          ) : null}
        </div>

        <div className="space-y-1">
          <label htmlFor="ownPhone" className="text-sm font-medium">
            {strings.children.leave.ownPhone}
          </label>
          <input
            id="ownPhone"
            name="ownPhone"
            type="tel"
            maxLength={30}
            defaultValue={values.ownPhone}
            className={INPUT}
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="ownEmail" className="text-sm font-medium">
            {strings.children.leave.ownEmail}
          </label>
          <input
            id="ownEmail"
            name="ownEmail"
            type="email"
            maxLength={200}
            defaultValue={values.ownEmail}
            className={INPUT}
          />
          {errors.ownEmail?.[0] ? (
            <p role="alert" className="text-destructive text-xs">
              {errors.ownEmail[0]}
            </p>
          ) : null}
        </div>
      </div>

      <div className="space-y-1">
        <label htmlFor="reason" className="text-sm font-medium">
          {strings.children.leave.reason}
        </label>
        <textarea
          id="reason"
          name="reason"
          rows={2}
          maxLength={300}
          defaultValue={values.reason}
          className="border-input bg-background w-full rounded-lg border p-3"
        />
      </div>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" className="h-11" loading={pending}>
          {pending ? strings.children.leave.saving : strings.children.leave.save}
        </Button>
        <Button asChild variant="ghost" className="h-11">
          <Link href={cancelHref}>{strings.children.cancel}</Link>
        </Button>
      </div>
    </form>
  );
}
