"use client";

import { useActionState } from "react";

import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { strings } from "@/lib/strings";
import type { ActionResult } from "@/server/auth/action";
import { saveHealthProfileAction } from "@/server/health/actions";

/** The editable subset the form renders; the server type is assignable. */
export type HealthFormValues = {
  bloodGroup: string | null;
  allergies: string | null;
  conditions: string | null;
  medicalAlerts: string | null;
  emergencyNotes: string | null;
};

const INPUT = "min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2";

/** Limits mirror the server schema, so a long paste fails visibly, not silently. */
const FIELDS: readonly {
  id: keyof HealthFormValues;
  label: string;
  maxLength: number;
  multiline?: boolean;
}[] = [
  { id: "bloodGroup", label: strings.health.bloodGroup, maxLength: 10 },
  { id: "medicalAlerts", label: strings.health.medicalAlerts, maxLength: 1000, multiline: true },
  { id: "allergies", label: strings.health.allergies, maxLength: 1000, multiline: true },
  { id: "conditions", label: strings.health.conditions, maxLength: 2000, multiline: true },
  { id: "emergencyNotes", label: strings.health.emergencyNotes, maxLength: 1000, multiline: true },
];

function Field({
  id,
  label,
  defaultValue,
  maxLength,
  multiline = false,
}: {
  id: "bloodGroup" | "allergies" | "conditions" | "medicalAlerts" | "emergencyNotes";
  label: string;
  defaultValue: string | null;
  maxLength: number;
  multiline?: boolean;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {multiline ? (
        <textarea
          id={id}
          name={id}
          rows={3}
          maxLength={maxLength}
          defaultValue={defaultValue ?? ""}
          className={INPUT}
        />
      ) : (
        <input
          id={id}
          name={id}
          maxLength={maxLength}
          defaultValue={defaultValue ?? ""}
          className={INPUT}
        />
      )}
    </div>
  );
}

/** The health profile form, shown to `health.write` holders on the Health tab. */
export function HealthForm({
  childId,
  values,
}: {
  childId: string;
  values: HealthFormValues | null;
}) {
  const [state, formAction, pending] = useActionState(
    (_previous: ActionResult<{ childId: string }> | null, formData: FormData) =>
      saveHealthProfileAction(formData),
    null,
  );

  return (
    <form action={formAction} aria-busy={pending} className="max-w-xl space-y-4">
      <input type="hidden" name="childId" value={childId} />

      {state && !state.ok ? <Alert tone="error">{state.error.message}</Alert> : null}
      {state?.ok ? <Alert tone="success">{strings.health.saved}</Alert> : null}

      {FIELDS.map((field) => (
        <Field
          key={field.id}
          id={field.id}
          label={field.label}
          defaultValue={values?.[field.id] ?? null}
          maxLength={field.maxLength}
          multiline={field.multiline}
        />
      ))}

      <Button type="submit" className="h-11" disabled={pending}>
        {pending ? strings.health.saving : strings.health.save}
      </Button>
    </form>
  );
}
