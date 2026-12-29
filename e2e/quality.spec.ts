import { expect, test, type Page } from "@playwright/test";

import { COMMS_ENABLED } from "../src/lib/features";
import { DEFAULT_THEME, THEME_COOKIE, THEMES } from "../src/lib/themes";
import { expectAccessible, expectNothingCutOff, expectNowClearOfDates } from "./support/checks";
import { ADMIN_SESSION, BASE_URL, DEMO_SESSION } from "./support/env";
import { desktopSignIn } from "./support/desktop-client";
import { card, entryKind, popover } from "./support/locators";
import { oauthClient } from "./support/oauth-client";

const PAGES = [
  "/workspaces",
  "/account",
  "/w/globex",
  "/w/globex/decisions",
  "/w/globex/decisions/quick",
  "/w/globex/decisions/quick?view=context",
  "/w/globex/decisions/quick?view=context&tab=links",
  "/w/globex/board",
  "/w/globex/board?view=table",
  "/w/globex/board?view=calendar",
  "/w/globex/board?view=map",
  "/w/globex/goals",
  "/w/globex/goals?show=all",
  "/w/globex/digest",
  "/w/globex/timeline",
  "/w/globex/timeline?days=90",
  "/w/globex/memory",
  "/w/globex/search?q=invoice",
  "/w/globex/agents",
  "/w/globex/agents/conversations",
  "/w/globex/agents/conversations?show=review",
  "/w/globex/agents/network",
  "/w/globex/agents/network?days=30",
  "/w/globex/agents/guests",
  "/w/globex/agents/guests?show=all",
  "/w/globex/members",
  "/w/globex/documents",
  ...(COMMS_ENABLED ? ["/w/globex/messages", "/w/globex/messages?show=all", "/w/globex/messages/settings", "/w/globex/messages/cv_missing"] : []),
  "/w/globex/settings",
  "/w/globex/goals/g_missing",
  "/w/globex/documents/d_missing",
  "/w/globex/pipelines",
  "/w/globex/pipelines?kind=adhoc",
  "/w/globex/pipelines?runs=stuck",
  "/w/globex/pipelines/p_missing",
  "/w/globex/queues",
  "/w/globex/queues?show=archived",
  "/w/globex/queues/sq_missing",
  "/w/globex/agents/usage",
  "/w/globex/agents/usage?days=30",
  "/w/globex/agents/ag_missing/webhook",
  "/w/globex/agents/ag_missing/email",
  "/w/globex/pipelines/runs/r_missing",
  "/docs",
  "/docs/agent-setup",
  "/docs/realtime",
  "/docs/usage",
  "/docs/security",
  "/docs/agents",
  "/docs/claude-code",
  "/blog",
  "/blog/task-management-flipped",
  "/blog/tag/agents",
  "/blog/author/or-weis",
  "/privacy",
  "/offline",
];

/** The backoffice's pages, scanned and checked at 375px as the seeded platform admin (`ADMIN_SESSION`). */
const BACKOFFICE_PAGES = [
  "/admin",
  "/admin/activation",
  "/admin/workspaces",
  "/admin/workspaces?sort=name&dir=asc&health=dormant",
  "/admin/workspaces/globex",
  "/admin/workspaces/park-legal",
  "/admin/people",
  "/admin/people?q=customers",
  "/admin/agents",
  "/admin/usage",
  "/admin/health",
  "/admin/audit",
];

/** Pages that draw a timetable, so the Now marker can be checked against the date labels. */
const TIMETABLES = ["/w/globex", "/w/globex/timeline", "/w/globex/timeline?days=90", "/w/globex/timeline?days=30"];

