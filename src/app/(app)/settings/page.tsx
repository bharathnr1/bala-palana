import type { Metadata } from "next";
import { AppLink as Link } from "@/components/app-link";

import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { AuditPanel } from "@/features/settings/audit-panel";
import { ListsPanel } from "@/features/settings/lists-panel";
import { PreferencesForm } from "@/features/settings/preferences-form";
import { StoragePanel } from "@/features/settings/storage-panel";
import { UsersPanel, type SettingsUserRow } from "@/features/settings/users-panel";
import { formatDateTimeIST } from "@/lib/dates";
import { strings } from "@/lib/strings";
import { requireScreen } from "@/server/auth/guards";
import type { SessionUser } from "@/server/auth/session";
import { auditFilterOptions, listAuditLog } from "@/server/settings/audit";
import { getPreferences, listLookups, listUsers } from "@/server/settings/queries";
import { storageUsage } from "@/server/settings/storage";

const TABS = ["users", "lists", "preferences", "audit", "storage"] as const;
type Tab = (typeof TABS)[number];

export const metadata: Metadata = { title: strings.nav.settings };

function isTab(value: string | undefined): value is Tab {
  return value !== undefined && (TABS as readonly string[]).includes(value);
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Settings for the admin (04-ui-spec § Settings): users, lists, preferences,
 * the audit log and storage usage (M8-05). The whole screen is
 * `settings.manage`; the audit query also checks `audit.read`.
 */
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireScreen("settings.manage");
  const params = await searchParams;

  const tabParam = first(params.tab);
  const tab: Tab = isTab(tabParam) ? tabParam : "users";

  return (
    <>
      <PageHeader
        title={strings.nav.settings}
        actions={
          <Button asChild variant="outline" className="h-11">
            <a href="/settings/export" download>
              {strings.settings.exportAll}
            </a>
          </Button>
        }
      />

      <nav aria-label={strings.nav.settings}>
        <ul className="border-border mb-6 flex gap-1 border-b">
          {TABS.map((entry) => {
            const isActive = entry === tab;
            return (
              <li key={entry} className="shrink-0">
                <Link
                  href={`/settings?tab=${entry}`}
                  aria-current={isActive ? "page" : undefined}
                  className={
                    isActive
                      ? "border-primary -mb-px block border-b-2 px-3 py-3 text-sm font-medium"
                      : "text-muted-foreground hover:text-foreground block px-3 py-3 text-sm"
                  }
                >
                  {strings.settings.tabs[entry]}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {tab === "users" ? <UsersTab /> : null}
      {tab === "lists" ? <ListsTab kind={first(params.kind)} /> : null}
      {tab === "preferences" ? <PreferencesTab /> : null}
      {tab === "audit" ? (
        <AuditTab
          user={user}
          table={first(params.table)}
          actor={first(params.actor)}
          day={first(params.day)}
          page={first(params.page)}
        />
      ) : null}
      {tab === "storage" ? <StorageTab user={user} /> : null}
    </>
  );
}

async function UsersTab() {
  const users = await listUsers({ role: "admin" });

  const rows: SettingsUserRow[] = users.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    active: row.active,
    lastSeenLabel: row.lastSeenAt
      ? formatDateTimeIST(row.lastSeenAt)
      : strings.settings.users.never,
  }));

  return <UsersPanel users={rows} />;
}

async function ListsTab({ kind }: { kind: string | undefined }) {
  const all = await listLookups({ role: "admin" });
  const kinds = [...new Set(all.map((row) => row.kind))];
  const activeKind = kind && kinds.includes(kind) ? kind : (kinds[0] ?? "");

  return (
    <ListsPanel
      kinds={kinds}
      activeKind={activeKind}
      rows={all.filter((row) => row.kind === activeKind)}
    />
  );
}

async function PreferencesTab() {
  const values = await getPreferences({ role: "admin" });
  return <PreferencesForm values={values} />;
}

async function AuditTab({
  user,
  table,
  actor,
  day,
  page,
}: {
  user: SessionUser;
  table?: string;
  actor?: string;
  day?: string;
  page?: string;
}) {
  const options = await auditFilterOptions(user);

  // Unrecognised filters fall back to "All", the same as the selects show.
  const tableName = options.tables.find((value) => value === table);
  const actorId = options.users.find((row) => row.id === actor)?.id;
  const date = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined;
  const pageNumber = Number(page);
  const result = await listAuditLog(user, {
    tableName,
    actorId,
    date,
    page: Number.isInteger(pageNumber) && pageNumber > 0 ? pageNumber : 1,
  });

  return <AuditPanel page={result} options={options} filters={{ tableName, actorId, date }} />;
}

async function StorageTab({ user }: { user: SessionUser }) {
  const usage = await storageUsage(user);
  return <StoragePanel usage={usage} />;
}
