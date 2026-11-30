"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { documentExtension, MAX_DOCUMENT_BYTES } from "@/lib/documents";
import { compressImage, isPdfWithinLimit, uploadFile } from "@/lib/file-upload";
import { strings } from "@/lib/strings";
import { beginDocumentUploadAction, saveDocumentAction } from "@/server/documents/actions";

export type UploadKind = { key: string; label: string };

const INPUT = "min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2";

/**
 * Uploads camera photos and PDFs straight to the private bucket (D16): the
 * image is compressed here, then a signed URL carries it past the app server.
 */
export function DocumentUploader({ childId, kinds }: { childId: string; kinds: UploadKind[] }) {
  const router = useRouter();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("file");
    if (!(file instanceof File) || file.size === 0) {
      setError(strings.documents.errors.chooseFile);
      return;
    }

    const isImage = file.type.startsWith("image/");
    if (!isImage && file.type !== "application/pdf") {
      setError(strings.documents.errors.typeNotAllowed);
      return;
    }
    if (!isImage && !isPdfWithinLimit(file.size)) {
      setError(strings.documents.errors.tooLarge);
      return;
    }

    setError(null);
    setSaved(false);
    setUploading(true);
    try {
      const blob = isImage ? await compressImage(file) : file;
      if (!documentExtension(blob.type) || blob.size > MAX_DOCUMENT_BYTES) {
        setError(
          blob.size > MAX_DOCUMENT_BYTES
            ? strings.documents.errors.tooLarge
            : strings.documents.errors.typeNotAllowed,
        );
        return;
      }

      const begin = new FormData();
      begin.set("childId", childId);
      begin.set("kindKey", String(data.get("kindKey") ?? ""));
      begin.set("mime", blob.type);
      begin.set("sizeBytes", String(blob.size));

      const started = await beginDocumentUploadAction(begin);
      if (!started.ok) {
        setError(started.error.message);
        return;
      }

      await uploadFile(started.data.uploadUrl, blob, blob.type);

      const row = new FormData();
      row.set("id", started.data.id);
      row.set("childId", childId);
      row.set("kindKey", begin.get("kindKey") ?? "");
      row.set("mime", blob.type);
      row.set("sizeBytes", String(blob.size));
      for (const field of ["title", "issuedOn"] as const) {
        const value = String(data.get(field) ?? "").trim();
        if (value) row.set(field, value);
      }

      const result = await saveDocumentAction(row);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }

      form.reset();
      setSaved(true);
      router.refresh();
    } catch {
      setError(strings.documents.errors.uploadFailed);
    } finally {
      setUploading(false);
    }
  }

  return (
    <form onSubmit={upload} aria-busy={uploading} className="max-w-xl space-y-4">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {saved ? <Alert tone="success">{strings.documents.saved}</Alert> : null}

      <div className="space-y-1">
        <label htmlFor="document-kind" className="text-sm font-medium">
          {strings.documents.kind}
        </label>
        <select id="document-kind" name="kindKey" required className={INPUT}>
          {kinds.map((kind) => (
            <option key={kind.key} value={kind.key}>
              {kind.label}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1">
        <label htmlFor="document-title" className="text-sm font-medium">
          {strings.documents.titleField}
        </label>
        <input id="document-title" name="title" maxLength={200} className={INPUT} />
      </div>

      <div className="space-y-1">
        <label htmlFor="document-issued" className="text-sm font-medium">
          {strings.documents.issuedOn}
        </label>
        <input id="document-issued" name="issuedOn" type="date" className={INPUT} />
      </div>

      <div className="space-y-1">
        <label htmlFor="document-file" className="text-sm font-medium">
          {strings.documents.file}
        </label>
        <input
          id="document-file"
          name="file"
          type="file"
          accept="image/*,application/pdf"
          required
          className="w-full text-sm"
        />
        <p className="text-muted-foreground text-xs">{strings.documents.fileHint}</p>
      </div>

      <Button type="submit" className="h-11" disabled={uploading}>
        {uploading ? strings.documents.uploading : strings.documents.save}
      </Button>
    </form>
  );
}