/** Panels that only render their content once opened, by page and trigger (its text, or the start of its name). */
const PANELS = [
  ["/w/globex", "Other answer"],
  // On a phone the board shows one lane; In progress holds the cards with sessions to resume.
  ["/w/globex/board?lane=in_progress", "Resume"],
  ["/w/globex/board", "Edit"],
  ["/w/globex/board", "More actions for"],
  ["/w/globex/decisions", "Other answer"],
  ["/w/globex/decisions", "More for"],
  ["/w/globex/decisions/quick", "Write another answer"],
  ["/w/globex/memory", "Add"],
  ["/w/globex/documents", "New document"],
  ["/w/globex/pipelines", "New pipeline"],
  ["/w/globex/pipelines", "Start run of"],
  ["/w/globex/queues", "New queue"],
  ["/w/globex/agents", "Key for a bot"],
  ["/w/globex/agents/usage", "Change when"],
  ["/account", "Change password"],
  ["/w/globex/settings", "Delete workspace"],
] as const;

async function openPanel(page: Page, path: string, trigger: string) {
  await page.goto(path);
  // On a phone the board shows one lane, so the panel is the first one on screen.
  const panel = page
    .locator("details")
    .filter({ has: page.locator(`summary:has-text("${trigger}"), summary[aria-label^="${trigger}"]`), visible: true })
    .first();
  await panel.locator("summary").click();
  return panel;
}

/** The seeded running queue's pages, one per tab. */
async function queuePages(page: Page): Promise<string[]> {
  await page.goto("/w/globex/queues");
  const queue = await page.getByRole("link", { name: "Partner launch" }).getAttribute("href");
  expect(queue).toMatch(/^\/w\/globex\/queues\/sq_/);
  return [queue!, `${queue}?view=usage`, `${queue}?view=usage&days=30`, `${queue}?view=settings`];
}

/**
 * The seeded pipeline's pages (each tab) and its latest run's (each view), whose ids are only known
 * at run time: the Pipelines tab links to the pipeline, and its strip to each run.
 */
async function pipelinePages(page: Page): Promise<string[]> {
  await page.goto("/w/globex/pipelines");
  const row = page.locator("[data-pipeline]").first();
  const pipeline = await row.getByRole("link").first().getAttribute("href");
  const run = await row.locator("[data-run-strip] a").last().getAttribute("href");
  expect(pipeline).toMatch(/^\/w\/globex\/pipelines\/p_/);
  expect(run).toMatch(/^\/w\/globex\/pipelines\/runs\/r_/);
  return [pipeline!, `${pipeline}?tab=runs`, `${pipeline}?tab=runs&runs=stuck`, `${pipeline}?tab=insights`, `${pipeline}?tab=definition`, run!, `${run}?view=timeline`, `${run}?view=activity`];
}

