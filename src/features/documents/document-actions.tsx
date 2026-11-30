"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { strings } from "@/lib/strings";
import {
  deleteDocumentAction,
  documentUrlAction,
  setProfilePhotoAction,
} from "@/server/documents/actions";

/**
 * Row actions for one document (M6-02). The signed URL is minted only when
 * View is pressed (D16); nothing stores a URL.
 */
export function DocumentActions({
  id,
  isImage,
  isPhoto,
  canDelete,
  canSetPhoto,
}: {
  id: string;
  isImage: boolean;
  isPhoto: boolean;
  canDelete: boolean;
  canSetPhoto: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [opening, startOpening] = useTransition();
  const [working, startWorking] = useTransition();

  function view() {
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

  function setPhoto() {
    startWorking(async () => {
      const form = new FormData();
      form.set("documentId", id);
      const result = await setProfilePhotoAction(form);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setError(null);
      setNotice(strings.documents.photoSet);
      router.refresh();
    });
  }

  function remove() {
    if (!window.confirm(strings.documents.confirmDelete)) return;
    startWorking(async () => {
      const form = new FormData();
      form.set("id", id);
      const result = await deleteDocumentAction(form);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setError(null);
      setNotice(strings.documents.deleted);
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-11" onClick={view} loading={opening}>
          {opening ? strings.documents.opening : strings.documents.view}
        </Button>
        {canSetPhoto && isImage && !isPhoto ? (
          <Button
            type="button"
            variant="outline"
            className="h-11"
            onClick={setPhoto}
            disabled={working}
          >
            {strings.documents.setPhoto}
          </Button>
        ) : null}
        {canDelete ? (
          <Button
            type="button"
            variant="outline"
            className="h-11"
            onClick={remove}
            disabled={working}
          >
            {working ? strings.documents.deleting : strings.documents.delete}
          </Button>
        ) : null}
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
    </div>
  );
}
