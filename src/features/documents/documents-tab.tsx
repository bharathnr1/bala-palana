import { FileImage, FileText } from "lucide-react";
import { AppLink as Link } from "@/components/app-link";

import { EmptyState } from "@/components/empty-state";
import { formatDateOrDash } from "@/lib/dates";
import { formatBytes, isImageDocument } from "@/lib/documents";
import { strings } from "@/lib/strings";
import type { DocumentKind, DocumentListItem } from "@/server/documents/queries";

import { DocumentActions } from "./document-actions";
import { DocumentUploader } from "./document-uploader";

function groupByKind(rows: DocumentListItem[]): { label: string; rows: DocumentListItem[] }[] {
  const groups = new Map<string, DocumentListItem[]>();
  for (const row of rows) {
    const label = row.kindLabel ?? strings.documents.kind;
    const list = groups.get(label) ?? [];
    list.push(row);
    groups.set(label, list);
  }
  return [...groups].map(([label, groupRows]) => ({ label, rows: groupRows }));
}

/**
 * The Documents tab (M6-02): upload, list by kind, open through a signed URL,
 * set a photo, soft delete. Restricted kinds never reach a reader without
 * `restricted.read` because the query filters them (D13).
 */
export function DocumentsTab({
  childId,
  documents,
  hasMore,
  kinds,
  canUpload,
  canSetPhoto,
  canDelete,
}: {
  childId: string;
  documents: DocumentListItem[];
  hasMore: boolean;
  kinds: DocumentKind[];
  canUpload: boolean;
  canSetPhoto: boolean;
  canDelete: boolean;
}) {
  const last = documents[documents.length - 1];

  return (
    <div className="space-y-8">
      {canUpload && kinds.length > 0 ? (
        <section aria-labelledby="documents-upload">
          <h2 id="documents-upload" className="mb-3 text-sm font-semibold">
            {strings.documents.uploadTitle}
          </h2>
          <DocumentUploader childId={childId} kinds={kinds} />
        </section>
      ) : null}

      <section aria-labelledby="documents-list">
        <h2 id="documents-list" className="mb-3 text-sm font-semibold">
          {strings.documents.title}
        </h2>

        {documents.length === 0 ? (
          <EmptyState title={strings.documents.empty} />
        ) : (
          <div className="space-y-6">
            {groupByKind(documents).map((group) => (
              <div key={group.label}>
                <h3 className="text-muted-foreground mb-2 text-xs font-semibold tracking-wide uppercase">
                  {group.label}
                </h3>
                <ul className="space-y-3">
                  {group.rows.map((row) => (
                    <li key={row.id} className="border-border space-y-3 rounded-xl border p-3">
                      <div className="flex items-start gap-3">
                        <span className="bg-muted text-muted-foreground mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full">
                          {isImageDocument(row.mime) ? (
                            <FileImage className="size-4" aria-hidden />
                          ) : (
                            <FileText className="size-4" aria-hidden />
                          )}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="font-medium">
                            {row.title?.trim() || strings.documents.noTitle}
                          </p>
                          <p className="text-muted-foreground text-xs">
                            {[
                              formatDateOrDash(row.issuedOn),
                              formatBytes(row.sizeBytes),
                              row.uploadedByName
                                ? strings.documents.uploadedBy(row.uploadedByName)
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {row.restricted ? (
                              <span className="bg-destructive/10 text-destructive rounded-full px-2 py-0.5 text-xs">
                                {strings.documents.restricted}
                              </span>
                            ) : null}
                            {row.isPhoto ? (
                              <span className="bg-secondary text-secondary-foreground rounded-full px-2 py-0.5 text-xs">
                                {strings.documents.photoBadge}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <DocumentActions
                        id={row.id}
                        isImage={isImageDocument(row.mime)}
                        isPhoto={row.isPhoto}
                        canDelete={canDelete}
                        canSetPhoto={canSetPhoto}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}

        {hasMore && last ? (
          <p className="mt-3">
            <Link
              href={`/children/${childId}?tab=documents&before=${encodeURIComponent(
                last.createdAt.toISOString(),
              )}&beforeId=${last.id}`}
              className="text-primary text-sm underline-offset-4 hover:underline"
            >
              {strings.documents.showEarlier}
            </Link>
          </p>
        ) : null}
      </section>
    </div>
  );
}
