/**
 * Regenerates the user guide's screenshots (M8-07) at 360 px from demo data.
 *
 * Requires `AUTH_MODE=test` and a running server with the demo seed:
 *   AUTH_MODE=test APP_URL=http://localhost:3000 pnpm shots
 * The script only reads pages; it never saves an entry.
 */
import "dotenv/config";

import { mkdir } from "node:fs/promises";

import { chromium, type Page } from "@playwright/test";

const BASE = process.env.APP_URL ?? "http://localhost:3000";
const DIR = "docs/user-guide";

/** Freeze animations and transitions, so a half-faded page is not captured. */
async function settle(page: Page): Promise<void> {
  await page.addStyleTag({
    content: "*,*::before,*::after{animation:none!important;transition:none!important}",
  });
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}

async function shot(page: Page, name: string, fullPage = false): Promise<void> {
  await settle(page);
  await page.screenshot({ path: `${DIR}/${name}.png`, fullPage });
  console.log(`  ${name}.png`);
}

async function main(): Promise<void> {
  const loginOnly = process.env.SHOTS_LOGIN_ONLY === "1";
  if (!loginOnly && process.env.AUTH_MODE !== "test") {
    throw new Error("Run with AUTH_MODE=test against a demo-seeded server.");
  }
  await mkdir(DIR, { recursive: true });

  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 360, height: 800 },
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);

  await page.goto(`${BASE}/login`);
  await shot(page, "sign-in");

  if (loginOnly) {
    await browser.close();
    console.log(`Saved screenshots to ${DIR}`);
    return;
  }

  await page.getByRole("button", { name: /Demo Admin/ }).click();
  await page.waitForURL(`${BASE}/`);
  await shot(page, "home");

  await page.goto(`${BASE}/children`);
  await shot(page, "children");

  // Read the link targets and navigate directly: on a 360 px screen the fixed
  // bottom bar sits over the lower part of the list.
  const childHref = await page.locator("ul.grid li a").first().getAttribute("href");
  if (!childHref) throw new Error("No child card to open");
  await page.goto(`${BASE}${childHref}`);
  await shot(page, "child-profile");

  const observeHref = await page
    .getByRole("link", { name: "Observe", exact: true })
    .getAttribute("href");
  if (!observeHref) throw new Error("No Observe link on the profile");
  await page.goto(`${BASE}${observeHref}`);
  await page.getByRole("button", { name: "Observation", exact: true }).click();
  await page.locator("ul.max-h-72 li button").first().click();
  await shot(page, "observe");
  await page.locator("#observe-note").scrollIntoViewIfNeeded();
  await shot(page, "observe-details");

  const pages = [
    ["follow-ups", "/follow-ups"],
    ["duties", "/duties"],
    ["academics", "/academics"],
    ["admissions", "/admissions"],
    ["alumni", "/alumni"],
    ["reports", "/reports"],
    ["trends", "/reports/trends"],
    ["feedback", "/feedback"],
    ["settings", "/settings"],
  ] as const;

  for (const [name, path] of pages) {
    await page.goto(`${BASE}${path}`);
    await shot(page, name);
  }

  await browser.close();
  console.log(`Saved screenshots to ${DIR}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
