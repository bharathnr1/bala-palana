import Link from "next/link";

import { Alert } from "@/components/alert";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { changedFields, formatAuditValue } from "@/lib/audit";
import { formatDateTimeIST } from "@/lib/dates";
import { strings } from "@/lib/strings";
import type { AuditFilterOptions, AuditPage } from "@/server/settings/audit";

const SELECT = "h-11 w-full rounded-lg border border-input bg-background px-2";

function hrefFor(
  filters: { tableName?: string; actorId?: string; date?: string },
  page?: number,
): string {
  const query = new URLSearchParams({ tab: "audit" });
  if (filters.tableName) query.set("table", filters.tableName);
  if (filters.actorId) query.set("actor", filters.actorId);
  if (filters.date) query.set("day", filters.date);
  if (page && page > 1) query.set("page", String(page));
  return `/settings?${query.toString()}`;
}

/**
 * The Audit tab (M8-05): filters by table, actor and IST day; newest first;
 * each write opens to the fields that changed (before → after).
 */
export function AuditPanel({
  page,
  options,
  filters,
}: {
  page: AuditPage;
  options: AuditFilterOptions;
  filters: { tableName?: string; actorId?: string; date?: string };
}) {
  return (
    <div className="space-y-6">
      <form
        method="get"
        className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:items-end print:hidden"
      >
        <input type="hidden" name="tab" value="audit" />

        <div>
          <label htmlFor="audit-table" className="text-muted-foreground text-xs">
            {strings.settings.audit.table}
          </label>
          <select
            id="audit-table"
            name="table"
            defaultValue={filters.tableName ?? ""}
            className={SELECT}
          >
            <option value="">{strings.settings.audit.all}</option>
            {options.tables.map((table) => (
              <option key={table} value={table}>
                {table}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="audit-actor" className="text-muted-foreground text-xs">
            {strings.settings.audit.user}
          </label>
          <select
            id="audit-actor"
            name="actor"
            defaultValue={filters.actorId ?? ""}
            className={SELECT}
          >
            <option value="">{strings.settings.audit.all}</option>
            {options.users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="audit-day" className="text-muted-foreground text-xs">
            {strings.settings.audit.day}
          </label>
          <input
            id="audit-day"
            name="day"
            type="date"
            defaultValue={filters.date ?? ""}
            className={SELECT}
          />
        </div>

        <Button type="submit" className="col-span-2 h-11 sm:col-span-1">
          {strings.settings.audit.show}
        </Button>
      </form>

      {page.rows.length === 0 ? (
        <EmptyState title={strings.settings.audit.empty} />
      ) : (
        <>
          <div className="border-border overflow-x-auto rounded-xl border">
            <table className="w-full min-w-max border-collapse text-sm">
              <thead>
                <tr className="bg-muted/50">
                  <th scope="col" className="px-3 py-2 text-left font-medium">
                    {strings.settings.audit.when}
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-medium">
                    {strings.settings.audit.actor}
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-medium">
                    {strings.settings.audit.table}
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-medium">
                    {strings.settings.audit.action}
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-medium">
                    {strings.settings.audit.changes}
                  </th>
                </tr>
              </thead>
              <tbody>
                {page.rows.map((row) => {
                  const changes =
                    row.op === "INSERT"
                      ? changedFields(null, row.after)
                      : row.op === "DELETE"
                        ? changedFields(row.before, null)
                        : changedFields(row.before, row.after);

                  return (
                    <tr key={row.id} className="border-border border-t align-top">
                      <td className="px-3 py-2 whitespace-nowrap">{formatDateTimeIST(row.at)}</td>
                      <td className="px-3 py-2">
                        {row.actorName ?? strings.settings.audit.unknownActor}
                      </td>
                      <td className="px-3 py-2">
                        <span className="whitespace-nowrap">{row.tableName}</span>
                        <span className="text-muted-foreground block text-xs">{row.rowId}</span>
                      </td>
                      <td className="px-3 py-2">{row.op}</td>
                      <td className="px-3 py-2">
                        {changes.length === 0 ? (
                          "—"
                        ) : (
                          <details>
                            <summary className="cursor-pointer">
                              {strings.settings.audit.fields(changes.length)}
                            </summary>
                            <table className="mt-2 border-collapse text-xs">
                              <thead>
                                <tr className="text-muted-foreground">
                                  <th scope="col" className="pr-3 text-left font-medium">
                                    {strings.settings.audit.field}
                                  </th>
                                  <th scope="col" className="pr-3 text-left font-medium">
                                    {strings.settings.audit.before}
                                  </th>
                                  <th scope="col" className="text-left font-medium">
                                    {strings.settings.audit.after}
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {changes.map((change) => (
                                  <tr key={change.field}>
                                    <td className="pr-3 font-medium">{change.field}</td>
                                    <td className="max-w-60 truncate pr-3">
                                      {formatAuditValue(change.before)}
                                    </td>
                                    <td className="max-w-60 truncate">
                                      {formatAuditValue(change.after)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </details>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <nav aria-label={strings.settings.audit.title} className="flex items-center gap-2">
            {page.page > 1 ? (
              <Button asChild variant="outline" className="h-11">
                <Link href={hrefFor(filters, page.page - 1)}>
                  {strings.settings.audit.previous}
                </Link>
              </Button>
            ) : null}
            <span className="text-muted-foreground text-sm">
              {strings.settings.audit.page(page.page)}
            </span>
            {page.hasMore ? (
              <Button asChild variant="outline" className="h-11">
                <Link href={hrefFor(filters, page.page + 1)}>{strings.settings.audit.next}</Link>
              </Button>
            ) : null}
          </nav>
        </>
      )}

      <Alert tone="info">{strings.settings.audit.hint}</Alert>
    </div>
  );
}
