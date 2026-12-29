import { expect, test, type Page } from "@playwright/test";

import { newWorkspace } from "./support/accounts";
import { popover } from "./support/locators";

/** What a phone adds: a signal that drops, a thumb that taps beside a sheet, and a screen a peek fills. */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

/** The background refresh ticks every 15 seconds. */
const REFRESH_MS = 16_000;

async function addTask(page: Page, slug: string, title: string) {
  await page.goto(`/w/${slug}/board`);
  const add = popover(page, "Add manually");
  await add.locator("summary").tap();
  await add.getByRole("textbox", { name: "Task" }).fill(title);
  await add.getByRole("button", { name: "Add task" }).tap();
  await expect(add.getByRole("status")).toHaveText("Task added.");
  await add.getByRole("button", { name: "Close" }).tap();
}

/** Marks this page load, to tell whether the page was loaded again. */
const mark = (page: Page) => page.evaluate(() => void ((window as { kept?: boolean }).kept = true));
const kept = (page: Page) => page.evaluate(() => (window as { kept?: boolean }).kept === true);

test("a dropped connection loses nothing a person typed", async ({ page, context }) => {
  const { slug } = await newWorkspace(page, "Tunnel");
  await page.goto(`/w/${slug}/board`);
  await mark(page);
  const add = popover(page, "Add manually");
  await add.locator("summary").tap();
  const title = add.getByRole("textbox", { name: "Task" });
  await title.fill("Half-written task");

  await context.setOffline(true);
  await add.getByRole("button", { name: "Add task" }).tap();
  await expect(add.getByRole("alert")).toHaveText("No reply from Phean. Check your connection and try again.");
  await expect(title).toHaveValue("Half-written task");

  // The background refresh leaves the page alone too.
  await page.waitForTimeout(REFRESH_MS);
  await expect(title).toHaveValue("Half-written task");
  expect(await kept(page)).toBe(true);

  await context.setOffline(false);
  await add.getByRole("button", { name: "Add task" }).tap();
  await expect(add.getByRole("status")).toHaveText("Task added.");
});

test("a tap beside a sheet closes it and does nothing else", async ({ page }) => {
  const { slug } = await newWorkspace(page, "Thumb");
  await addTask(page, slug, "Water the plants");
  const task = page.getByRole("article").filter({ hasText: "Water the plants" });
  const edit = popover(task, "Edit");
  await edit.locator("summary").tap();
  await expect(edit.getByLabel("Title")).toBeVisible();
  await page.touchscreen.tap(195, 20);
  await expect(edit).not.toHaveAttribute("open");
  await expect(page).toHaveURL(`/w/${slug}/board`);
  await expect(edit.locator("summary")).toBeFocused();
});

test("an action taken in a peek says so there, with its Undo in reach", async ({ page }) => {
  const { slug } = await newWorkspace(page, "Peek");
  await addTask(page, slug, "Water the plants");
  await page.getByRole("link", { name: "Water the plants" }).tap();
  const peek = page.getByRole("dialog", { name: "Task" });
  await peek.getByRole("button", { name: "Start" }).tap();
  await expect(peek.locator("[data-notice]")).toContainText("Water the plants");
  await peek.locator("[data-notice]").getByRole("button", { name: "Undo" }).tap();
  await expect(peek.getByRole("button", { name: "Start" })).toBeVisible();
  await peek.getByRole("button", { name: "Close" }).tap();
  await expect(page.locator("[data-status-region]")).toBeAttached();
});

