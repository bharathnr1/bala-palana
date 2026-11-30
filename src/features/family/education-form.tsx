"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";

import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { strings } from "@/lib/strings";
import type { ActionResult } from "@/server/auth/action";
import { addEducationAction, deleteEducationAction } from "@/server/family/actions";

const INPUT = "min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2";

function Field({
  id,
  label,
  children,
  error,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
  error?: string;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Adds one earlier school (M6-03); the list is read-only after that. */
export function EducationForm({ childId }: { childId: string }) {
  const [state, formAction, pending] = useActionState(
    (_previous: ActionResult<{ childId: string }> | null, formData: FormData) =>
      addEducationAction(formData),
    null,
  );
  const errors = state && !state.ok ? (state.error.fieldErrors ?? {}) : {};

  return (
    <form action={formAction} aria-busy={pending} className="max-w-xl space-y-3">
      <input type="hidden" name="childId" value={childId} />

      {state && !state.ok ? <Alert tone="error">{state.error.message}</Alert> : null}
      {state?.ok ? <Alert tone="success">{strings.family.educationAdded}</Alert> : null}

      <Field id="education-school" label={strings.family.school} error={errors.school?.[0]}>
        <input id="education-school" name="school" required maxLength={200} className={INPUT} />
      </Field>

      <div className="grid gap-3 sm:grid-cols-3">
        <Field id="education-from" label={strings.family.fromYear} error={errors.fromYear?.[0]}>
          <input
            id="education-from"
            name="fromYear"
            type="number"
            min={1900}
            max={2100}
            className={INPUT}
          />
        </Field>
        <Field id="education-to" label={strings.family.toYear} error={errors.toYear?.[0]}>
          <input
            id="education-to"
            name="toYear"
            type="number"
            min={1900}
            max={2100}
            className={INPUT}
          />
        </Field>
        <Field
          id="education-grade"
          label={strings.family.gradeReached}
          error={errors.gradeReached?.[0]}
        >
          <input id="education-grade" name="gradeReached" maxLength={100} className={INPUT} />
        </Field>
      </div>

      <Field id="education-note" label={strings.family.note} error={errors.note?.[0]}>
        <textarea id="education-note" name="note" rows={2} maxLength={500} className={INPUT} />
      </Field>

      <Button type="submit" className="h-11" disabled={pending}>
        {pending ? strings.family.adding : strings.family.addEducation}
      </Button>
    </form>
  );
}

/** Removes one education row after a confirm (M6-03). */
export function EducationRemove({ id }: { id: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function remove() {
    if (!window.confirm(strings.family.confirmRemove)) return;
    startTransition(async () => {
      const form = new FormData();
      form.set("id", id);
      const result = await deleteEducationAction(form);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setError(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-1">
      <Button type="button" variant="outline" className="h-11" onClick={remove} disabled={pending}>
        {strings.family.remove}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </div>
  );
}
