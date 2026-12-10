import { expect, test, type Page } from "@playwright/test";

/**
 * The M3-06 role check: a coordinator builds a team in the cycle the board
 * shows, swaps a child mid-cycle, and "Who was on duty" answers correctly on
 * both sides of the swap.
 *
 * Runs with test sign-in against the seeded demo database (06-testing
 * § Fixtures); the children are named uniquely so a repeat cannot be mistaken
 * for an earlier run's.
 */

async function signIn(page: Page, name: string): Promise<void> {
  await page.goto("/login");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function createChild(page: Page, fullName: string): Promise<void> {
  await page.goto("/children/new");
  await page.fill("#fullName", fullName);
  await page.check('input[name="consent"]');
  await page.getByRole("button", { name: "Save child" }).click();
  await expect(page).toHaveURL(/\/children\/[0-9a-f-]{36}$/);
}

/** The next calendar day, in the `YYYY-MM-DD` shape a date input takes. */
function nextDay(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

test("a teacher sees the board without any write controls", async ({ page }) => {
  await signIn(page, "Demo Teacher");
  await page.goto("/duties");

  await expect(page.getByRole("heading", { name: "Duties" })).toBeVisible();
  await expect(page.getByRole("button", { name: "＋ Team" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit dates" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy last cycle" })).toHaveCount(0);
  // The roster is read-only text, not a button that looks tappable but does
  // nothing.
  await expect(page.locator("button[draggable]")).toHaveCount(0);
});

test("the cycle switcher closes an open editor instead of carrying stale dates", async ({
  page,
}) => {
  await signIn(page, "Demo Coordinator");
  await page.goto("/duties");

  await page.getByRole("button", { name: "Edit dates" }).click();
  await expect(page.locator('input[name="startOn"]')).toBeVisible();

  await page.getByRole("link", { name: "Next cycle" }).click();
  await expect(page).toHaveURL(/cycle=/);

  await expect(page.locator('input[name="startOn"]')).toHaveCount(0);
});

test("merging closes the dates editor instead of leaving stale dates", async ({ page }) => {
  // The cycle calendar is shared by both browser projects; one run is enough.
  test.skip(test.info().project.name !== "pixel-7", "shared cycle calendar");
  await signIn(page, "Demo Coordinator");
  await page.goto("/duties");
  await expect(page.getByRole("button", { name: "Edit dates" })).toBeVisible();

  // Work on the last cycle, which the other tests do not touch.
  const next = page.getByRole("link", { name: "Next cycle" });
  const cycleLabel = page.locator("p.min-w-0.flex-1").first();
  while ((await next.getAttribute("aria-disabled")) !== "true") {
    const previous = await cycleLabel.innerText();
    await next.click();
    await expect(cycleLabel).not.toHaveText(previous);
  }

  await page.getByRole("button", { name: "Edit dates" }).click();
  const startOn = await page.locator('input[name="startOn"]').inputValue();
  const endOn = await page.locator('input[name="endOn"]').inputValue();
  const splitOn = nextDay(startOn);
  test.skip(splitOn > endOn, "the last cycle is too short to split");

  await page.getByRole("button", { name: "Split" }).click();
  await page.locator('input[name="on"]').fill(splitOn);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator('input[name="on"]')).toHaveCount(0);

  // The first half is selected. Open its dates, then merge the second half
  // back in; the editor must not keep the pre-merge range.
  await page.getByRole("button", { name: "Edit dates" }).click();
  await expect(page.locator('input[name="startOn"]')).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Merge with next" }).click();

  await expect(page.locator('input[name="startOn"]')).toHaveCount(0);

  // A skipped cycle is not a dead end: Reopen puts it back to planned.
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByText("Skipped", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Reopen" }).click();
  await expect(page.getByText("Planned", { exact: true })).toBeVisible();
});

test("a coordinator swaps a child mid-cycle and the lookup follows the dates", async ({
  page,
}) => {
  const stamp = Date.now();
  const outgoing = `FLOW Duty Out ${stamp}`;
  const incoming = `FLOW Duty In ${stamp}`;

  await signIn(page, "Demo Coordinator");
  await createChild(page, outgoing);
  await createChild(page, incoming);

  await page.goto("/duties");

  // The cycle on screen: its first day, read from the edit-dates panel.
  await page.getByRole("button", { name: "Edit dates" }).click();
  const startOn = await page.locator('input[name="startOn"]').inputValue();
  const swapOn = nextDay(startOn);
  await page.getByRole("button", { name: "Edit dates" }).click();

  // Each browser project works under its own duty. The two projects share one
  // database and run in parallel, so adding to the same duty would make the
  // team count and the label locators race.
  const dutyIndex = test.info().project.name === "pixel-7" ? 0 : 1;
  const dutySection = page.locator("section[aria-labelledby^='duty-']").nth(dutyIndex);
  const dutyLabel = (await dutySection.locator("h2").innerText()).trim();
  const teamCards = dutySection.locator("section[aria-label]");
  const teamsBefore = await teamCards.count();
  await dutySection.getByRole("button", { name: "＋ Team" }).click();
  // Wait for the new card before reading its label; the click only starts the
  // server action. The label is unique within this duty, so scope the locator
  // to the section rather than the whole board.
  await expect(teamCards).toHaveCount(teamsBefore + 1);
  const teamLabel = await teamCards.last().getAttribute("aria-label");
  if (!teamLabel) throw new Error("the new team has no label");
  const team = dutySection.locator(`section[aria-label="${teamLabel}"]`);
  await expect(team).toBeVisible();

  for (const name of [outgoing, incoming]) {
    await team.getByRole("button", { name: "＋ Add children" }).click();
    const picker = page.getByRole("dialog");
    await picker.locator('input[type="search"]').fill(name);
    await picker.getByRole("button", { name: new RegExp(name) }).first().click();
    await picker.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }

  // Outgoing leaves after the first day; incoming starts the day after.
  await team.getByRole("button", { name: new RegExp(outgoing) }).click();
  let sheet = page.getByRole("dialog");
  await sheet.getByLabel("To").fill(startOn);
  await sheet.getByRole("button", { name: "Set dates" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await team.getByRole("button", { name: new RegExp(incoming) }).click();
  sheet = page.getByRole("dialog");
  await sheet.getByLabel("From").fill(swapOn);
  await sheet.getByRole("button", { name: "Set dates" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The lookup answers each side of the swap with the right child. It defaults
  // to the first duty, so select the one this project used. The board links to
  // it, so the test follows the same path a coordinator takes.
  await page.getByRole("link", { name: "Who was on duty" }).click();
  await expect(page).toHaveURL(/\/duties\/lookup$/);
  await page.getByLabel("Duty").selectOption({ label: dutyLabel });
  await page.getByLabel("Day").fill(startOn);
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page.getByRole("link", { name: new RegExp(outgoing) })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(incoming) })).toHaveCount(0);

  await page.getByLabel("Day").fill(swapOn);
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page.getByRole("link", { name: new RegExp(incoming) })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(outgoing) })).toHaveCount(0);

  // The team can be removed again, which is what unblocks copying a cycle
  // after a mistaken "＋ Team".
  await page.goto("/duties");
  const created = dutySection.locator(`section[aria-label="${teamLabel}"]`);
  page.once("dialog", (dialog) => dialog.accept());
  await created.getByRole("button", { name: "Remove team" }).click();
  await expect(created).toHaveCount(0);
});
