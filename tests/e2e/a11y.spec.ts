import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

/**
 * The pilot accessibility pass (M8-06): Home, a child profile and the child
 * journey report have no serious or critical axe violations at WCAG 2.1 AA.
 * Runs on the Pixel 7 and desktop projects, like every end-to-end spec.
 */

async function signIn(page: Page, name: string): Promise<void> {
  await page.goto("/login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await expect(page).toHaveURL(/\/$/);
}

/**
 * Axe reads computed colours, so it must not run while a page fade is still
 * compositing (a half-faded label looks lighter than it is). Wait for every
 * running animation to finish instead of sleeping.
 */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const finite = document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.all(finite.map((animation) => animation.finished.catch(() => undefined)));
  });
}

/** A seeded student, so the profile and report screens render real sections. */
async function firstStudentId(): Promise<string> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required for the accessibility E2E");

  const sql = postgres(url, { prepare: false, max: 1 });
  try {
    const rows = await sql`
      select id from child where stage = 'student' order by id limit 1`;
    const row = rows[0] as { id: string } | undefined;
    if (!row) throw new Error("No demo student; run seed:demo");
    return row.id;
  } finally {
    await sql.end();
  }
}

test("key screens have no serious or critical axe violations", async ({ page }) => {
  const childId = await firstStudentId();
  await signIn(page, "Demo Admin");

  const screens = [
    { name: "Home", path: "/" },
    { name: "Child profile", path: `/children/${childId}` },
    { name: "Child journey report", path: `/reports/child/${childId}` },
  ];

  for (const screen of screens) {
    await page.goto(screen.path);
    await settle(page);

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();

    const blocking = results.violations
      .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
      .map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        help: violation.help,
        nodes: violation.nodes.map((node) => node.target).slice(0, 5),
      }));

    expect(blocking, `${screen.name} axe violations`).toEqual([]);
  }
});
