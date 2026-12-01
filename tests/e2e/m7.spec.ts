import { expect, test, type Page } from "@playwright/test";

/**
 * The M7-02 role checks: the admin records a fee and a payment, while
 * management and coordinator read the same screen and a teacher cannot open
 * it at all (03-auth-and-access § Permission matrix).
 *
 * Runs with test sign-in against the seeded demo database (06-testing
 * § Fixtures); the child's name is unique per run.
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

test("only the admin writes fees; management and coordinator read", async ({ page }, testInfo) => {
  // Both browser projects share one database; the project name keeps them apart.
  const childName = `FLOW Fees ${testInfo.project.name}-${Date.now()}`;

  await signIn(page, "Demo Admin");
  const childUrl = await createChild(page, childName);

  // Add a due amount on the profile's Fees tab.
  await page.goto(`${childUrl}?tab=fees`);
  const addForm = page.locator("form").filter({ has: page.getByRole("button", { name: "Add fee" }) });
  await addForm.getByLabel("Description").fill("Term 1 school fees");
  await addForm.getByLabel("Amount (₹)").fill("1000");
  await addForm.getByRole("button", { name: "Add fee" }).click();
  await expect(page.getByText("Fee added.")).toBeVisible();

  const feeCard = page.locator("li").filter({ hasText: "Term 1 school fees" });
  await expect(feeCard).toContainText("₹1,000.00 due");

  // Record a part payment against that fee.
  await feeCard.getByText("Record a payment").click();
  const paymentForm = feeCard.locator("form").filter({
    has: page.getByRole("button", { name: "Save payment" }),
  });
  await paymentForm.getByLabel("Amount (₹)").fill("400");
  await paymentForm.getByLabel("Mode").selectOption({ label: "Cash" });
  await paymentForm.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText("Payment recorded.")).toBeVisible();
  await expect(feeCard).toContainText("₹400.00 paid");
  await expect(feeCard).toContainText("₹600.00 due");

  // The pending list carries the child, and its link returns to the tab.
  await page.goto("/fees/pending");
  const pendingRow = page.locator("li").filter({ hasText: childName });
  await expect(pendingRow).toContainText("₹600.00");

  // Management and coordinator can read the tab but get no write controls.
  for (const role of ["Demo Management", "Demo Coordinator"]) {
    await signOut(page);
    await signIn(page, role);
    await page.goto(`${childUrl}?tab=fees`);
    await expect(page.getByText("You can read fees but not change them.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add fee" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save payment" })).toHaveCount(0);
    await page.goto("/fees/pending");
    await expect(page.getByRole("link", { name: childName })).toBeVisible();
  }

  // A teacher has no Fees screen and no Fees tab.
  await signOut(page);
  await signIn(page, "Demo Teacher");
  await page.goto("/fees/pending");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();

  await page.goto(`${childUrl}?tab=fees`);
  await expect(page.getByRole("link", { name: "Fees", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Page not found" })).toHaveCount(0);
});
