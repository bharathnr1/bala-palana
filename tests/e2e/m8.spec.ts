import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

/**
 * The M8-01 happy path against the seeded demo database: a child with three
 * years of data opens as a report, the teacher sees it without restricted
 * rows, the admin sees the restricted achievement, and print media hides the
 * app chrome.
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

async function withDb<T>(fn: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required for the M8 E2E");

  const sql = postgres(url, { prepare: false, max: 1 });
  try {
    return await fn(sql);
  } finally {
    await sql.end();
  }
}

/** A seeded student with three enrolments, i.e. three years of history. */
async function childWithHistory(): Promise<{ id: string; fullName: string }> {
  return withDb(async (sql) => {
    const rows = await sql`
      select c.id, c.full_name
      from child c
      join enrolment e on e.child_id = c.id
      group by c.id, c.full_name
      having count(*) >= 3
      order by c.id
      limit 1`;
    const row = rows[0] as { id: string; full_name: string } | undefined;
    if (!row) throw new Error("No demo child with three enrolments; run seed:demo");
    return { id: row.id, fullName: row.full_name };
  });
}

/** One restricted achievement so the role check has something to hide. */
async function insertRestrictedAchievement(childId: string, event: string): Promise<void> {
  await withDb(async (sql) => {
    const authors = await sql`select id from app_user where email = 'teacher@example.com' limit 1`;
    const author = authors[0] as { id: string } | undefined;
    if (!author) throw new Error("Missing demo teacher; run seed:demo");

    const categories =
      await sql`select id from lookup where kind = 'entry_category' and key = 'achievement' limit 1`;
    const category = categories[0] as { id: string } | undefined;
    if (!category) throw new Error("Missing achievement category");

    const id = randomUUID();
    await sql`
      insert into entry (id, child_id, category_id, details, visibility, author_id)
      values (${id}, ${childId}, ${category.id},
        ${sql.json({ event })}, 'restricted', ${author.id})`;
  });
}

test("the child journey report prints, and restricted rows stay hidden from a teacher", async ({
  page,
}) => {
  const child = await childWithHistory();
  const event = `Restricted journey prize ${randomUUID()}`;
  await insertRestrictedAchievement(child.id, event);

  await signIn(page, "Demo Teacher");
  await page.goto(`/children/${child.id}`);
  await page.getByRole("link", { name: "Journey report" }).click();

  await expect(page.getByRole("heading", { name: "Child journey" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Academic year/ }).first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: child.fullName })).toBeVisible();
  await expect(page.getByText(event)).toHaveCount(0);

  // The print stylesheet hides the app chrome and keeps the report.
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("banner")).toBeHidden();
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeHidden();
  await expect(page.getByRole("heading", { name: "Child journey" })).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: child.fullName })).toBeVisible();

  // The admin, who can read restricted data, does see the achievement.
  await page.emulateMedia({ media: "screen" });
  await signOut(page);
  await signIn(page, "Demo Admin");
  await page.goto(`/reports/child/${child.id}`);
  await expect(page.getByText(event)).toBeVisible();
});

test("every report has filters, a table, a CSV export and print", async ({ page }) => {
  await signIn(page, "Demo Admin");

  const reports = [
    { path: "/reports/trends", heading: "Trends", filter: "Years shown" },
    { path: "/reports/achievements", heading: "Achievements and participation", filter: "Level" },
    { path: "/reports/admissions", heading: "Admissions funnel", filter: "Source" },
  ];

  for (const report of reports) {
    await page.goto(report.path);

    await expect(page.getByRole("heading", { level: 1, name: report.heading })).toBeVisible();
    await expect(page.getByRole("combobox", { name: report.filter })).toBeVisible();
    await expect(page.getByRole("button", { name: "Print" })).toBeVisible();
    await expect(page.getByRole("table").first()).toBeVisible();

    // The CSV route answers with a download, not a page.
    const response = await page.request.get(`${report.path}/export`);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/csv");
  }
});

test("only the admin can export every table as a zip", async ({ page }) => {
  await signIn(page, "Demo Admin");

  const archive = await page.request.get("/settings/export");
  expect(archive.status()).toBe(200);
  expect(archive.headers()["content-type"]).toContain("application/zip");
  // ZIP files start with "PK".
  expect((await archive.body()).subarray(0, 2).toString()).toBe("PK");

  await signOut(page);
  await signIn(page, "Demo Teacher");
  expect((await page.request.get("/settings/export")).status()).toBe(403);
});

test("a coordinator marks a student as an alumna and logs an interaction", async ({ page }) => {
  const stamp = Date.now();
  const name = `FLOW Alumna ${stamp}`;

  await signIn(page, "Demo Coordinator");

  // A fresh student, so the record is unique per run.
  await page.goto("/children/new");
  await page.getByLabel("Full name").fill(name);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Save child" }).click();
  await expect(page).toHaveURL(/\/children\/[0-9a-f-]{36}$/);

  // Mark her as an alumna, recording her own contact details.
  await page.getByRole("link", { name: "Mark as alumna" }).click();
  await expect(page.getByRole("heading", { name: "Mark as alumna or withdrawn" })).toBeVisible();
  await page.getByLabel("Her phone (once an alumna)").fill("9876543210");
  await page.getByLabel("Her email (once an alumna)").fill(`alumna-${stamp}@example.com`);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/children\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Alumna", { exact: true }).first()).toBeVisible();

  // The alumni list shows her own contact and logs an interaction.
  await page.goto("/alumni");
  await expect(page.getByRole("heading", { level: 1, name: "Alumni" })).toBeVisible();

  const card = page.locator("li").filter({ hasText: name });
  await expect(card).toBeVisible();
  await expect(card.getByText(`alumna-${stamp}@example.com`)).toBeVisible();

  await card.getByLabel("Mode").selectOption({ index: 1 });
  await card.getByLabel("Note").fill("Called after the term ended.");
  await card.getByRole("button", { name: "Save interaction" }).click();
  await expect(card.getByText("Interaction logged.")).toBeVisible();

  // The interaction reaches the Journey timeline.
  await card.getByRole("link", { name }).click();
  await page.getByRole("link", { name: "Journey", exact: true }).click();
  await expect(page.getByText("Called after the term ended.")).toBeVisible();
});

test("the audit log and storage usage are admin-only settings", async ({ page }) => {
  await signIn(page, "Demo Admin");

  // Audit: filters, a table and at least one entry from the demo seed.
  await page.goto("/settings?tab=audit");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Table" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "User" })).toBeVisible();
  await expect(page.getByLabel("Date")).toBeVisible();
  await expect(page.getByRole("table").first()).toBeVisible();

  // Storage: two usage bars against the free limits.
  await page.goto("/settings?tab=storage");
  await expect(page.getByText("Document storage")).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveCount(2);

  // Another role cannot open the screen at all.
  await signOut(page);
  await signIn(page, "Demo Teacher");
  await page.goto("/settings?tab=audit");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});
