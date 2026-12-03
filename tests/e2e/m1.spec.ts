import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

/**
 * M1 voice-note feedback (D18): a teacher sees only her own notes, an admin
 * sees all of them and triages one; the recorder captures, previews and
 * re-records a take in Chromium with a fake microphone.
 *
 * The send path needs Supabase Storage, which CI does not have; it is covered
 * by the DB tests and the manual storage-backed check recorded in the PR.
 */

test.use({
  launchOptions: {
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  },
});

async function signIn(page: Page, name: string): Promise<void> {
  await page.goto("/login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function signOut(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
}

test("a teacher sees only her own feedback and an admin can triage it", async ({
  page,
}, testInfo) => {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required for the M1 E2E");
  const sql = postgres(url, { prepare: false, max: 1 });
  const marker = `e2e-m1-${testInfo.project.name}-${Date.now()}`;

  try {
    const users = await sql<{ id: string; email: string }[]>`
      select id, email from app_user
      where email in ('teacher@example.com', 'coordinator@example.com')
    `;
    const teacherId = users.find((user) => user.email === "teacher@example.com")?.id;
    const coordinatorId = users.find((user) => user.email === "coordinator@example.com")?.id;
    if (!teacherId || !coordinatorId) throw new Error("demo users are missing");

    const ownId = randomUUID();
    const otherId = randomUUID();
    await sql`
      insert into feedback (id, author_id, audio_path, duration_s, page_context)
      values
        (${ownId}, ${teacherId}, ${`feedback/${ownId}.webm`}, 12,
         ${JSON.stringify({ route: `/${marker}-own` })}),
        (${otherId}, ${coordinatorId}, ${`feedback/${otherId}.webm`}, 8,
         ${JSON.stringify({ route: `/${marker}-other` })})
    `;

    await signIn(page, "Demo Teacher");
    await page.goto("/feedback");
    await expect(page.getByText(`/${marker}-own`)).toBeVisible();
    await expect(page.getByText(`/${marker}-other`)).toHaveCount(0);

    await signOut(page);
    await signIn(page, "Demo Admin");
    await page.goto("/feedback");
    await expect(page.getByText(`/${marker}-own`)).toBeVisible();
    await expect(page.getByText(`/${marker}-other`)).toBeVisible();

    const card = page.locator("li", { has: page.getByText(`/${marker}-own`) });
    await card.locator("select").selectOption("done");
    await card.locator("textarea").fill("Checked in class.");
    await card.getByRole("button", { name: "Save triage" }).click();
    await expect(card.getByText("Triage saved.")).toBeVisible();

    await page.reload();
    const saved = page.locator("li", { has: page.getByText(`/${marker}-own`) });
    await expect(saved.locator("select")).toHaveValue("done");
    await expect(saved.locator("textarea")).toHaveValue("Checked in class.");
  } finally {
    // Remove this run's rows: the seeded demo database is shared, and a
    // leftover voice note would show up in the admin's feedback list.
    try {
      await sql`delete from feedback where page_context like ${`%${marker}%`}`;
    } finally {
      await sql.end();
    }
  }
});

test("the recorder captures, previews and re-records a take", async ({ page }) => {
  await signIn(page, "Demo Teacher");
  await page.goto("/feedback");

  await page.getByRole("button", { name: "Record feedback" }).click();
  await page.getByRole("button", { name: "Record", exact: true }).click();
  await expect(page.getByRole("timer")).not.toHaveText(/^0:00/);
  await page.getByRole("button", { name: "Stop" }).click();

  await expect(page.locator("dialog audio")).toBeVisible();
  await expect(page.getByText(/^Length: (?!0:00)\d+:\d{2}/)).toBeVisible();

  await page.getByRole("button", { name: "Re-record" }).click();
  await expect(page.getByRole("timer")).not.toHaveText(/^0:00/);
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.locator("dialog audio")).toBeVisible();
});
