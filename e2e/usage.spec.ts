import { expect, test } from "@playwright/test";

import { newWorkspace } from "./support/accounts";
import { asAgent, issueToken } from "./support/agents";
import { expectAccessible } from "./support/checks";
import { openTab } from "./support/navigation";

/** A person says when agents report; an agent on no queue reads that, reports, and the page shows what is left of its plan. */
test("a person asks for usage reports, and an agent's limits and spending show up", async ({ page }) => {
  const { slug } = await newWorkspace(page, "Initech");
  await openTab(page, slug, "Agents");
  const token = await issueToken(page, "Researcher");
  await asAgent(token, async (agent) => expect((await agent.call<{ usageReporting: unknown }>("whoami", {})).usageReporting).toBeNull());

  await page.goto(`/w/${slug}/agents`);
  await page.getByRole("link", { name: "Usage", exact: true }).click();
  await expect(page).toHaveURL(/\/agents\/usage$/);
  const card = page.locator("#reporting");
  await card.getByLabel("When to report").first().selectOption({ label: "Once a day" });
  await card.getByLabel("Anything else").first().fill("Say when a limit passes 80%.");
  await card.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByRole("button", { name: "Copy instruction" })).toBeVisible();
  await expect(page.locator("[data-reporter=Researcher]")).toContainText("No report yet");

  await asAgent(token, async (agent) => {
    const { usageReporting } = await agent.call<{ usageReporting: { instruction: string } }>("whoami", {});
    expect(usageReporting.instruction).toContain("Say when a limit passes 80%.");
    await agent.call("report_usage", {
      usage: { model: "grok-4", tokens: 48_000, costUsd: 0.21 },
      plans: [
        {
          name: "SuperGrok",
          limits: [{ name: "Weekly", usedPercent: 100, windowMinutes: 10_080, resetsAt: new Date(Date.now() + 50 * 3_600_000).toISOString() }],
          beyond: { enabled: true, used: 4.5, limit: 20 },
        },
      ],
    });
  });
  await page.reload();
  await expect(page.locator("[data-reporter=Researcher]")).toContainText("Reports");
  const plan = page.locator("[data-plan]").filter({ hasText: "SuperGrok" });
  await expect(plan).toContainText("On extra usage");
  await expect(plan).toContainText("$4.50");
  await expect(page.getByRole("table", { name: "Usage by model" })).toContainText("grok-4");
  await expectAccessible(page);
});
