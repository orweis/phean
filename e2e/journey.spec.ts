import { expect, test } from "@playwright/test";

import { isoDayFromToday } from "../src/lib/dates";
import { slugify } from "../src/lib/domain";
import { createWorkspace, newPerson, runId, signUp } from "./support/accounts";
import { asAgent, issueToken } from "./support/agents";
import { card, lane } from "./support/locators";
import { openTab } from "./support/navigation";

interface Task {
  id: string;
  title: string;
}

/**
 * The whole loop on a fresh account: a person signs up and connects an agent, the agent
 * proposes a project and captures work over MCP, the person approves it, moves the work along,
 * and reads it back on the diagrams.
 */
test("an owner and an agent run a workspace end to end", async ({ page }) => {
  test.slow();
  const run = runId();
  const workspace = { name: `Initech ${run}`, slug: slugify(`Initech ${run}`) };
  let token = "";
  let goalId = "";
  let tasks: Record<"late" | "claimed" | "unfiled", Task>;

  await test.step("sign up", async () => {
    await signUp(page, newPerson("Olive Owner"));
    await expect(page.getByText("No workspaces yet")).toBeVisible();
  });

  await test.step("create a workspace", async () => {
    await createWorkspace(page, workspace.name);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(workspace.name);
    await expect(page.getByText("Nothing is waiting on you.")).toBeVisible();
  });

  await test.step("issue an agent token", async () => {
    await page.getByRole("link", { name: "Connect an agent" }).click();
    await expect(page).toHaveURL(`/w/${workspace.slug}/agents`);
    token = await issueToken(page, "Inbox sweeper");
    await expect(page.getByRole("tablist", { name: "MCP client" }).getByRole("tab")).not.toHaveCount(0);
    await expect(page.getByRole("tabpanel")).toContainText(token);
  });

  await test.step("the agent proposes a project and captures work over MCP", async () => {
    await asAgent(token, async (agent) => {
      const me = await agent.call<{ workspace: { slug: string } }>("whoami");
      expect(me.workspace.slug).toBe(workspace.slug);

      const { project } = await agent.call<{ project: { id: string; status: string } }>("create_project", {
        title: "Close the quarter",
        description: "Books reconciled and the board pack sent.",
      });
      expect(project.status).toBe("proposed");
      goalId = project.id;

      const { created } = await agent.call<{ created: Task[] }>("capture_tasks", {
        tasks: [
          { title: "Reconcile the payouts", source: "email", sourceRef: `gmail:${run}/1`, dueDate: isoDayFromToday(-1), projectId: goalId },
          { title: "Send the board pack", source: "calendar", sourceRef: `gcal:${run}/2`, dueDate: isoDayFromToday(3), projectId: goalId, status: "todo" },
          { title: "Book the offsite venue", source: "slack", sourceRef: `slack:${run}/3` },
        ],
      });
      const [late, claimed, unfiled] = created;
      tasks = { late: late!, claimed: claimed!, unfiled: unfiled! };
      await agent.call("claim_task", { taskId: tasks.claimed.id });
    });
  });

  await test.step("the owner approves the proposed project", async () => {
    await openTab(page, workspace.slug, "Overview");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(workspace.name);
    const sentence = page.getByText("1 project awaits your approval and 1 task is late.");
    await expect(sentence).toBeVisible();
    // Each clause leads to the card that holds it.
    await expect(sentence.getByRole("link", { name: "1 task is late" })).toHaveAttribute("href", "#late");

    const pending = page.locator(`[data-goal="${goalId}"]`);
    await expect(card(page, "1 project to approve")).toBeVisible();
    await expect(pending).toContainText("Proposed by Inbox sweeper");
    await pending.getByRole("button", { name: "Approve" }).click();
    await expect(pending).toHaveCount(0);

    await expect(card(page, "Project map").getByRole("link", { name: "Close the quarter" })).toBeVisible();
    await expect(card(page, "Late").locator(`[data-task="${tasks.late.id}"]`)).toContainText("Reconcile the payouts");
    await expect(card(page, "On the line").locator(`[data-task="${tasks.late.id}"]`)).toContainText(/Late, due/);
    // What an agent holds shows on its row, and not among the work still to pick up.
    await expect(card(page, /^The fleet/).getByRole("row", { name: /Inbox sweeper/ })).toContainText(/Working.*Send the board pack/);
    await expect(card(page, "Up next").locator(`[data-task="${tasks.claimed.id}"]`)).toHaveCount(0);
    await expect(card(page, "On the line").getByRole("list", { name: "Open work by status" })).toHaveText(
      /Inbox 2.*In progress 1/,
    );
  });

  await test.step("move a task across the board", async () => {
    await openTab(page, workspace.slug, "Tasks");
    const task = (status: Parameters<typeof lane>[1]) => lane(page, status).locator(`[data-task="${tasks.unfiled.id}"]`);

    await task("inbox").getByRole("button", { name: "Accept" }).click();
    await task("todo").getByRole("button", { name: "Start" }).click();
    await task("in_progress").getByRole("button", { name: "Done" }).click();
    await expect(task("done")).toContainText("Book the offsite venue");
    const status = page.locator("[data-status-region]");
    await expect(status).toContainText("Done: “Book the offsite venue”");

    // Drop is in the card's ⋯ menu, and Undo puts the task back where it stood.
    await task("done").getByRole("button", { name: "Reopen" }).click();
    const more = task("todo").locator("details").filter({ has: page.locator('summary[aria-label="More actions for Book the offsite venue"]') });
    await more.locator("summary").click();
    await more.getByRole("button", { name: "Drop" }).click();
    await expect(status).toContainText("Dropped “Book the offsite venue”");
    await expect(lane(page, "todo").locator(`[data-task="${tasks.unfiled.id}"]`)).toHaveCount(0);
    await status.getByRole("button", { name: "Undo" }).click();
    await expect(status).toContainText("“Book the offsite venue” is back in To do.");

    // The ⋯ menu moves a card to any stage in one step: here straight from To do to Done.
    await more.locator("summary").click();
    await expect(more.getByRole("group", { name: "Move to" }).getByRole("button")).toHaveText(["Inbox", "In progress", "Done", "Backlog"]);
    await more.getByRole("group", { name: "Move to" }).getByRole("button", { name: "Done" }).click();
    await expect(task("done")).toContainText("Book the offsite venue");
    await expect(status).toContainText("Moved “Book the offsite venue” to Done");
    await expect(lane(page, "in_progress").locator(`[data-task="${tasks.claimed.id}"]`)).toContainText("Inbox sweeper");
  });

  await test.step("the timeline draws every task's journey", async () => {
    await openTab(page, workspace.slug, "Timeline");
    await expect(page.getByRole("navigation", { name: "Time window" }).getByRole("link", { name: "14 days" })).toHaveAttribute("aria-current", "page");

    const goalTracks = page.getByRole("region", { name: "Close the quarter" });
    await expect(goalTracks.locator("li[data-task]")).toHaveCount(2);
    await expect(goalTracks.locator(`[data-task="${tasks.late.id}"]`)).toContainText(/Late, due/);
    await expect(goalTracks.locator(`[data-task="${tasks.claimed.id}"] [data-segment="in_progress"]`)).toHaveCount(1);

    const unfiled = page.getByRole("region", { name: "Not filed under a project" }).locator(`[data-task="${tasks.unfiled.id}"]`);
    await expect(unfiled).toContainText("Done");
    await expect(unfiled.locator('[data-end="arrived"]')).toHaveCount(1);
    await expect(card(page, "How the work moved")).toContainText("The flow fills in after a few days");
    await expect(card(page, "How the work moved")).toContainText(/In these 14 days: \d+ finished/);

    await page.getByRole("link", { name: "30 days" }).click();
    await expect(page).toHaveURL(/days=30/);
    await expect(page.getByRole("link", { name: "30 days" })).toHaveAttribute("aria-current", "page");
  });

  await test.step("the project page rolls up its tasks", async () => {
    await page.getByRole("region", { name: "Close the quarter" }).getByRole("link", { name: "Close the quarter" }).click();
    await expect(page).toHaveURL(`/w/${workspace.slug}/projects/${goalId}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Close the quarter");
    await expect(page.getByRole("list", { name: "Tasks by status" })).toHaveText(/Inbox 1.*In progress 1/);
    await expect(card(page, "Tasks").locator("li[data-task]")).toHaveCount(2);
  });

  await test.step("the workspaces table shows the new workspace's open work", async () => {
    await page.goto("/workspaces");
    const row = page.getByRole("row").filter({ hasText: workspace.name });
    await expect(row.getByRole("img")).toHaveAccessibleName(`${workspace.name} open work: 1 inbox, 1 in progress`);
  });
});
