import { expect, test } from "@playwright/test";

import { newWorkspace } from "./support/accounts";
import { asAgent, issueToken } from "./support/agents";
import { expectAccessible } from "./support/checks";
import { popover } from "./support/locators";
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

test("when an agent reports stays as it was saved, for every agent and for one", async ({ page }) => {
  const { slug } = await newWorkspace(page, "Raviga");
  await openTab(page, slug, "Agents");
  await issueToken(page, "Researcher");
  await page.goto(`/w/${slug}/agents/usage`);

  // What its row says; its closed Change panel lists every choice, so the row as a whole does not tell.
  const row = page.locator("[data-reporter=Researcher]");
  const says = (text: string) => expect(row.locator("p").filter({ hasText: text })).toBeVisible();

  // The form is emptied after each save; what it falls back to is the choice just saved.
  const everyone = page.locator("#usage-every-everyone");
  const save = page.locator("#reporting").getByRole("button", { name: "Save" }).first();
  for (const label of ["Once a day", "At the end of each session"]) {
    await everyone.selectOption({ label });
    await save.click();
    await says(label);
    await expect(everyone.locator("option:checked")).toHaveText(label);
  }
  await page.reload();
  await expect(everyone.locator("option:checked")).toHaveText("At the end of each session");

  // One agent's own choice: the panel is whole on the screen, and opens again on what was saved.
  const own = popover(row, "Change");
  await own.locator("summary").click();
  await own.getByLabel("When to report").click({ trial: true });
  await own.getByLabel("When to report").selectOption({ label: "Once a day" });
  await own.getByRole("button", { name: "Save" }).click();
  await says("Once a day, its own choice");
  await own.locator("summary").click();
  await expect(own.getByLabel("When to report").locator("option:checked")).toHaveText("Once a day");
});
