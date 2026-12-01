"use client";

import { Button } from "@/components/ui/button";
import { strings } from "@/lib/strings";

/** Print-to-PDF (M8-01, D21): the browser's dialog, never a paid service. */
export function PrintButton() {
  return (
    <Button
      type="button"
      variant="outline"
      className="h-11 print:hidden"
      onClick={() => window.print()}
    >
      {strings.reports.childJourney.print}
    </Button>
  );
}