test("a document's edit survives Back, and never overwrites a newer version unseen", async ({ page, context }) => {
  const { slug } = await newWorkspace(page, "Drafts");
  await page.goto(`/w/${slug}/documents`);
  const add = popover(page, "New document");
  await add.locator("summary").tap();
  await add.getByLabel("Title").fill("Plan");
  await add.getByRole("button", { name: /^(Add|Create|Start|Write)/ }).tap();
  await expect(page).toHaveURL(/\/documents\/d_\w+/);
  const path = new URL(page.url()).pathname;

  // On its own page, Edit stays on the page: no peek opens over it.
  await page.goto(path);
  await page.getByRole("link", { name: "Edit" }).tap();
  await expect(page).toHaveURL(`${path}?mode=edit`);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const text = page.getByRole("textbox", { name: "Text" });
  await text.fill("My words");
  await page.goBack();
  await page.goto(`${path}?mode=edit`);
  await expect(text).toHaveValue("My words");
  await expect(page.getByText("Your unsaved changes are back.")).toBeVisible();

  // Someone saves a newer version meanwhile.
  const other = await context.newPage();
  await other.goto(`${path}?mode=edit`);
  await other.getByRole("textbox", { name: "Text" }).fill("Their words");
  await other.getByRole("button", { name: "Save", exact: true }).tap();
  await expect(other).toHaveURL(new RegExp(`${path}$`));
  await expect(other.getByText("Their words")).toBeVisible();
  await expect(other.getByRole("dialog")).toHaveCount(0);
  await other.close();

  await page.reload();
  await expect(text).toHaveValue("My words");
  await expect(page.getByRole("alert").filter({ hasText: "Version 2 was saved while you were editing." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Go on with mine" }).tap();
  await page.getByRole("button", { name: "Save", exact: true }).tap();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await expect(page.getByText("My words")).toBeVisible();
  await expect(page.getByText(/^Version 3/)).toBeVisible();

  // Saved, so the next edit starts from the document.
  await page.goto(`${path}?mode=edit`);
  await expect(text).toHaveValue("My words");
  await expect(page.getByText("Your unsaved changes are back.")).toHaveCount(0);
});

test("a document's peek is one step in the history, however often it is edited", async ({ page, context }) => {
  const { slug } = await newWorkspace(page, "Steps");
  await page.goto(`/w/${slug}/documents`);
  const add = popover(page, "New document");
  await add.locator("summary").tap();
  await add.getByLabel("Title").fill("Plan");
  await add.getByRole("button", { name: /^(Add|Create|Start|Write)/ }).tap();
  await expect(page).toHaveURL(/\/documents\/d_\w+/);
  const path = new URL(page.url()).pathname;

  await page.goto(`/w/${slug}/documents`);
  await page.getByRole("link", { name: "Plan" }).first().tap();
  const peek = page.getByRole("dialog", { name: "Document" });
  await peek.getByRole("link", { name: "Edit" }).tap();
  await peek.getByRole("link", { name: "Cancel" }).tap();
  await peek.getByRole("link", { name: "Edit" }).tap();
  const text = peek.getByRole("textbox", { name: "Text" });
  await text.fill("My words");

  // Someone saves first: the choice comes up in place of Save's plain refusal.
  const other = await context.newPage();
  await other.goto(`${path}?mode=edit`);
  await other.getByRole("textbox", { name: "Text" }).fill("Their words");
  await other.getByRole("button", { name: "Save", exact: true }).tap();
  await expect(other).toHaveURL(new RegExp(`${path}$`));
  await other.close();
  await peek.getByRole("button", { name: "Save", exact: true }).tap();
  const choice = peek.getByRole("alert").filter({ hasText: "Version 2 was saved while you were editing." });
  await expect(choice).toBeInViewport({ timeout: 8_000 });
  await expect(peek.getByRole("alert")).toHaveCount(1);
  await expect(text).toHaveValue("My words");
  await choice.getByRole("button", { name: "Go on with mine" }).tap();
  await expect(text).toBeFocused();
  await peek.getByRole("button", { name: "Save", exact: true }).tap();
  await expect(peek.getByText(/^Version 3/)).toBeVisible();

  await peek.getByRole("button", { name: "Close" }).tap();
  await expect(page).toHaveURL(`/w/${slug}/documents`);
  await expect(peek).toHaveCount(0);
});

test("live updates go on once a person is done typing", async ({ page, context }) => {
  test.setTimeout(60_000);
  const { slug } = await newWorkspace(page, "Live");
  await page.goto(`/w/${slug}/board`);
  const add = popover(page, "Add manually");
  await add.locator("summary").tap();
  await add.getByRole("textbox", { name: "Task" }).fill("Never sent");
  await add.getByRole("button", { name: "Close" }).tap();

  const other = await context.newPage();
  await addTask(other, slug, "Water the plants");
  await other.close();
  await page.bringToFront();
  await expect(page.getByRole("link", { name: "Water the plants" })).toBeVisible({ timeout: 2 * REFRESH_MS });
});

test("queue settings typed and not saved are back after a look at the plan", async ({ page }) => {
  const { slug } = await newWorkspace(page, "Guide");
  await page.goto(`/w/${slug}/queues`);
  const form = popover(page, "New queue");
  await form.locator("summary").tap();
  await form.getByLabel("Name").fill("Launch");
  await form.getByLabel("Guidance").fill("Sign-up first.");
  await form.getByRole("button", { name: "Create" }).tap();
  await expect(page).toHaveURL(/view=settings$/);

  const guidance = page.getByLabel("Guidance", { exact: true });
  const tabs = page.getByRole("navigation", { name: /queue/i });
  const back = page.getByText("Your unsaved changes are back.");
  await guidance.fill("Sign-up first.\nThen billing.");
  await tabs.getByRole("link", { name: "Plan" }).tap();
  await expect(guidance).toHaveCount(0);
  await tabs.getByRole("link", { name: "Settings" }).tap();
  await expect(guidance).toHaveValue("Sign-up first.\nThen billing.");
  await expect(back).toBeVisible();

  // Saved, there is nothing left to bring back.
  const card = page.locator("form").filter({ has: guidance });
  await card.getByRole("button", { name: "Save", exact: true }).tap();
  await expect(back).toHaveCount(0);
  await tabs.getByRole("link", { name: "Plan" }).tap();
  await expect(guidance).toHaveCount(0);
  await tabs.getByRole("link", { name: "Settings" }).tap();
  await expect(guidance).toHaveValue("Sign-up first.\nThen billing.");
  await expect(back).toHaveCount(0);
});

test("a form stays in view, with its words, when the phone is turned on its side", async ({ page }) => {
  const { slug } = await newWorkspace(page, "Turn");
  await addTask(page, slug, "Water the plants");
  await page.goto(`/w/${slug}/board`);
  const edit = popover(page.getByRole("article").filter({ hasText: "Water the plants" }), "Edit");
  await edit.locator("summary").tap();
  await edit.getByLabel("Title").fill("Water the ferns");
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(edit.getByLabel("Title")).toBeInViewport();
  await expect(edit.getByLabel("Title")).toHaveValue("Water the ferns");
});
