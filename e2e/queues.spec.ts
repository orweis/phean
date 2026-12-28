import { expect, test } from "@playwright/test";

import { newWorkspace } from "./support/accounts";
import { asAgent, issueToken } from "./support/agents";
import { expectAccessible } from "./support/checks";
import { popover } from "./support/locators";
import { openTab } from "./support/navigation";

/**
 * A Smart Queue from end to end: a person makes one, connects its worker and adds work; the
 * orchestrator plans it over MCP; the worker takes the top task, reports what it cost and finishes;
 * the person overrules the plan, puts back what the orchestrator retired, and reads the usage.
 */
test("a person sets a queue up, its orchestrator plans it and a worker works through it", async ({ page }) => {
  test.slow();
  const { slug } = await newWorkspace(page, "Hooli");
  let planner = "";
  let builder = "";
  let queueUrl = "";

  await test.step("a person makes the queue and adds a worker", async () => {
    await openTab(page, slug, "Agents");
    planner = await issueToken(page, "Planner");
    await page.goto(`/w/${slug}/agents`);
    builder = await issueToken(page, "Builder");
    await page.goto(`/w/${slug}/queues`);
    const form = popover(page, "New queue");
    await form.locator("summary").click();
    await form.getByLabel("Name").fill("Beta launch");
    await form.getByLabel("Guidance").fill("What blocks sign-up comes first.");
    await form.getByLabel("Orchestrator").selectOption({ label: "Planner" });
    await form.getByRole("button", { name: "Create" }).click();
    await expect(page).toHaveURL(/\/queues\/sq_\w+\?view=settings$/);
    queueUrl = page.url().split("?")[0]!;

    const add = popover(page, "Add worker");
    await add.locator("summary").click();
    await add.getByLabel("Agent").selectOption({ label: "Builder" });
    await add.getByLabel("Skills").fill("code, writing");
    await add.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.locator("[data-queue-worker]").filter({ hasText: "Builder" })).toContainText("code, writing");
  });

  await test.step("and work", async () => {
    await page.goto(queueUrl);
    for (const title of ["Fix the login loop", "Write the welcome email", "Move the old wiki"]) {
      const add = popover(page, "Add task");
      await add.locator("summary").click();
      await add.getByLabel("Task", { exact: true }).fill(title);
      await add.getByRole("button", { name: "Add", exact: true }).click();
      await expect(page.locator("[data-queue-task]").filter({ hasText: title })).toBeVisible();
    }
  });

  const queueId = queueUrl.split("/").at(-1)!;
  await test.step("the orchestrator plans it", async () => {
    await asAgent(planner, async (agent) => {
      const view = await agent.call<{ tasks: { taskId: string; title: string }[] }>("get_queue", { queueId });
      const id = (title: string) => view.tasks.find((task) => task.title === title)!.taskId;
      await agent.call("plan_queue", {
        queueId,
        summary: "Login first, since it blocks sign-up. The wiki can go: nobody reads it.",
        update: [{ taskId: id("Fix the login loop"), why: "It blocks sign-up." }],
        retire: [{ taskId: id("Move the old wiki"), reason: "Nobody reads it any more." }],
        order: [id("Fix the login loop"), id("Write the welcome email")],
      });
    });
    await page.goto(queueUrl);
    await expect(page.locator("[data-queue-task]").first()).toContainText("It blocks sign-up.");
    await expect(page.getByText("The wiki can go", { exact: false })).toBeVisible();
  });

  await test.step("the person puts a task on top and restores the retired one", async () => {
    const email = page.locator("[data-queue-task]").filter({ hasText: "Write the welcome email" });
    await email.locator("summary").click();
    await email.getByRole("button", { name: "Move to top" }).click();
    await expect(page.locator("[data-queue-task]").first()).toContainText("Write the welcome email");
    await page.getByRole("button", { name: "Restore “Move the old wiki”" }).click();
    await expect(page.locator("[data-queue-task]").filter({ hasText: "Move the old wiki" })).toBeVisible();
  });

  await test.step("the worker gets the top task and says what it cost", async () => {
    await asAgent(builder, async (agent) => {
      const { handedOut } = await agent.call<{ handedOut: { task: { id: string; title: string } } }>("next_from_queue", {});
      expect(handedOut.task.title).toBe("Write the welcome email");
      await agent.call("complete_task", { taskId: handedOut.task.id, note: "Sent for review.", usage: { model: "grok-4", inputTokens: 40_000, outputTokens: 8_000, costUsd: 0.21, minutes: 12 } });
    });
    await page.goto(`${queueUrl}?view=usage`);
    await expect(page.getByRole("table", { name: "Usage by agent" })).toContainText("48K");
    await expect(page.getByRole("table", { name: "Usage by model" })).toContainText("grok-4");
    await expectAccessible(page);
  });

  await test.step("the person pauses the queue, and nothing more goes out", async () => {
    await page.goto(queueUrl);
    await page.locator("summary[aria-label='More actions for Beta launch']").click();
    await page.getByRole("button", { name: "Pause" }).click();
    await expect(page.getByText("Paused", { exact: true })).toBeVisible();
    await asAgent(builder, async (agent) => {
      const { handedOut } = await agent.call<{ handedOut: unknown }>("next_from_queue", {});
      expect(handedOut).toBeNull();
    });
  });
});

test("an agent proposes a queue, and it runs only once a person starts it", async ({ page }) => {
  const { slug } = await newWorkspace(page, "Pied Piper");
  await openTab(page, slug, "Agents");
  const token = await issueToken(page, "Planner");
  await asAgent(token, (agent) => agent.call("define_queue", { name: "Bug triage", guidance: "Crashes first.", orchestrator: "Planner" }));
  await page.goto(`/w/${slug}/queues`);
  await expect(page.getByRole("heading", { name: "1 queue proposed by agents" })).toBeVisible();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("heading", { name: /proposed by agents/ })).toBeHidden();
  await expect(page.locator("[data-queue]").filter({ hasText: "Bug triage" })).toBeVisible();
});

test("an agent edits a queue, and its person sees why and brings the earlier guidance back", async ({ page }) => {
  const { slug } = await newWorkspace(page, "Aviato");
  await openTab(page, slug, "Agents");
  const token = await issueToken(page, "Planner");
  await asAgent(token, async (agent) => {
    const { queue } = await agent.call<{ queue: { id: string } }>("define_queue", { name: "Bug triage", guidance: "Crashes first.", orchestrator: "Planner" });
    const { asOf } = await agent.call<{ asOf: string }>("get_queue", { queueId: queue.id });
    await agent.call("update_queue", { queueId: queue.id, asOf, guidance: "Payments first, then crashes.", reason: "Refunds are failing since Monday." });
    await page.goto(`/w/${slug}/queues/${queue.id}?view=settings`);
  });
  const edit = page.locator("[data-queue-edit]").first();
  await expect(edit).toContainText("Planner changed the guidance");
  await expect(edit).toContainText("Refunds are failing since Monday.");
  await expect(page.getByLabel("Guidance", { exact: true })).toHaveValue("Payments first, then crashes.");
  await edit.getByText("Guidance before this change").click();
  await edit.getByRole("button", { name: "Bring this back" }).click();
  await expect(page.locator("[data-queue-edit]")).toHaveCount(2);
  await expect(page.getByLabel("Guidance", { exact: true })).toHaveValue("Crashes first.");
});
