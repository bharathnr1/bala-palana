import { Alert } from "@/components/alert";
import { formatBytes } from "@/lib/documents";
import { strings } from "@/lib/strings";
import type { StorageUsage } from "@/server/settings/storage";

function UsageBar({ label, used, limit }: { label: string; used: number; limit: number }) {
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground">
          {strings.settings.storage.usedOf(formatBytes(used), formatBytes(limit))}
        </span>
      </div>
      <progress
        className="accent-primary h-3 w-full"
        value={Math.min(used, limit)}
        max={limit}
        aria-label={label}
      />
    </div>
  );
}

/**
 * The Storage tab (M8-05): document storage and database size against the
 * free plan's limits. The native `<progress>` carries the value for assistive
 * technology, so no colour-only signal is used.
 */
export function StoragePanel({ usage }: { usage: StorageUsage }) {
  return (
    <div className="max-w-xl space-y-6">
      <div className="space-y-2">
        <UsageBar
          label={strings.settings.storage.documents}
          used={usage.documentBytes}
          limit={usage.storageLimit}
        />
        <p className="text-muted-foreground text-sm">
          {strings.settings.storage.documentCount(usage.documentCount)}
        </p>
      </div>

      <UsageBar
        label={strings.settings.storage.database}
        used={usage.databaseBytes}
        limit={usage.databaseLimit}
      />

      <Alert tone="info">{strings.settings.storage.hint}</Alert>
    </div>
  );
}
