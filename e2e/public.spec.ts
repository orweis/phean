import { expect, test } from "@playwright/test";

import { expectAccessible } from "./support/checks";

test("the landing page leads with the value, shows the product at work, and the way in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Run a fleet of agents from one desk.");

  // One task crosses the floor, told by its own log.
  await expect(page.getByRole("list", { name: "What happens to “Paginate the events API”" }).getByRole("heading", { level: 3 })).toHaveText([
    "Captured",
    "Lined up",
    "Claimed",
    "Your call",
    "Handed on",
    "Done",
  ]);

  // The fleet: five agents, and the one that waits for a person says so.
  const fleet = page.getByRole("region", { name: "The whole fleet, on one page." });
  await expect(fleet.getByRole("rowheader")).toHaveCount(6);
  await expect(fleet.getByRole("row", { name: /^Builder agent/ })).toContainText("Needs you");

  // Use cases are tabs: arrow keys move between them and show each team's sample board.
  const tabs = page.getByRole("tablist", { name: "Who runs a fleet of agents" });
  // Click until the tab takes it: a click that lands before the page hydrates does nothing.
  await expect(async () => {
    await tabs.getByRole("tab", { name: "Marketing teams" }).click();
    await expect(tabs.getByRole("tab", { name: "Marketing teams" })).toHaveAttribute("aria-selected", "true", { timeout: 1000 });
  }).toPass();
  await page.keyboard.press("Home");
  await expect(tabs.getByRole("tab", { name: "Software factories" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toContainText("Coding agents in parallel");
  await expect(page.getByRole("tabpanel")).toContainText("Count the limit by key, or by workspace?");
  await page.keyboard.press("End");
  await expect(tabs.getByRole("tab", { name: "Founders & chiefs of staff" })).toBeFocused();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await expect(tabs.getByRole("tab", { name: "Personal assistants" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toContainText("The 7:40 tomorrow, or the 11:15?");

  await expect(page.getByRole("region", { name: /We imagine him delegating/ })).toContainText("short for Sisyphean");

  await page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Get started" }).click();
  await expect(page).toHaveURL("/sign-up");
  await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
});

test("the landing page's illustrations load at their size, with words for the ones that carry meaning", async ({ page }) => {
  await page.goto("/");
  for (const id of ["hero-day", "capture", "goals", "screen-task-light", "make-software"]) {
    const art = page.locator(`img[data-art="${id}"]`).first();
    await art.scrollIntoViewIfNeeded();
    await expect(art).toHaveAttribute("alt", /\w{4,}/);
    await expect(art).toHaveAttribute("width", /\d+/);
    await expect(art).toHaveAttribute("height", /\d+/);
    await expect.poll(() => art.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  }
  // The closing band's hills are decoration behind the words.
  await expect(page.locator('img[data-art="cta-band"]')).toHaveAttribute("alt", "");
  // Shared links show the social card.
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /\/marketing\/og-card-1200x630\.jpg$/);
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
});

test("the landing page names the agents it works with, each with its mark and its docs page", async ({ page }) => {
  await page.goto("/");
  const strip = page.getByRole("region", { name: "Made for the agents you already run" });
  await expect(strip.getByRole("list", { name: "Coding agents" }).getByRole("link")).toHaveText(["Claude Code", "Cursor", "VS Code"]);
  const assistants = strip.getByRole("list", { name: "Assistants" }).getByRole("link");
  await expect(assistants).toHaveText(["Claude", "ChatGPT", "Grok", "Dots", "Muse", "Instinct"]);
  // Vendors' marks where an official or openly licensed one exists; a monogram chip otherwise.
  await expect(strip.locator("svg[data-mark]")).toHaveCount(8);
  await expect(strip.locator("[data-monogram]")).toHaveCount(1);
  await expect(strip.getByRole("link", { name: "Grok" }).locator("svg[data-mark=grok]")).toHaveCount(1);
  await expect(strip.getByRole("link", { name: "Muse" }).locator("svg[data-mark=muse]")).toHaveCount(1);
  await expect(strip.getByRole("link", { name: "Dots" }).locator("svg[data-mark=dots]")).toHaveCount(1);
  await expect(strip.getByRole("link", { name: "Cursor" })).toHaveAttribute("href", "/docs/cursor");
  await strip.getByRole("link", { name: "Grok" }).click();
  await expect(page).toHaveURL("/docs/grok");
});

test("a visitor says what matters, and the goal's plan changes", async ({ page }) => {
  await page.goto("/#goals");
  const goal = page.locator("[data-goal]");
  await expect(goal.getByRole("listitem").first()).toContainText("Send a first test payout");
  // Click until it is taken: a click that lands before the page hydrates does nothing.
  await expect(async () => {
    await goal.getByRole("button", { name: "People hear about it" }).click({ timeout: 1000 });
    await expect(goal.getByRole("status")).toContainText("The email goes first", { timeout: 1000 });
  }).toPass();
  await expect(goal.getByRole("button", { name: "People hear about it" })).toHaveAttribute("aria-pressed", "true");
  await expect(goal.getByRole("listitem")).toContainText(["Draft the launch email", "Write the partner guide", "Fix the sign-up form on phones", "Send a first test payout"]);
});

test("a visitor answers at the pipeline's stop, and decides on a guest agent's held message", async ({ page }) => {
  await page.goto("/#pipelines");
  const pipeline = page.locator("[data-pipeline]");
  await expect(pipeline.getByRole("listitem")).toContainText(["Research agent", "Copywriter agent", "Design agent", "You", "Launch agent", "Held"]);
  // Click until it is taken: a click that lands before the page hydrates does nothing.
  await expect(async () => {
    await pipeline.getByRole("button", { name: "Hold it" }).click({ timeout: 1000 });
    await expect(pipeline.getByRole("status")).toContainText("Held.", { timeout: 1000 });
  }).toPass();
  await pipeline.getByRole("button", { name: "Send it" }).click();
  await expect(pipeline.getByRole("status")).toContainText("The launch agent has it now.");

  const talk = page.locator("[data-talk]");
  await expect(talk.getByRole("region", { name: "Calendar agent and Dana’s assistant" })).toContainText("Guest");
  await talk.getByRole("button", { name: "Reject" }).click();
  await expect(talk.getByRole("status")).toContainText("Your agent never sees it.");
});

test("answering the hero's question closes it, and the next one comes up", async ({ page }) => {
  await page.goto("/");
  const ask = page.locator(".hero-ask");
  await ask.getByRole("button", { name: "Ship it" }).click();
  await expect(ask).toBeHidden();
  await expect(page.locator(".hero-reply")).toHaveText("Release agent: Shipping it now.");
  await expect(ask.getByRole("button", { name: "Refund it" })).toBeVisible({ timeout: 15_000 });
});

test("left alone, the hero goes with what the agent recommends, without saying it aloud", async ({ page }) => {
  await page.goto("/");
  const reply = page.locator(".hero-reply");
  await expect(reply).toHaveText("Release agent: Shipping it now.", { timeout: 20_000 });
  await expect(reply).toHaveAttribute("aria-hidden", "true");
});

test("with reduced motion the hero's next question is simply there", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const ask = page.locator(".hero-ask");
  await ask.getByRole("button", { name: "Wait for morning" }).click();
  await expect(page.locator(".hero-reply")).toHaveText("Release agent: Holding it until 9:00.");
  await expect(ask).toContainText("A customer paid twice. Refund one?");
});

test("the task crosses the floor once, when it is seen, and then stands finished", async ({ page }) => {
  await page.goto("/");
  const line = page.locator(".line");
  await expect(line).toHaveAttribute("data-scene", "ready");
  await line.evaluate((element) => element.scrollIntoView({ block: "center" }));
  await expect(line).toHaveAttribute("data-scene", "playing");
  await expect.poll(() => line.evaluate((element) => element.getAnimations({ subtree: true }).filter((animation) => animation.playState === "running").length), { timeout: 10_000 }).toBe(0);
  await expect(line.locator(".line-lamp").last()).toHaveCSS("opacity", "1");
});

test("the landing page keeps still for people who ask for less motion", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/");
  const line = page.locator(".line");
  // Again if the page swaps the section in as it streams.
  await expect(() => line.scrollIntoViewIfNeeded({ timeout: 2000 })).toPass();
  // Every scene stands finished: nothing is set back to its start, and nothing runs.
  await expect(line).not.toHaveAttribute("data-scene", /./);
  // (A link's colour easing in as the page settles is a transition, not motion.)
  expect(
    await page.evaluate(
      () =>
        document
          .querySelector("main")!
          .getAnimations({ subtree: true })
          .filter((animation) => animation instanceof CSSAnimation).length,
    ),
  ).toBe(0);
  await context.close();
});

test("older links to the landing page's sections still land on what replaced them", async ({ page }) => {
  for (const [old, now] of [
    ["flip", "floor"],
    ["handoffs", "floor"],
    ["assistants", "fleet"],
  ]) {
    await page.goto(`/#${old}`);
    await expect(page.locator(`#${now} #${old}`)).toBeInViewport({ ratio: 0 });
    await expect(page.locator(`#${now} h2`)).toBeInViewport();
  }
});

test("the docs are one click from the landing page, and walk page to page", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Docs" }).click();
  await expect(page).toHaveURL("/docs");
  await expect(page.getByRole("heading", { level: 1, name: "Get your agents working together." })).toBeVisible();

  // The first page after the overview is the one-prompt path: tell your agent to connect to Phean.
  await page.getByRole("link", { name: "See what happens next" }).click();
  await expect(page).toHaveURL("/docs/quick-connect");
  await expect(page.getByRole("heading", { level: 1, name: "Connect in one prompt" })).toBeVisible();

  // Then the whole setup an agent can run: the workspace, its agents and their webhooks.
  await page.getByRole("link", { name: /^Next/ }).click();
  await expect(page).toHaveURL("/docs/agent-setup");
  await expect(page.getByRole("heading", { level: 1, name: "Set up a workspace with an agent" })).toBeVisible();

  await page.getByRole("link", { name: /^Next/ }).click();
  await expect(page).toHaveURL("/docs/getting-started");
  await expect(page.getByRole("heading", { level: 1, name: "Getting started" })).toBeVisible();
  // The sidebar marks the page you are on (on a phone it sits in the collapsed "Search and all docs pages").
  await expect(page.locator('nav[aria-label="Docs"] [aria-current="page"]').first()).toHaveText("Getting started");

  // Each agent has its own page under Agents, from connecting it to hearing back.
  await page.goto("/docs/agents");
  await expect(page.getByRole("heading", { level: 1, name: "Agents" })).toBeVisible();
  // Each agent in the table carries its mark beside its name.
  await expect(page.getByRole("table").getByRole("link", { name: "Cursor" }).locator("svg[data-mark]")).toHaveCount(1);
  await page.getByRole("table").getByRole("link", { name: "Grok" }).click();
  await expect(page).toHaveURL("/docs/grok");
  for (const section of ["Connect in the Grok app", "Teach it Phean", "Sync up", "Hear back"]) await expect(page.getByRole("heading", { level: 2, name: section })).toBeVisible();

  // Agents read the same docs as Markdown.
  const llms = await (await page.request.get("/llms.txt")).text();
  expect(llms).toMatch(/^# Phean/);
  expect(llms).toContain("/docs/webhooks");
  expect(llms).toContain("/connect.md");
  // An agent told to "connect to Phean" reads the onboarding guide, with this deployment's address in it.
  const guide = await (await page.request.get("/connect.md")).text();
  expect(guide).toContain("# Connecting to Phean and onboarding");
  expect(guide).not.toContain("name: phean-onboarding");

  // Every page has a Markdown twin, at its address plus .md and at its own address for an agent that asks for Markdown.
  const twin = await page.request.get("/docs/webhooks.md");
  expect(twin.headers()["content-type"]).toContain("text/markdown");
  expect(await twin.text()).toMatch(/^# Webhooks\n/);
  const negotiated = await page.request.get("/docs/agent-setup", { headers: { accept: "text/markdown, text/html;q=0.9" } });
  expect(negotiated.headers()["content-type"]).toContain("text/markdown");
  expect(await negotiated.text()).toMatch(/^# Set up a workspace with an agent\n/);
  const html = await page.request.get("/docs/webhooks");
  expect(html.headers()["content-type"]).toContain("text/html");
  expect(html.headers()["link"]).toContain('</docs/webhooks.md>; rel="alternate"; type="text/markdown"');
  // And the MCP server and skills can be found from the domain alone.
  const card = await (await page.request.get("/.well-known/mcp/server-card.json")).json();
  expect(card.remotes[0].url).toMatch(/\/mcp$/);
  const skills = await (await page.request.get("/.well-known/agent-skills/index.json")).json();
  expect(skills.skills.map((skill: { name: string }) => skill.name)).toContain("phean-webhooks");
  expect(await (await page.request.get("/robots.txt")).text()).toContain("Content-Signal: ");
});

test("a workspace page sends a signed-out visitor to sign in and back", async ({ page }) => {
  await page.goto("/w/acme/board?view=timeline");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fw%2Facme%2Fboard%3Fview%3Dtimeline/);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
});

test("a wrong password is refused with a message", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill("demo@phean.dev");
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /invalid email or password/i })).toBeVisible();
  await expect(page).toHaveURL("/sign-in");
});