/** The first goal on the overview's goal map, whose id is only known at run time. */
async function goalPage(page: Page): Promise<string> {
  await page.goto("/w/globex");
  const href = await card(page, "Goal map").getByRole("link").first().getAttribute("href");
  expect(href).toMatch(/^\/w\/globex\/goals\//);
  return href!;
}

/** The first agent's webhook page, from its link on the Agents page; ids are only known at run time. */
async function webhookPage(page: Page): Promise<string> {
  await page.goto("/w/globex/agents");
  const href = await page.locator('a[href$="/webhook"]').first().getAttribute("href");
  expect(href).toMatch(/^\/w\/globex\/agents\/ag_[^/]+\/webhook$/);
  return href!;
}

test.describe("signed in", () => {
  test.use({ storageState: DEMO_SESSION });

  for (const path of PAGES) {
    test(`${path} has no detectable accessibility violations`, async ({ page }) => {
      await page.goto(path);
      await expectAccessible(page);
    });
  }

  /** The approval dialog is not in PAGES: it needs a live signed request, so a client asks for one. */
  async function openApprovalDialog(page: Page) {
    await page.goto((await oauthClient(BASE_URL)).authorizationUrl);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Connect Scripted Client to Phean");
  }

  test("the approval dialog has no detectable accessibility violations", async ({ page }) => {
    await openApprovalDialog(page);
    await expectAccessible(page);
  });

  /** The desktop sign-in confirmation is not in PAGES either: it needs a request the app registered. */
  async function openDesktopConfirmation(page: Page) {
    const desktop = await desktopSignIn(BASE_URL);
    await page.goto(desktop.authorizePath);
    await expect(page.getByRole("button", { name: "Sign in to Phean desktop" })).toBeVisible();
    desktop.close();
  }

  test("the desktop sign-in confirmation has no detectable accessibility violations", async ({ page }) => {
    await openDesktopConfirmation(page);
    await expectAccessible(page);
  });

  test("a goal page has no detectable accessibility violations", async ({ page }) => {
    await page.goto(await goalPage(page));
    await expectAccessible(page);
  });

  test("a pipeline's tabs and a run's views have no detectable accessibility violations", async ({ page }) => {
    for (const path of await pipelinePages(page)) {
      await page.goto(path);
      await expectAccessible(page);
    }
  });

  test("a queue's tabs have no detectable accessibility violations", async ({ page }) => {
    for (const path of await queuePages(page)) {
      await page.goto(path);
      await expectAccessible(page);
    }
  });

  test("an agent's webhook page has no detectable accessibility violations", async ({ page }) => {
    await page.goto(await webhookPage(page));
    await expectAccessible(page);
  });

  test("an agent's email page has no detectable accessibility violations", async ({ page }) => {
    await page.goto((await webhookPage(page)).replace(/webhook$/, "email"));
    await expectAccessible(page);
  });

  test("a run's Re-run panel has no detectable accessibility violations", async ({ page }) => {
    const pages = await pipelinePages(page);
    const panel = await openPanel(page, pages[5]!, "Re-run from a stop");
    await expect(panel.getByLabel("From", { exact: true })).toBeFocused();
    await expectAccessible(page);
  });

  for (const [path, trigger] of PANELS) {
    test(`${path} has no detectable accessibility violations with ${trigger} open`, async ({ page }) => {
      await openPanel(page, path, trigger);
      await expectAccessible(page);
    });
  }

  test("the first Tab lands on a skip link that goes past the header", async ({ page }) => {
    await page.goto("/w/globex/board");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#content$/);
  });

  test("a panel takes focus when it opens, and Escape gives it back to its trigger", async ({ page }) => {
    const panel = await openPanel(page, "/w/globex/board", "Edit");
    await expect(panel.getByLabel("Title")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panel).not.toHaveAttribute("open");
    await expect(panel.locator("summary")).toBeFocused();
  });

  test("the background refresh leaves an open panel open, with what was typed", async ({ page }) => {
    test.slow();
    const panel = await openPanel(page, "/w/globex/board", "Edit");
    const title = panel.getByLabel("Title");
    await title.fill("Typed before the refresh");
    await page.waitForRequest((request) => request.headers()["rsc"] === "1" && request.method() === "GET", { timeout: 25_000 });
    await page.waitForLoadState("networkidle");
    await expect(panel).toHaveAttribute("open");
    await expect(title).toHaveValue("Typed before the refresh");
    await expect(title).toBeFocused();
  });

  test("a document renders its Markdown, tables and Mermaid diagrams, and is reachable from the decision it informs", async ({ page }) => {
    await page.goto("/w/globex/decisions");
    const entry = page.locator("[data-entry]").filter({ hasText: "Chase three overdue invoices" });
    // The agent linked its draft from the request, and the task carries it as a document.
    await expect(entry.getByRole("link", { name: /^Draft reply to Globex/ }).first()).toBeVisible();
    await entry.getByRole("list", { name: "Documents" }).getByRole("link", { name: "Draft reply to Globex" }).click();
    await expect(page).toHaveURL(/\/w\/globex\/documents\/d_/);
    // A refresh opens the document as its own page.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Draft reply to Globex");
    const body = page.locator("[data-markdown]");
    await expect(body.getByRole("heading", { name: "Where the three invoices stand" })).toBeVisible();
    await expect(body.getByRole("table")).toContainText("#4471");
    await expect(body.locator('[data-diagram="drawn"] svg')).toBeVisible();
    await expectAccessible(page);
  });

  test("a board card opens in a side peek beside the board, and Escape brings focus back to it", async ({ page }) => {
    await page.goto("/w/globex/board");
    const card = page.locator('section[data-stage="in_progress"] article').filter({ hasText: "Chase three overdue invoices" });
    const title = card.getByRole("link", { name: "Chase three overdue invoices" });
    await title.click();
    await expect(page).toHaveURL(/\/w\/globex\/tasks\/t_/);
    const peek = page.getByRole("dialog", { name: "Task" });
    await expect(peek.getByRole("heading", { level: 2, name: "Chase three overdue invoices" })).toBeVisible();
    await expect(peek.getByRole("region", { name: "Waiting on you" })).toContainText("Globex disputes invoice #4471");
    // The board stays in view, and the card whose peek is open is marked as the selected one.
    await expect(page.locator('section[data-stage="in_progress"] [aria-current="true"]')).toContainText("Chase three overdue invoices");
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL("/w/globex/board");
    await expect(peek).toBeHidden();
    await expect(title).toBeFocused();
  });

  test("a peek opens as its own page from its link, a refresh, or a shared URL", async ({ page }) => {
    await page.goto("/w/globex/board");
    await page.locator('section[data-stage="in_progress"]').getByRole("link", { name: "Chase three overdue invoices" }).click();
    await page.getByRole("dialog", { name: "Task" }).getByRole("link", { name: "Open as page" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chase three overdue invoices");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a document opens in a wide peek that can fill the screen", async ({ page }) => {
    await page.goto("/w/globex/decisions");
    const entry = page.locator("[data-entry]").filter({ hasText: "Chase three overdue invoices" });
    await entry.getByRole("list", { name: "Documents" }).getByRole("link", { name: "Draft reply to Globex" }).click();
    const peek = page.getByRole("dialog", { name: "Document" });
    await expect(peek.locator("#document-title")).toHaveText("Draft reply to Globex");
    await expect(peek.locator('[data-diagram="drawn"] svg')).toBeVisible();
    const full = peek.getByRole("button", { name: "Full screen" });
    await full.click();
    await expect(peek.getByRole("button", { name: "Exit full screen" })).toHaveAttribute("aria-pressed", "true");
    const box = (await peek.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual((page.viewportSize()!.width) - 1);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL("/w/globex/decisions");
  });

  test("a section's description folds behind (?), shown on hover or a click and closed with Escape", async ({ page }) => {
    await page.goto("/w/globex/board");
    const about = page.getByRole("button", { name: "About Tasks" });
    const tip = page.getByRole("tooltip").filter({ hasText: "Every task by stage" });
    await expect(tip).not.toBeInViewport();
    await about.hover();
    await expect(tip).toBeVisible();
    await page.mouse.move(0, 0);
    await about.click();
    await expect(about).toHaveAttribute("aria-expanded", "true");
    await expect(tip).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(about).toHaveAttribute("aria-expanded", "false");
  });

  test("the tab's favicon counts the decisions and the inbox, like unread mail", async ({ page }) => {
    await page.goto("/w/globex");
    const rail = page.getByRole("navigation", { name: "Workspace" });
    const countOf = async (tab: RegExp) => Number(((await rail.getByRole("link", { name: tab }).locator("span").first().textContent()) ?? "0").replace(/\D.*$/, "") || 0);
    const expected = (await countOf(/^Decisions/)) + (await countOf(/^Work/));
    expect(expected).toBeGreaterThan(0);
    // Every icon link carries the badge: browsers pick among them by size and type, not order.
    const icons = page.locator('head link[rel~="icon"]');
    await expect(icons).not.toHaveCount(0);
    await expect(icons.and(page.locator(":not([data-badge])"))).toHaveCount(0);
    await expect(icons.first()).toHaveAttribute("data-badge", String(expected));
    await expect(icons.first()).toHaveAttribute("href", /^data:image\/png;base64,/);
  });

  test("the selected request is unmistakable, and J and K move the selection", async ({ page }) => {
    await page.goto("/w/globex/decisions");
    const entries = page.locator("[data-entry]");
    await expect(entries).not.toHaveCount(0);
    // The first request is selected on arrival, before anything has focus.
    await expect(entries.first()).toHaveAttribute("aria-current", "true");
    await expect(page.locator("[data-entry][data-selected]")).toHaveCount(1);
    await entries.first().focus();
    await expect(entries.first()).toHaveAttribute("aria-current", "true");
    await expect(entries.first()).toHaveAttribute("data-selected", "");
    if ((await entries.count()) > 1) {
      await page.keyboard.press("j");
      await expect(entries.nth(1)).toHaveAttribute("aria-current", "true");
      await expect(entries.first()).not.toHaveAttribute("aria-current");
      await page.keyboard.press("k");
      await expect(entries.first()).toHaveAttribute("aria-current", "true");
    }
    // Enter opens the selected request's task.
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Task" })).toBeVisible();
  });

  test("? opens the keyboard shortcuts legend, and so does the account menu", async ({ page }) => {
    await page.goto("/w/globex");
    const legend = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    // The page listens once it has hydrated; a person never types that fast.
    await expect(async () => {
      await page.keyboard.press("?");
      await expect(legend).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expect(legend).toContainText("Pick the selected request's option");
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await expect(legend).toBeHidden();
    const account = popover(page, "Dana");
    await account.locator("summary").click();
    await account.getByRole("button", { name: "Keyboard shortcuts" }).click();
    await expect(legend).toBeVisible();
  });

  test("an unknown goal says so and leads back to the overview", async ({ page }) => {
    await page.goto("/w/globex/goals/g_missing");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This goal does not exist or was removed");
    await expect(page.getByRole("link", { name: "Back to the overview" })).toHaveAttribute("href", "/w/globex");
  });

  for (const path of TIMETABLES) {
    test(`${path} keeps the Now chip clear of the dates`, async ({ page }) => {
      await page.goto(path);
      await expectNowClearOfDates(page);
    });
  }

  test.describe("on a 375px phone", () => {
    test.use({ viewport: { width: 375, height: 812 } });

    for (const path of PAGES) {
      test(`${path} keeps everything inside the screen`, async ({ page }) => {
        await page.goto(path);
        await expectNothingCutOff(page);
      });
    }

    test("the approval dialog keeps everything inside the screen", async ({ page }) => {
      await openApprovalDialog(page);
      await expectNothingCutOff(page);
    });

    test("the desktop sign-in confirmation keeps everything inside the screen", async ({ page }) => {
      await openDesktopConfirmation(page);
      await expectNothingCutOff(page);
    });

    test("a goal page keeps everything inside the screen", async ({ page }) => {
      await page.goto(await goalPage(page));
      await expectNothingCutOff(page);
      await expectNowClearOfDates(page);
    });

    test("an agent's webhook page keeps everything inside the screen", async ({ page }) => {
      await page.goto(await webhookPage(page));
      await expectNothingCutOff(page);
    });

    test("an agent's email page keeps everything inside the screen", async ({ page }) => {
      await page.goto((await webhookPage(page)).replace(/webhook$/, "email"));
      await expectNothingCutOff(page);
    });

    test("a pipeline's tabs and a run's views keep everything inside the screen", async ({ page }) => {
      for (const path of await pipelinePages(page)) {
        await page.goto(path);
        await expectNothingCutOff(page);
      }
    });

    test("a queue's tabs keep everything inside the screen", async ({ page }) => {
      for (const path of await queuePages(page)) {
        await page.goto(path);
        await expectNothingCutOff(page);
      }
    });

    for (const path of TIMETABLES) {
      test(`${path} keeps the Now chip clear of the dates`, async ({ page }) => {
        await page.goto(path);
        await expectNowClearOfDates(page);
      });
    }

    for (const [path, trigger] of PANELS) {
      test(`${path} opens ${trigger} inside the screen`, async ({ page }) => {
        const panel = await openPanel(page, path, trigger);
        await expect(panel.locator(":scope > div:not([data-scrim])")).toBeInViewport();
        await expectNothingCutOff(page);
      });
    }

    test("the overview puts what waits on you and late work first", async ({ page }) => {
      await page.goto("/w/globex");
      const top = async (title: string) => (await card(page, title).boundingBox())!.y;
      const order = ["Waiting on you", "Late", "On the line", "Next actions", "Goal map", "Agents", "Activity"];
      const tops = await Promise.all(order.map(top));
      expect(tops).toEqual([...tops].sort((a, b) => a - b));
    });

    test("the tab rail keeps the active section in view", async ({ page }) => {
      await page.goto("/w/globex/pipelines");
      await expect(page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Agents" })).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole("navigation", { name: "Agents" }).getByRole("link", { name: "Pipelines" })).toHaveAttribute("aria-current", "page");
    });

    test("the board shows one lane at a time, picked from a sticky bar held in the URL", async ({ page }) => {
      await page.goto("/w/globex/board");
      const picker = page.getByRole("navigation", { name: "Lane" });
      await picker.getByRole("link", { name: /^Done/ }).click();
      await expect(page).toHaveURL(/lane=done/);
      await expect(page.locator('section[aria-labelledby="lane-done"]')).toBeVisible();
      await expect(page.locator('section[aria-labelledby="lane-inbox"]')).toBeHidden();
      await page.reload();
      await expect(picker.getByRole("link", { name: /^Done/ })).toHaveAttribute("aria-current", "page");
    });

    test("the lane picker scrolls the chosen lane's chip into view, and fades where more lanes lie", async ({ page }) => {
      await page.goto("/w/globex/board?lane=backlog");
      const picker = page.getByRole("navigation", { name: "Lane" });
      const chosen = picker.getByRole("link", { name: /^Backlog/ });
      await expect(chosen).toHaveAttribute("aria-current", "page");
      // The last lane's chip sits wholly inside the picker, with the earlier lanes faded off to the left.
      await expect.poll(async () => {
        const [rail, chip] = await Promise.all([picker.boundingBox(), chosen.boundingBox()]);
        return chip!.x >= rail!.x && chip!.x + chip!.width <= rail!.x + rail!.width;
      }).toBe(true);
      await expect(picker).toHaveAttribute("data-more", "left");
      // Picking the first lane brings its chip back, and the fade moves to the right.
      await picker.getByRole("link", { name: /^Inbox/ }).click();
      await expect(page).toHaveURL(/lane=inbox/);
      await expect(picker.getByRole("link", { name: /^Inbox/ })).toBeInViewport({ ratio: 1 });
      await expect(picker).toHaveAttribute("data-more", "right");
      // Chip rails draw no scrollbar.
      expect(await picker.evaluate((rail) => getComputedStyle(rail).scrollbarWidth)).toBe("none");
    });

    test("an agent's question opens its answer inline, under the question", async ({ page }) => {
      await page.goto("/w/globex/decisions");
      const entry = page.locator("[data-entry]").first();
      const answer = entry.locator("details").filter({ has: page.locator('summary:has-text("Other answer")') });
      // Start from the hardest place: the trigger on the bottom edge of the screen, where the panel opens below the
      // fold. Loading can still move the page, so scroll until the trigger stays there.
      await expect
        .poll(() =>
          answer.locator("summary").evaluate((summary) => {
            summary.scrollIntoView({ block: "end" });
            return Math.round(summary.getBoundingClientRect().bottom) === document.documentElement.clientHeight;
          }),
        )
        .toBe(true);
      await answer.locator("summary").click();
      const question = await entry.locator("blockquote").boundingBox();
      const field = await answer.getByRole("textbox").boundingBox();
      expect(field!.y).toBeGreaterThan(question!.y);
      // Focusing the field may scroll the entry's own quote under the header; the panel repeats the question for that.
      const asked = (await entry.locator("blockquote").innerText()).trim();
      await expect(answer.getByText(asked)).toBeInViewport();
      await expect(answer.getByRole("textbox")).toBeInViewport();
    });

    test("the manual entry sheet opens inside the screen and closes on its own", async ({ page }) => {
      await page.goto("/w/globex");
      const entry = popover(page, "Add manually");
      await entry.locator("summary").click();
      await entryKind(entry, "Goal").click();
      await expect(entry.getByRole("textbox", { name: "Title" })).toBeInViewport();
      await expectNothingCutOff(page);
      await expectAccessible(page);
      await entry.getByRole("button", { name: "Close" }).click();
      await expect(entry.getByRole("textbox", { name: "Title" })).toBeHidden();
    });
  });
});

test.describe("in the dark appearance", () => {
  test.use({ colorScheme: "dark" });

  for (const path of ["/", "/sign-in", "/sign-up", "/sign-in/two-factor"]) {
    test(`${path} has no detectable accessibility violations`, async ({ page }) => {
      await page.goto(path);
      await expectAccessible(page);
    });
  }

  test("the landing page's hero shows the night hill, and only it", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('[data-section=hero] img[data-art="hill-dark"]')).toBeVisible();
    await expect(page.locator('[data-section=hero] img[data-art="hill-light"]')).toBeHidden();
  });

  test.describe("signed in", () => {
    test.use({ storageState: DEMO_SESSION });

    for (const path of PAGES) {
      test(`${path} has no detectable accessibility violations`, async ({ page }) => {
        await page.goto(path);
        await expectAccessible(page);
      });
    }

    test("a goal page has no detectable accessibility violations", async ({ page }) => {
      await page.goto(await goalPage(page));
      await expectAccessible(page);
    });

    for (const [path, trigger] of PANELS) {
      test(`${path} has no detectable accessibility violations with ${trigger} open`, async ({ page }) => {
        await openPanel(page, path, trigger);
        await expectAccessible(page);
      });
    }
  });
});

test.describe("the backoffice, as a platform admin", () => {
  test.use({ storageState: ADMIN_SESSION });

  for (const path of BACKOFFICE_PAGES) {
    test(`${path} has no detectable accessibility violations`, async ({ page }) => {
      await page.goto(path);
      await expectAccessible(page);
    });
  }

  test.describe("in dark", () => {
    test.use({ colorScheme: "dark" });
    for (const path of ["/admin", "/admin/activation", "/admin/workspaces", "/admin/workspaces/park-legal"]) {
      test(`${path} has no detectable accessibility violations`, async ({ page }) => {
        await page.goto(path);
        await expectAccessible(page);
      });
    }
  });

  test.describe("on a 375px phone", () => {
    test.use({ viewport: { width: 375, height: 812 } });
    for (const path of BACKOFFICE_PAGES) {
      test(`${path} keeps everything inside the screen`, async ({ page }) => {
        await page.goto(path);
        await expectNothingCutOff(page);
      });
    }
  });
});

/**
 * The scans above run in the default theme, in light and dark. Every other theme gets a smoke scan
 * of the pages that carry most of the palette, in both appearances.
 */
const THEME_SMOKE_PAGES = ["/", "/w/globex", "/w/globex/decisions", "/w/globex/board", "/account"];

for (const theme of THEMES.filter((theme) => theme !== DEFAULT_THEME)) {
  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`in the ${theme} theme, ${colorScheme}`, () => {
      test.use({ storageState: DEMO_SESSION, colorScheme });

      test.beforeEach(async ({ context }) => {
        await context.addCookies([{ name: THEME_COOKIE, value: theme, url: BASE_URL }]);
      });

      for (const path of THEME_SMOKE_PAGES) {
        test(`${path} has no detectable accessibility violations`, async ({ page }) => {
          await page.goto(path);
          await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
          await expectAccessible(page);
        });
      }
    });
  }
}

test.describe("signed out, on a 375px phone", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  for (const path of ["/", "/sign-in", "/sign-up", "/sign-in/two-factor"]) {
    test(`${path} keeps everything inside the screen`, async ({ page }) => {
      await page.goto(path);
      await expectNothingCutOff(page);
    });
  }

  test("the sample timetable keeps the Now chip clear of the dates", async ({ page }) => {
    await page.goto("/");
    await expectNowClearOfDates(page);
  });
});
