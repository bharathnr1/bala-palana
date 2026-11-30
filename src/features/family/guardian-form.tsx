"use client";

import { useActionState } from "react";

import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { strings } from "@/lib/strings";
import type { ActionResult } from "@/server/auth/action";
import { updateGuardianAction } from "@/server/family/actions";

export type GuardianValues = {
  id: string;
  name: string;
  phone: string | null;
  altPhone: string | null;
  email: string | null;
  address: string | null;
  occupation: string | null;
  skills: string | null;
  interests: string | null;
  sevaInvolvement: string | null;
  notes: string | null;
};

const INPUT = "min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2";

const FIELDS: readonly {
  id: keyof Omit<GuardianValues, "id">;
  label: string;
  maxLength: number;
  multiline?: boolean;
}[] = [
  { id: "name", label: strings.family.fields.name, maxLength: 200 },
  { id: "phone", label: strings.family.fields.phone, maxLength: 30 },
  { id: "altPhone", label: strings.family.fields.altPhone, maxLength: 30 },
  { id: "email", label: strings.family.fields.email, maxLength: 200 },
  { id: "occupation", label: strings.family.fields.occupation, maxLength: 200 },
  { id: "skills", label: strings.family.fields.skills, maxLength: 500, multiline: true },
  { id: "interests", label: strings.family.fields.interests, maxLength: 500, multiline: true },
  {
    id: "sevaInvolvement",
    label: strings.family.fields.sevaInvolvement,
    maxLength: 500,
    multiline: true,
  },
  { id: "address", label: strings.family.fields.address, maxLength: 500, multiline: true },
  { id: "notes", label: strings.family.fields.notes, maxLength: 1000, multiline: true },
];

/** The shared guardian record (M6-03); a change reaches every sibling. */
export function GuardianForm({ childId, guardian }: { childId: string; guardian: GuardianValues }) {
  const [state, formAction, pending] = useActionState(
    (_previous: ActionResult<{ childId: string }> | null, formData: FormData) =>
      updateGuardianAction(formData),
    null,
  );

  return (
    <form action={formAction} aria-busy={pending} className="space-y-3">
      <input type="hidden" name="guardianId" value={guardian.id} />
      <input type="hidden" name="childId" value={childId} />

      {state && !state.ok ? <Alert tone="error">{state.error.message}</Alert> : null}
      {state?.ok ? <Alert tone="success">{strings.family.saved}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((field) => (
          <div key={field.id} className="space-y-1">
            <label htmlFor={`guardian-${field.id}`} className="text-sm font-medium">
              {field.label}
            </label>
            {field.multiline ? (
              <textarea
                id={`guardian-${field.id}`}
                name={field.id}
                rows={2}
                maxLength={field.maxLength}
                defaultValue={guardian[field.id] ?? ""}
                className={INPUT}
              />
            ) : (
              <input
                id={`guardian-${field.id}`}
                name={field.id}
                type={field.id === "email" ? "email" : "text"}
                maxLength={field.maxLength}
                defaultValue={guardian[field.id] ?? ""}
                className={INPUT}
              />
            )}
          </div>
        ))}
      </div>

      <Button type="submit" className="h-11" disabled={pending}>
        {pending ? strings.family.saving : strings.family.save}
      </Button>
    </form>
  );
}
