import { expect, test } from "@playwright/test";

import { newWorkspace } from "./support/accounts";
import { card, lane, popover } from "./support/locators";
import { asAgent, issueToken } from "./support/agents";
import { openTab } from "./support/navigation";

/** Projects inside Tasks: found and picked from the filter, edited and decided in place, without leaving the page. */
test("a person filters Tasks by project, and edits and closes one without leaving", async ({ page }) => {
  test.slow();
  const { slug } = await newWorkspace(page, "Tyrell");
  await openTab(page, slug, "Agents");
  const token = await issueToken(page, "Scout");
  const { officeId } = await asAgent(token, async (agent) => {
    const { project } = await agent.call<{ project: { id: string } }>("create_project", { title: "Move ofice" });
    await agent.call("create_project", { title: "Hire a lawyer" });
    await agent.call("capture_tasks", {
      tasks: [
        { title: "Book the movers", projectId: project.id, status: "todo" },
        { title: "Water the plants", status: "todo" },
      ],
    });
    return { officeId: project.id };
  });

  const filter = popover(page, "Project:");
  const bar = page.locator("[data-project-bar]");

  await test.step("pick a project by keyboard, and its bar shows where it stands", async () => {
    await page.goto(`/w/${slug}/board`);
    await expect(lane(page, "todo")).toContainText("Water the plants");
    await filter.locator("summary").click();
    await page.keyboard.press("ArrowDown");
    await filter.getByRole("link", { name: /^Move ofice/ }).press("Enter");
    await expect(page).toHaveURL(`/w/${slug}/board?project=${officeId}`);
    await expect(lane(page, "todo")).toContainText("Book the movers");
    await expect(lane(page, "todo")).not.toContainText("Water the plants");
    await expect(bar).toContainText("0 of 1 done");
  });

  await test.step("approve it, then fix its title in place", async () => {
    await bar.getByRole("button", { name: "Approve" }).click();
    await expect(page.locator("[data-status-region]")).toContainText("Approved “Move ofice”");
    await expect(bar.getByRole("button", { name: "Approve" })).toHaveCount(0);
    const edit = bar.locator("details").filter({ has: page.locator('summary[aria-label^="Edit"]') });
    await edit.locator("summary").click();
    const title = edit.getByRole("textbox", { name: "Title" });
    await expect(title).toBeFocused();
    await title.fill("   ");
    await edit.getByRole("button", { name: "Save changes" }).click();
    await expect(edit.getByRole("alert")).toContainText("Give the project a title.");
    await title.fill("Move to the new office");
    await edit.getByRole("button", { name: "Save changes" }).click();
    await expect(bar.getByRole("link", { name: "Move to the new office" })).toBeVisible();
    await expect(page).toHaveURL(`/w/${slug}/board?project=${officeId}`);
  });

  await test.step("the filter stays on in the timeline, and clears from its own list", async () => {
    const layouts = page.getByRole("navigation", { name: "Task layout" });
    await layouts.getByRole("link", { name: "Timeline" }).click();
    await expect(card(page, "Timetable")).toContainText("Book the movers");
    await expect(card(page, "Timetable")).not.toContainText("Water the plants");
    await filter.locator("summary").click();
    await filter.getByRole("link", { name: /^No project/ }).click();
    await expect(card(page, "Timetable")).toContainText("Water the plants");
    await expect(card(page, "Timetable")).not.toContainText("Book the movers");
    await expect(bar).toHaveCount(0);
  });

  await test.step("mark it completed from the Projects view, and undo it", async () => {
    await page.goto(`/w/${slug}/board?view=projects`);
    const row = page.locator(`li[data-goal="${officeId}"]`);
    await expect(row.getByRole("link", { name: "Move to the new office" })).toHaveAttribute("href", `/w/${slug}/board?project=${officeId}`);
    await row.locator('summary[aria-label^="More actions"]').click();
    await row.getByRole("button", { name: "Mark completed" }).click();
    await expect(row).toHaveCount(0);
    const status = page.locator("[data-status-region]");
    await expect(status).toContainText("Completed “Move to the new office”, with 1 task still open");
    await status.getByRole("button", { name: "Undo" }).click();
    await expect(row).toBeVisible();
    await page.getByRole("link", { name: /open task in no project/ }).click();
    await expect(page).toHaveURL(`/w/${slug}/board?project=none`);
    await expect(lane(page, "todo")).toContainText("Water the plants");
  });

  await test.step("addresses from before the names changed still lead here", async () => {
    for (const [old, now] of [
      [`goals/${officeId}`, `projects/${officeId}`],
      ["goals?show=achieved", "board?view=projects&show=achieved"],
      [`timeline?goal=${officeId}`, `board?view=timeline&goal=${officeId}`],
      ["queues", "goals"],
      ["openings", "scheduling"],
    ]) {
      await page.goto(`/w/${slug}/${old}`);
      const [path, query] = now!.split("?");
      await expect(page, old).toHaveURL((url) => url.pathname === `/w/${slug}/${path}` && [...new URLSearchParams(query)].every(([key, value]) => url.searchParams.get(key) === value));
    }
    await page.goto("/docs/queues");
    await expect(page).toHaveURL("/docs/goals");
  });
});
