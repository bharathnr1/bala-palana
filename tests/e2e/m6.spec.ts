import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

/**
 * The M6-05 role checks against the seeded demo database: health details and
 * health notes stay behind `restricted.read`, medical alerts reach every
 * adult, and restricted document kinds never appear for a teacher.
 *
 * The document rows are fixtures inserted straight into the end-to-end
 * database, because uploads need Supabase Storage and CI has none; the list
 * and kind visibility is what this spec exercises.
 */

async function signIn(page: Page, name: string): Promise<void> {
  await page.goto("/login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function signOut(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
}

async function createChild(page: Page, fullName: string): Promise<string> {
  await page.goto("/children/new");
  await page.fill("#fullName", fullName);
  await page.check('input[name="consent"]');
  await page.getByRole("button", { name: "Save child" }).click();
  await expect(page).toHaveURL(/\/children\/[0-9a-f-]{36}$/);
  return page.url();
}

function childIdFromUrl(url: string): string {
  const match = /\/children\/([0-9a-f-]{36})/.exec(url);
  if (!match?.[1]) throw new Error(`No child id in ${url}`);
  return match[1];
}

/** One document row for the child; the file itself is not needed to list it. */
async function insertDocument(childId: string, kindKey: string, title: string): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required for the M6 privacy E2E");

  const sql = postgres(url, { prepare: false, max: 1 });
  try {
    const kinds = await sql`
      select id, (meta->>'restricted')::boolean as restricted
      from lookup
      where kind = 'document_kind' and key = ${kindKey}
      limit 1`;
    const kind = kinds[0] as { id: string; restricted: boolean } | undefined;
    if (!kind) throw new Error(`Missing document kind ${kindKey}`);

    const id = randomUUID();
    await sql`
      insert into document (id, child_id, kind_id, title, file_path, mime, restricted)
      values (${id}, ${childId}, ${kind.id}, ${title},
        ${`children/${childId}/${id}.pdf`}, 'application/pdf', ${kind.restricted})`;
  } finally {
    await sql.end();
  }
}

test("health and restricted documents follow the role matrix", async ({ page }) => {
  const childName = `FLOW Privacy ${Date.now()}`;

  // The admin creates the child and sees every document kind.
  await signIn(page, "Demo Admin");
  const childUrl = await createChild(page, childName);
  await insertDocument(childIdFromUrl(childUrl), "birth_certificate", "Birth certificate");
  await insertDocument(childIdFromUrl(childUrl), "aadhaar", "Aadhaar card");

  await page.goto(`${childUrl}?tab=documents`);
  await expect(
    page.getByRole("listitem").filter({ hasText: "Birth certificate" }).first(),
  ).toBeVisible();
  await expect(page.getByText("Aadhaar card", { exact: true })).toBeVisible();
  await signOut(page);

  // The coordinator records health details and a restricted health note.
  await signIn(page, "Demo Coordinator");
  await page.goto(`${childUrl}?tab=health`);
  await page.fill("#medicalAlerts", "Keep the inhaler in the staff room.");
  await page.getByRole("button", { name: "Save health details" }).click();
  await expect(page.getByRole("status")).toContainText("Health details saved.");

  await page.goto(`${childUrl}?tab=journey`);
  await page.locator("#main-content").getByRole("link", { name: "Observe" }).click();
  await page.getByRole("button", { name: "Health / well-being", exact: true }).click();
  await page.fill("#observe-note", "Fever noted at the morning check.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Saved for 1 child");
  await signOut(page);

  // Management reads health but cannot edit it, and reads documents — the
  // restricted kind included — without an upload form (M6-02).
  await signIn(page, "Demo Management");
  await page.goto(`${childUrl}?tab=health`);
  await expect(page.getByRole("link", { name: "Health", exact: true })).toHaveCount(1);
  await expect(page.getByText("Keep the inhaler in the staff room.").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Save health details" })).toHaveCount(0);

  await page.goto(`${childUrl}?tab=documents`);
  await expect(
    page.getByRole("listitem").filter({ hasText: "Birth certificate" }).first(),
  ).toBeVisible();
  await expect(page.getByText("Aadhaar card", { exact: true })).toBeVisible();
  await expect(page.locator("#document-kind")).toHaveCount(0);
  await signOut(page);

  // A teacher gets the medical alert but neither the Health tab nor its data.
  await signIn(page, "Demo Teacher");
  await page.goto(`${childUrl}?tab=health`);
  await expect(page.getByRole("link", { name: "Health", exact: true })).toHaveCount(0);
  await expect(page.getByText(/Medical alerts/)).toBeVisible();
  await expect(page.getByText("Fever noted at the morning check.")).toHaveCount(0);
  await expect(page.getByText("Keep the inhaler in the staff room.", { exact: false })).toHaveCount(
    1,
  );

  // Documents: the open row is listed, the restricted row and kind are not.
  await page.goto(`${childUrl}?tab=documents`);
  await expect(
    page.getByRole("listitem").filter({ hasText: "Birth certificate" }).first(),
  ).toBeVisible();
  await expect(page.getByText("Aadhaar card", { exact: true })).toHaveCount(0);

  const kinds = await page.locator("#document-kind option").allInnerTexts();
  expect(kinds).not.toContain("Aadhaar");
  expect(kinds).not.toContain("Medical");
});
