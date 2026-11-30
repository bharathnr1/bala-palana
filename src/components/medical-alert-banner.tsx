import { AlertTriangle } from "lucide-react";

import { strings } from "@/lib/strings";

/**
 * `medical_alerts` reaches every adult who can open a child (D13), so it sits
 * in the profile header rather than behind the Health tab.
 */
export function MedicalAlertBanner({ text }: { text: string }) {
  return (
    <p
      role="note"
      className="bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg px-3 py-2 text-sm"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        <span className="font-medium">{strings.health.medicalAlerts}:</span> {text}
      </span>
    </p>
  );
}
