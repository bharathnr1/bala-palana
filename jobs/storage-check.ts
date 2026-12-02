/**
 * Storage check (05-ops § Nightly job). Sums every private bucket and opens
 * or refreshes the "Storage above 70%" issue in the ops repo.
 *
 * Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GH_TOKEN (or GITHUB_TOKEN),
 * GH_REPO (or GITHUB_REPOSITORY, "owner/repo").
 */
import { createClient } from "@supabase/supabase-js";

import { closeIssueIfOpen, openOrUpdateIssue, STORAGE_ISSUE_TITLE } from "./lib/github";
import { formatBytes, requiredEnv, storageStatus } from "./lib/ops";
import { measureStorage } from "./lib/storage";

async function main(): Promise<void> {
  const supabase = createClient(
    requiredEnv("SUPABASE_URL"),
    requiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { autoRefreshToken: false, persistSession: false } },
  );

  const { totalBytes, objectCount, bucketCount } = await measureStorage(supabase);
  const status = storageStatus(totalBytes);

  console.log(
    `storage: ${formatBytes(status.totalBytes)} of ${formatBytes(status.limitBytes)} ` +
      `(${status.percent.toFixed(1)}%) in ${objectCount} objects across ${bucketCount} buckets`,
  );

  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  const repo = process.env.GH_REPO ?? process.env.GITHUB_REPOSITORY;

  if (!status.isAboveThreshold) {
    console.log("storage: below the 70% threshold");
    // Without credentials (a local run) there is nothing to resolve.
    if (!token || !repo) return;

    const outcome = await closeIssueIfOpen({
      repo,
      token,
      title: STORAGE_ISSUE_TITLE,
      body: [
        `Storage is back below 70% of the free 1 GB allowance.`,
        "",
        `- Used: ${formatBytes(status.totalBytes)} (${status.percent.toFixed(1)}%)`,
        `- Checked: ${new Date().toISOString()}`,
      ].join("\n"),
    });
    console.log(`storage: ${outcome === "closed" ? "open alert closed" : "no open alert"}`);
    return;
  }

  if (!token || !repo) throw new Error("GH_TOKEN and GH_REPO are required above 70%");

  const body = [
    `Supabase Storage is above 70% of the free 1 GB allowance.`,
    "",
    `- Used: ${formatBytes(status.totalBytes)} (${status.percent.toFixed(1)}%)`,
    `- Objects: ${objectCount} across ${bucketCount} buckets`,
    `- Checked: ${new Date().toISOString()}`,
    "",
    "Move old documents to another free store, or delete audio past its retention (D14, D16).",
  ].join("\n");

  const outcome = await openOrUpdateIssue({
    repo,
    token,
    title: STORAGE_ISSUE_TITLE,
    body,
  });
  console.log(`storage: issue ${outcome}`);
}

main().catch((error: unknown) => {
  console.error(`storage-check failed: ${error instanceof Error ? error.message : "unknown"}`);
  process.exit(1);
});
