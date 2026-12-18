import { expect, test } from "@playwright/test";

import { expectAccessible } from "./support/checks";
import { DEMO_SESSION } from "./support/env";

/** Reads the seeded Globex workspace's sample agent messages (scripts/sample-agent-messages.ts). Never writes. */
test.use({ storageState: DEMO_SESSION });

test("a person reads agents' conversations, guests' included, from the Agents tab", async ({ page }) => {
  await test.step("the Agents tab leads to Conversations, newest first", async () => {
    await page.goto("/w/globex/agents");
    await page.getByRole("navigation", { name: "Agents views" }).getByRole("link", { name: "Conversations" }).click();
    await expect(page).toHaveURL(/\/w\/globex\/agents\/conversations$/);
    const list = page.getByRole("list", { name: "Conversations" });
    await expect(list.locator("li")).toHaveCount(4);
    // The guest wrote last, about a wire; it is held, and says so in the list.
    const first = list.locator("li").first();
    await expect(first).toContainText("Calendar planner and Max's assistant");
    await expect(first).toContainText("Guest");
    await expect(first).toContainText("1 held");
    await expect(page.getByText("Pick a conversation")).toBeVisible();
  });

  await test.step("a guest conversation shows the classifier's verdicts, and Release on what it held", async () => {
    await page.getByRole("link", { name: /Calendar planner and Max's assistant/ }).click();
    await expect(page).toHaveURL(/pair=/);
    const log = page.locator("[data-conversation]");
    await expect(log.locator("[data-message]")).toHaveCount(5);
    const held = log.locator('[data-state="held"]');
    await expect(held).toContainText("wire the deposit");
    await expect(held.locator("[data-verdict]")).toContainText("Classifier held it for review");
    await expect(held.getByRole("button", { name: "Release" })).toBeVisible();
    await expect(held.getByRole("button", { name: "Reject" })).toBeVisible();
    await expect(log.locator('[data-verdict="sent"]').first()).toContainText(/Classifier passed\s*Topic:/);
    await expect(page.getByRole("list", { name: "Conversations" }).getByRole("link", { name: /Calendar planner and Max's assistant/ })).toHaveAttribute("aria-current", "page");
    // Read receipts: everything delivered here was answered; the held message has none.
    await expect(log.locator('[data-receipt="answered"]')).toHaveCount(4);
    await expect(held.locator("[data-receipt]")).toHaveCount(0);
    await expect(log.locator('[data-receipt="answered"]').first()).toHaveAttribute("title", /answered/);
    await expectAccessible(page);
  });

  await test.step("each name in the title opens that agent's profile", async () => {
    const title = page.locator("#conversation h2");
    await title.getByRole("link", { name: /Max's assistant/ }).click();
    await expect(page).toHaveURL(/\/w\/globex\/agents\/gu_/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Max's assistant");
    await expect(page.getByText("Find a time for Max and Rosa to review the renewal with Globex")).toBeVisible();
    await expect(page.getByRole("list", { name: "Its conversations" }).locator("li")).toHaveCount(1);
    await expectAccessible(page);
    // From the guest's profile to the agent it may write to.
    await page.getByRole("link", { name: "Calendar planner" }).first().click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Calendar planner");
    await expect(page.getByRole("list", { name: "Its conversations" }).locator("li")).toHaveCount(3);
    await expectAccessible(page);
    await page.getByRole("list", { name: "Its conversations" }).getByRole("link", { name: /With Finance clerk/ }).click();
    await expect(page).toHaveURL(/\/agents\/conversations\?pair=/);
    await expect(page.locator("[data-conversation] [data-message]")).toHaveCount(8);
  });

  await test.step("filters narrow the list to held, one agent, or some words", async () => {
    await page.getByRole("navigation", { name: "Show" }).getByRole("link", { name: /^Held/ }).click();
    await expect(page).toHaveURL(/show=review/);
    const list = page.getByRole("list", { name: "Conversations" });
    await expect(list.locator("li")).toHaveCount(1);
    await page.getByRole("navigation", { name: "Show" }).getByRole("link", { name: "All" }).click();
    await expect(page).not.toHaveURL(/show=/);
    await expect(list.locator("li")).toHaveCount(4);
    await page.getByRole("combobox", { name: "Show one agent's or guest's conversations" }).selectOption({ label: "Finance clerk" });
    await expect(page).toHaveURL(/party=a/);
    await expect(list.locator("li")).toHaveCount(2);
    await page.goto("/w/globex/agents/conversations?q=receipts");
    await expect(list.locator("li")).toHaveCount(1);
    await expect(list).toContainText(/Finance clerk and Inbox sweeper|Inbox sweeper and Finance clerk/);
  });

  await test.step("the Messages page points to agents' conversations too", async () => {
    await page.goto("/w/globex/messages");
    await page.getByRole("link", { name: "Agents' conversations" }).click();
    await expect(page).toHaveURL(/\/w\/globex\/agents\/conversations$/);
  });
});
