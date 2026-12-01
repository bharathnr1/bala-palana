"use client";

import { useState, useTransition } from "react";

import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { strings } from "@/lib/strings";
import type { ActionResult } from "@/server/auth/action";
import { deleteFeeAction, voidPaymentAction } from "@/server/fees/actions";

function useConfirmedAction(
  confirmMessage: string,
  run: (formData: FormData) => Promise<ActionResult<unknown>>,
  id: string,
) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function trigger() {
    if (!window.confirm(confirmMessage)) return;
    start(async () => {
      const form = new FormData();
      form.set("id", id);
      const result = await run(form);
      setError(result.ok ? null : (result.error?.message ?? strings.errors.unexpected));
    });
  }

  return { pending, error, trigger };
}

/** Soft-deletes a payment; the balance view stops counting it (M7-01, D12). */
export function VoidPaymentButton({ id }: { id: string }) {
  const { pending, error, trigger } = useConfirmedAction(
    strings.fees.tab.voidConfirm,
    voidPaymentAction,
    id,
  );

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="outline"
        className="h-11"
        onClick={trigger}
        loading={pending}
      >
        {strings.fees.tab.voidPayment}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </span>
  );
}

/** Soft-deletes a fee; its payments stay in the history and audit log. */
export function DeleteFeeButton({ id }: { id: string }) {
  const { pending, error, trigger } = useConfirmedAction(
    strings.fees.tab.deleteConfirm,
    deleteFeeAction,
    id,
  );

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="outline"
        className="h-11"
        onClick={trigger}
        loading={pending}
      >
        {strings.fees.tab.deleteFee}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </span>
  );
}
