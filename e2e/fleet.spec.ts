import { expect, test } from "@playwright/test";

import { newWorkspace } from "./support/accounts";
import { asAgent, issueToken } from "./support/agents";
import { expectAccessible, expectNothingCutOff } from "./support/checks";
import { DEMO_SESSION } from "./support/env";
import { card } from "./support/locators";
import { openTab } from "./support/navigation";

const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1280, height: 800 };

test.describe("the seeded fleet", () => {
  test.use({ storageState: DEMO_SESSION });

  for (const viewport of [PHONE, LAPTOP]) {
    test(`Answer leads to that agent's request at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto("/w/globex");
      const row = card(page, /^The fleet/).getByRole("row", { name: /Finance clerk/ });
      await expect(row).toContainText("Needs you");
      const answer = row.getByRole("link", { name: /^Answer Finance clerk/ });
      const target = (await answer.getAttribute("href"))!;
      expect(target).toMatch(/^#task-/);
      await answer.click();
      await expect(page.locator(target)).toBeInViewport();
      await expect(page.locator(target)).toContainText("Finance clerk");
    });
  }
});

test("the fleet folds past six agents, three on a phone, and says what the fold hides", async ({ page }) => {
  test.slow();
  const { slug } = await newWorkspace(page, "Hooli");
  const tokens: string[] = [];
  await openTab(page, slug, "Agents");
  tokens.push(await issueToken(page, "Lead agent"));
  // Sub-agents that hold work each have their own row.
  await asAgent(tokens[0]!, async (lead) => {
    const { created } = await lead.call<{ created: { id: string }[] }>("capture_tasks", {
      tasks: Array.from({ length: 7 }, (_, index) => ({ title: `Job ${index + 1}`, status: "todo" })),
    });
    await lead.call("claim_task", { taskId: created[0]!.id });
    for (const [index, task] of created.slice(1).entries()) {
      const { token } = await lead.call<{ token: string }>("create_subagent", { name: `Helper ${index + 1}` });
      await asAgent(token, async (helper) => {
        await helper.call("claim_task", { taskId: task.id });
      });
    }
  });

  await page.goto(`/w/${slug}`);
  const fleet = card(page, /^The fleet/);
  const rows = fleet.locator("tr[data-agent]").filter({ visible: true });
  await expect(rows).toHaveCount(6);

  await page.setViewportSize(PHONE);
  await expect(rows).toHaveCount(3);
  await expectNothingCutOff(page);
  await fleet.getByRole("link", { name: "Show all 7 agents" }).click();
  await expect(page).toHaveURL(`/w/${slug}?fleet=all`);
  await expect(rows).toHaveCount(7);
  await expectAccessible(page);
  await page.reload();
  await expect(rows).toHaveCount(7);
  await fleet.getByRole("link", { name: "Show fewer" }).click();
  await expect(rows).toHaveCount(3);
});
