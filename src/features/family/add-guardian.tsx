"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { strings } from "@/lib/strings";
import { linkGuardianAction, searchGuardiansAction } from "@/server/family/actions";

type Option = { key: string; label: string };
type Result = { id: string; name: string; phone: string | null; occupation: string | null };

const INPUT = "min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2";

/**
 * Links an existing guardian to this child (M6-03), which is how a sibling
 * appears on both profiles. The search is server-side and needs `child.write`.
 */
export function AddGuardian({
  childId,
  existingIds,
  relations,
}: {
  childId: string;
  existingIds: readonly string[];
  relations: readonly Option[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);
  const [relationKey, setRelationKey] = useState(relations[0]?.key ?? "");
  const [isPrimary, setIsPrimary] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [searching, startSearch] = useTransition();
  const [linking, startLink] = useTransition();

  function search() {
    startSearch(async () => {
      const form = new FormData();
      form.set("query", query);
      const result = await searchGuardiansAction(form);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setError(null);
      setNotice(null);
      setResults(result.data.filter((row) => !existingIds.includes(row.id)));
    });
  }

  function link(guardianId: string) {
    startLink(async () => {
      const form = new FormData();
      form.set("childId", childId);
      form.set("guardianId", guardianId);
      form.set("relationKey", relationKey);
      if (isPrimary) form.set("isPrimary", "true");

      const result = await linkGuardianAction(form);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setError(null);
      setNotice(strings.family.linked);
      setResults(null);
      setQuery("");
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold">{strings.family.addExisting}</h3>
      <p className="text-muted-foreground text-xs">{strings.family.addExistingHint}</p>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      <div className="flex flex-wrap gap-2">
        <label htmlFor="guardian-search" className="sr-only">
          {strings.family.search}
        </label>
        <input
          id="guardian-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              search();
            }
          }}
          maxLength={100}
          className={`${INPUT} sm:max-w-xs`}
        />
        <Button
          type="button"
          variant="outline"
          className="h-11"
          onClick={search}
          loading={searching}
        >
          {searching ? strings.family.searching : strings.family.search}
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="guardian-relation" className="text-sm font-medium">
            {strings.family.relation}
          </label>
          <select
            id="guardian-relation"
            value={relationKey}
            onChange={(event) => setRelationKey(event.target.value)}
            className={INPUT}
          >
            {relations.map((relation) => (
              <option key={relation.key} value={relation.key}>
                {relation.label}
              </option>
            ))}
          </select>
        </div>

        <label className="flex items-center gap-2 self-end pb-3 text-sm">
          <input
            type="checkbox"
            checked={isPrimary}
            onChange={(event) => setIsPrimary(event.target.checked)}
            className="size-4"
          />
          {strings.family.primary}
        </label>
      </div>

      {results ? (
        results.length === 0 ? (
          <p className="text-muted-foreground text-sm">{strings.family.noMatches}</p>
        ) : (
          <ul className="space-y-2">
            {results.map((row) => (
              <li
                key={row.id}
                className="border-border flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
              >
                <div className="min-w-0">
                  <p className="font-medium">{row.name}</p>
                  <p className="text-muted-foreground text-xs">
                    {[row.phone, row.occupation].filter(Boolean).join(" · ") ||
                      strings.family.notRecorded}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  onClick={() => link(row.id)}
                  disabled={linking || !relationKey}
                >
                  {strings.family.link}
                </Button>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}
