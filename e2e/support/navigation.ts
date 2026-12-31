import { expect, type Page } from "@playwright/test";

import { routes } from "../../src/lib/routes";

const TABS = {
  Overview: routes.workspace,
  Decisions: routes.decisions,
  Tasks: routes.board,
  Projects: routes.goals,
  Timeline: routes.timeline,
  Goals: routes.queues,
  Pipelines: routes.pipelines,
  Memory: routes.memory,
  Documents: routes.documents,
  Search: routes.search,
  Agents: routes.agents,
  Members: routes.members,
} satisfies Record<string, (slug: string) => string>;

/** Pages that sit inside a section of the rail, under the section they belong to. */
const SECTION_OF: Partial<Record<keyof typeof TABS, string>> = {
  Tasks: "Work",
  Goals: "Work",
  Documents: "Knowledge",
  Memory: "Knowledge",
  Pipelines: "Agents",
};

/**
 * Opens a workspace page the way a person would and waits for it to load: a section of the tab
 * rail, then the page on its second row; Members from the workspace menu; Search from the header.
 * Pages share controls (memory and search both have a search box), so acting before the URL
 * changes can land on the page being left.
 */
export async function openTab(page: Page, slug: string, tab: keyof typeof TABS): Promise<void> {
  const rail = page.getByRole("navigation", { name: "Workspace" });
  const section = SECTION_OF[tab];
  if (tab === "Members") {
    await page.locator("header details[data-menu] > summary").first().click();
    await page.getByRole("link", { name: "Members", exact: true }).click();
  } else if (tab === "Search") {
    await page.goto(routes.search(slug));
  } else if (tab === "Projects" || tab === "Timeline") {
    // Two of the Tasks page's views.
    await openTab(page, slug, "Tasks");
    await page.getByRole("navigation", { name: "Task layout" }).getByRole("link", { name: tab, exact: true }).click();
  } else if (section) {
    await rail.getByRole("link", { name: new RegExp(`^${section}`) }).click();
    await page.getByRole("navigation", { name: section }).getByRole("link", { name: tab, exact: true }).click();
  } else {
    await rail.getByRole("link", { name: new RegExp(`^${tab}`) }).click();
  }
  await expect(page).toHaveURL(TABS[tab](slug));
}
