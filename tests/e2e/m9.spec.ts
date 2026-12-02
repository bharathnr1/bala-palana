import { expect, test } from "@playwright/test";

/**
 * M9-04 sign-in options. The suite runs with AUTH_MODE=test, so the Google
 * and email-code forms are rendered but not submitted; their provider flows
 * are verified manually once H3/H4 are configured.
 */
test("the login page offers Google and email-code sign-in next to password", async ({
  page,
}) => {
  await page.goto("/login");

  await expect(page.locator("#password")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Email me a code" })).toBeVisible();
});

test("the auth callback without a code returns to login with an error", async ({ page }) => {
  await page.goto("/auth/callback");

  await expect(page).toHaveURL(/\/login\?error=oauth/);
  await expect(page.getByText("Google sign-in could not be started")).toBeVisible();
});