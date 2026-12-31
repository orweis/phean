import { expect, test } from "@playwright/test";

import { newWorkspace } from "./support/accounts";
import { asAgent, issueToken } from "./support/agents";
import { expectAccessible } from "./support/checks";
import { popover } from "./support/locators";
import { openTab } from "./support/navigation";

interface GoalView {
  asked: string[];
  chat: { text: string; mayChange?: boolean }[];
  lessons: { text: string }[];
  lessonsTakenOff: { text: string }[];
  tasks: { taskId: string }[];
}

test("a person reads a goal's status and retro, takes a lesson off, talks to the orchestrator and sets how often it reviews", async ({ page }) => {
  test.slow();
  const { slug } = await newWorkspace(page, "Raviga");
  await openTab(page, slug, "Agents");
  const token = await issueToken(page, "Planner");
  await page.goto(`/w/${slug}/goals`);
  const form = popover(page, "New goal");
  await form.locator("summary").click();
  await form.getByLabel("Name").fill("Beta launch");
  await form.getByLabel("Guidance").fill("What blocks sign-up comes first.");
  await form.getByLabel("Orchestrator").selectOption({ label: "Planner" });
  await form.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/sq_\w+\?view=settings$/);
  const goalUrl = page.url().split("?")[0]!;
  const goalId = goalUrl.split("/").at(-1)!;

  await test.step("the orchestrator plans, says where the goal stands and learns", async () => {
    await asAgent(token, async (agent) => {
      await agent.call("plan_goal", {
        goalId,
        summary: "Login first.",
        create: [{ title: "Fix the login loop", why: "It blocks sign-up." }],
        status: { headline: "Sign-up is blocked by the login loop", outlook: "at_risk", progress: 20, next: ["Fix the login loop"], swot: { threats: ["The beta list goes cold"] } },
      });
      await agent.call("write_goal_record", {
        goalId,
        retro: {
          headline: "The first day went into finding the blocker",
          scores: { orchestrator: { score: 6, why: "Found the blocker late." }, team: { score: 7, why: "One task, well described." }, workers: [] },
          lessons: [{ for: "orchestrator", text: "Ask support what blocks people first.", because: "They knew a day earlier." }],
        },
      });
    });
    await page.goto(goalUrl);
    await page.locator("[data-standing]").click();
    await expect(page.getByRole("heading", { name: "Sign-up is blocked by the login loop" })).toBeVisible();
    await expect(page.getByText("At risk", { exact: true })).toBeVisible();
    await page.getByText("Predictions, strengths and risks").click();
    await expect(page.getByText("The beta list goes cold")).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("link", { name: "Retro", exact: true }).click();
    await expect(page.getByRole("heading", { name: "The first day went into finding the blocker" })).toBeVisible();
  });

  await test.step("the person takes the lesson off and writes to the orchestrator", async () => {
    const lesson = page.locator("[data-lesson]");
    await expect(lesson).toContainText("They knew a day earlier.");
    await lesson.getByRole("button", { name: /^Take off/ }).click();
    await expect(lesson).toHaveCount(0);
    await page.getByLabel("Message", { exact: true }).fill("Why is login first?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.locator("[data-chat=person]")).toContainText("Why is login first?");
  });

  await test.step("the orchestrator hears both and answers", async () => {
    await asAgent(token, async (agent) => {
      const view = await agent.call<GoalView>("get_goal", { goalId });
      expect(view.chat.at(-1)?.text).toBe("Why is login first?");
      expect(view.lessons).toEqual([]);
      expect(JSON.stringify(view.lessonsTakenOff)).toContain("Ask support");
      await agent.call("reply_in_goal_chat", { goalId, text: "Nobody can sign up until it is fixed." });
    });
    await page.goto(`${goalUrl}?view=reviews`);
    await expect(page.locator("[data-chat=orchestrator]")).toContainText("Nobody can sign up");
  });

  await test.step("the person makes the retro weekly", async () => {
    await page.goto(`${goalUrl}?view=settings`);
    const card = page.locator("#reviews");
    await card.getByLabel("Retro").selectOption({ label: "Once a week" });
    await card.getByRole("button", { name: "Save" }).click();
    await expect(page.locator("[data-queue-edit]").first()).toContainText("changed");
    await page.goto(`${goalUrl}?view=reviews&kind=retro`);
    await expect(page.getByRole("link", { name: "once a week" })).toBeVisible();
  });
});
