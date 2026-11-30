"use client";

import { useState, useTransition } from "react";

import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { strings } from "@/lib/strings";
import { documentUrlAction } from "@/server/documents/actions";

/**
 * Opens one private file in a new tab (D16). The signed URL is minted when
 * the button is pressed and never stored anywhere.
 */
export function DocumentLink({
  id,
  label = strings.documents.view,
}: {
  id: string;
  label?: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [opening, startOpening] = useTransition();

  function open() {
    startOpening(async () => {
      const form = new FormData();
      form.set("id", id);
      const result = await documentUrlAction(form);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setError(null);
      // A synthetic link click is not a pop-up, so the gesture-free async
      // continuation still opens the private file in a new tab.
      const link = document.createElement("a");
      link.href = result.data;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.click();
    });
  }

  return (
    <>
      <Button type="button" variant="outline" className="h-11" onClick={open} loading={opening}>
        {opening ? strings.documents.opening : label}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </>
  );
}
