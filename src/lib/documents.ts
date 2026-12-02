/**
 * Document rules shared by the browser and the server (M6-02): the mime
 * allowlist, the 5 MB cap and the bucket path from 02-schema § Files.
 */

/** PDFs and originals are capped at 5 MB; photos are compressed first (D16). */
export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

const MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/** The same allowlist the `child-files` bucket is created with. */
export const DOCUMENT_MIME_TYPES: readonly string[] = Object.keys(MIME_EXTENSIONS);

/** The file extension for an accepted mime type, or null when it is not one. */
export function documentExtension(mime: string): string | null {
  return MIME_EXTENSIONS[mime] ?? null;
}

export function isImageDocument(mime: string | null | undefined): boolean {
  return typeof mime === "string" && mime.startsWith("image/");
}

/** `children/{child_id}/{document_id}.{ext}` (02-schema § Files). */
export function documentPath(childId: string, id: string, mime: string): string | null {
  const extension = documentExtension(mime);
  return extension ? `children/${childId}/${id}.${extension}` : null;
}

/** A short, human label for a file size; em dash when it is unknown. */
export function formatBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