for (const path of ["/", "/sign-in", "/sign-up", "/docs", "/docs/webhooks"]) {
  test(`${path} has no detectable accessibility violations`, async ({ page }) => {
    await page.goto(path);
    await expectAccessible(page);
  });
}

test("social sign-in hands off to the provider with Phean's callback, and says why when it comes back without a session", async ({ page }) => {
  // Stop at the provider: the spec checks the hand-off, not GitHub itself.
  let authorize: URL | null = null;
  await page.route("https://github.com/**", async (route) => {
    authorize = new URL(route.request().url());
    await route.fulfill({ status: 200, body: "GitHub" });
  });
  await page.goto("/sign-in");
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await expect.poll(() => authorize?.pathname).toBe("/login/oauth/authorize");
  expect(authorize!.searchParams.get("client_id")).toBe("phean-e2e-github");
  expect(authorize!.searchParams.get("redirect_uri")).toMatch(/\/api\/auth\/callback\/github$/);
  // Let the hand-off land before leaving, or it interrupts the next navigation.
  await page.waitForURL(/^https:\/\/github\.com\//);

  await page.goto("/sign-in?error=access_denied");
  await expect(page.getByRole("alert").filter({ hasText: "cancelled" })).toHaveText("Sign-in was cancelled at the provider. Try again, or use your email.");
});

test("the site's menus reach every section, on a desktop and on a phone", async ({ browser, page }) => {
  await page.goto("/blog");
  const site = page.getByRole("navigation", { name: "Site" });
  await expect(site.getByRole("link", { name: "Blog" })).toHaveAttribute("aria-current", "page");

  await site.getByRole("button", { name: "Product" }).click();
  await expect(site.getByRole("button", { name: "Product" })).toHaveAttribute("aria-expanded", "true");
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await expect(site.getByRole("button", { name: "Product" })).toHaveAttribute("aria-expanded", "false");
  await expect(site.getByRole("button", { name: "Product" })).toBeFocused();

  await site.getByRole("button", { name: "Use cases" }).click();
  await site.getByRole("link", { name: /^Software factories/ }).click();
  await expect(page).toHaveURL("/#use-case-software");
  await expect(page.getByRole("tab", { name: "Software factories" })).toHaveAttribute("aria-selected", "true");

  await site.getByRole("button", { name: "Agents" }).click();
  await site.getByRole("link", { name: /^Cursor/ }).click();
  await expect(page).toHaveURL("/docs/cursor");

  // The footer holds the whole map on every page.
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByRole("navigation", { name: "Developers" }).getByRole("link", { name: "MCP reference" })).toHaveAttribute("href", "/docs/mcp-reference");

  const phone = await browser.newContext({ viewport: { width: 375, height: 740 } });
  const mobile = await phone.newPage();
  await mobile.goto("/");
  await expect(mobile.getByRole("navigation", { name: "Site" })).toBeHidden();
  await mobile.getByRole("button", { name: "Menu" }).click();
  const sheet = mobile.getByRole("navigation", { name: "Menu" });
  await expect(sheet).toBeVisible();
  await expectAccessible(mobile);
  await sheet.getByRole("link", { name: "Blog", exact: true }).first().click();
  await expect(mobile).toHaveURL("/blog");
  await expect(sheet).toBeHidden();
  await phone.close();
});
