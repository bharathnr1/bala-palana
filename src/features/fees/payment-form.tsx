"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { documentExtension, MAX_DOCUMENT_BYTES } from "@/lib/documents";
import { compressImage, isPdfWithinLimit, uploadFile } from "@/lib/file-upload";
import { strings } from "@/lib/strings";
import {
  beginDocumentUploadAction,
  deleteDocumentAction,
  saveDocumentAction,
} from "@/server/documents/actions";
import { recordPaymentAction } from "@/server/fees/actions";
import type { PaymentModeOption } from "@/server/fees/queries";

const INPUT = "min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2";

/**
 * Records one instalment (M7-02, D11). An optional receipt is uploaded first
 * through the same signed-URL path as any other document (D16), then its id
 * is attached to the payment; a failed payment cleans the orphan up again.
 */
export function PaymentForm({
  childId,
  feeId,
  modes,
}: {
  childId: string;
  feeId: string;
  modes: PaymentModeOption[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function uploadReceipt(file: File): Promise<string | null> {
    const isImage = file.type.startsWith("image/");
    if (!isImage && file.type !== "application/pdf") {
      setError(strings.documents.errors.typeNotAllowed);
      return null;
    }
    if (!isImage && !isPdfWithinLimit(file.size)) {
      setError(strings.documents.errors.tooLarge);
      return null;
    }

    const blob = isImage ? await compressImage(file) : file;
    if (!documentExtension(blob.type) || blob.size > MAX_DOCUMENT_BYTES) {
      setError(
        blob.size > MAX_DOCUMENT_BYTES
          ? strings.documents.errors.tooLarge
          : strings.documents.errors.typeNotAllowed,
      );
      return null;
    }

    const begin = new FormData();
    begin.set("childId", childId);
    // A receipt is an ordinary, non-restricted document of the child (M6-02).
    begin.set("kindKey", "other");
    begin.set("mime", blob.type);
    begin.set("sizeBytes", String(blob.size));

    const started = await beginDocumentUploadAction(begin);
    if (!started.ok) {
      setError(started.error.message);
      return null;
    }

    await uploadFile(started.data.uploadUrl, blob, blob.type);

    const row = new FormData();
    row.set("id", started.data.id);
    row.set("childId", childId);
    row.set("kindKey", "other");
    row.set("mime", blob.type);
    row.set("sizeBytes", String(blob.size));
    row.set("title", strings.fees.tab.receipt);

    const stored = await saveDocumentAction(row);
    if (!stored.ok) {
      setError(stored.error.message);
      return null;
    }
    return stored.data.id;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError(null);
    setSaved(false);
    setPending(true);

    let receiptId: string | null = null;
    try {
      const file = data.get("receipt");
      if (file instanceof File && file.size > 0) {
        receiptId = await uploadReceipt(file);
        if (!receiptId) return;
      }

      const payment = new FormData();
      payment.set("feeId", feeId);
      payment.set("amount", String(data.get("amount") ?? ""));
      payment.set("paidOn", String(data.get("paidOn") ?? ""));
      payment.set("modeKey", String(data.get("modeKey") ?? ""));
      payment.set("reference", String(data.get("reference") ?? ""));
      if (receiptId) payment.set("receiptDocumentId", receiptId);

      const result = await recordPaymentAction(payment);
      if (!result.ok) {
        // The receipt would otherwise be an orphan nothing links to.
        if (receiptId) {
          const doc = new FormData();
          doc.set("id", receiptId);
          await deleteDocumentAction(doc);
        }
        setError(result.error.message);
        return;
      }

      form.reset();
      setSaved(true);
      router.refresh();
    } catch {
      setError(strings.documents.errors.uploadFailed);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} aria-busy={pending} className="space-y-3">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {saved ? <Alert tone="success">{strings.fees.tab.paymentSaved}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor={`payment-amount-${feeId}`} className="text-sm font-medium">
            {strings.fees.tab.paymentAmount}
          </label>
          <input
            id={`payment-amount-${feeId}`}
            name="amount"
            required
            inputMode="decimal"
            className={INPUT}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`payment-date-${feeId}`} className="text-sm font-medium">
            {strings.fees.tab.paymentDate}
          </label>
          <input
            id={`payment-date-${feeId}`}
            name="paidOn"
            type="date"
            className={INPUT}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`payment-mode-${feeId}`} className="text-sm font-medium">
            {strings.fees.tab.paymentMode}
          </label>
          <select id={`payment-mode-${feeId}`} name="modeKey" className={INPUT}>
            <option value="">—</option>
            {modes.map((mode) => (
              <option key={mode.key} value={mode.key}>
                {mode.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor={`payment-reference-${feeId}`} className="text-sm font-medium">
            {strings.fees.tab.paymentReference}
          </label>
          <input
            id={`payment-reference-${feeId}`}
            name="reference"
            maxLength={200}
            className={INPUT}
          />
        </div>
      </div>

      <div className="space-y-1">
        <label htmlFor={`payment-receipt-${feeId}`} className="text-sm font-medium">
          {strings.fees.tab.paymentReceipt}
        </label>
        <input
          id={`payment-receipt-${feeId}`}
          name="receipt"
          type="file"
          accept="image/*,application/pdf"
          className="w-full text-sm"
        />
        <p className="text-muted-foreground text-xs">{strings.fees.tab.paymentReceiptHint}</p>
      </div>

      <Button type="submit" className="h-11" disabled={pending}>
        {pending ? strings.fees.tab.recording : strings.fees.tab.recordPayment}
      </Button>
    </form>
  );
}
