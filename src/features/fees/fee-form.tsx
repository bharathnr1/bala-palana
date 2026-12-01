"use client";

import { useActionState, useEffect, useRef } from "react";

import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { strings } from "@/lib/strings";
import type { ActionResult } from "@/server/auth/action";
import { createFeeAction } from "@/server/fees/actions";

const INPUT = "min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2";

/** Adds one due amount to the child's record (M7-02, D11). */
export function FeeForm({ childId, academicYear }: { childId: string; academicYear: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState(
    (_previous: ActionResult<{ id: string; childId: string }> | null, formData: FormData) =>
      createFeeAction(formData),
    null,
  );

  useEffect(() => {
    if (state?.ok) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={formAction} aria-busy={pending} className="max-w-xl space-y-3">
      <input type="hidden" name="childId" value={childId} />

      {state && !state.ok ? <Alert tone="error">{state.error.message}</Alert> : null}
      {state?.ok ? <Alert tone="success">{strings.fees.tab.saved}</Alert> : null}

      <div className="space-y-1">
        <label htmlFor="fee-description" className="text-sm font-medium">
          {strings.fees.tab.description}
        </label>
        <input
          id="fee-description"
          name="description"
          required
          maxLength={500}
          className={INPUT}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <label htmlFor="fee-amount" className="text-sm font-medium">
            {strings.fees.tab.amount}
          </label>
          <input
            id="fee-amount"
            name="amount"
            required
            inputMode="decimal"
            className={INPUT}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="fee-year" className="text-sm font-medium">
            {strings.fees.tab.academicYear}
          </label>
          <input
            id="fee-year"
            name="academicYear"
            required
            defaultValue={academicYear}
            pattern="[0-9]{4}-[0-9]{2}"
            className={INPUT}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="fee-due" className="text-sm font-medium">
            {strings.fees.tab.dueOn}
          </label>
          <input id="fee-due" name="dueOn" type="date" className={INPUT} />
        </div>
      </div>

      <Button type="submit" className="h-11" disabled={pending}>
        {pending ? strings.fees.tab.saving : strings.fees.tab.save}
      </Button>
    </form>
  );
}
