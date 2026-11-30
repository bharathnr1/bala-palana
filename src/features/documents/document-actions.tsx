"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { strings } from "@/lib/strings";
import { deleteDocumentAction, setProfilePhotoAction } from "@/server/documents/actions";

import { DocumentLink } from "./document-link";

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
  const [working, startWorking] = useTransition();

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
        <DocumentLink id={id} />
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
