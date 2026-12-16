import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";

import { expect, test } from "@playwright/test";

import { SIGNATURE_HEADER, verifySignature } from "../src/server/webhooks/signing";
import { newWorkspace } from "./support/accounts";
import { asAgent, issueToken } from "./support/agents";
import { card } from "./support/locators";
import { openTab } from "./support/navigation";

interface Delivery {
  headers: IncomingHttpHeaders;
  body: string;
  payload: { type: string; events: { action: string; entityId: string; reasons: string[]; data: Record<string, unknown> }[] };
}

/** The key the bot's endpoint demands, like an automation platform's webhook token. */
const ENDPOINT_KEY = "Bearer e2e-endpoint-key";

/** A bot's endpoint: refuses requests without its own key, and records the ones it accepts. */
async function startReceiver() {
  const deliveries: Delivery[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      if (request.headers.authorization !== ENDPOINT_KEY) return void response.writeHead(401).end();
      deliveries.push({ headers: request.headers, body, payload: JSON.parse(body) });
      response.writeHead(204).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/phean`, host: `127.0.0.1:${port}`, deliveries, close: () => new Promise((resolve) => server.close(resolve)) };
}

/**
 * A bot registers a webhook and asks for a decision. When the person decides in Phean, the bot is
 * called within moments, with a signed event saying what was decided and why it was sent.
 */
test("a bot's webhook is called as soon as a person decides", async ({ page }) => {
  test.slow();
  const receiver = await startReceiver();
  try {
    const { slug } = await newWorkspace(page, "Hooli");
    await openTab(page, slug, "Agents");
    const token = await issueToken(page, "Ops bot");

    const { secret, taskId } = await asAgent(token, async (agent) => {
      await agent.call("register_webhook", { url: receiver.url, topics: ["decisions"] });
      const refused = await agent.call<{ result: { ok: boolean; status: number } }>("ping_webhook");
      expect(refused.result).toMatchObject({ ok: false, status: 401 });

      // The endpoint needs its own key: register it as a header, and the ping gets through.
      const { secret, webhook } = await agent.call<{ secret: string; webhook: { headerNames: string[] } }>("register_webhook", {
        url: receiver.url,
        topics: ["decisions"],
        headers: { Authorization: ENDPOINT_KEY },
      });
      expect(webhook.headerNames).toEqual(["Authorization"]);
      const { result } = await agent.call<{ result: { ok: boolean; status: number } }>("ping_webhook");
      expect(result).toMatchObject({ ok: true, status: 204 });
      const { created } = await agent.call<{ created: { id: string }[] }>("capture_tasks", { tasks: [{ title: "Choose the on-call tool", status: "todo" }] });
      await agent.call("request_input", {
        taskId: created[0]!.id,
        kind: "decision",
        question: "PagerDuty or Opsgenie for on-call?",
        options: ["PagerDuty", "Opsgenie"],
      });
      return { secret, taskId: created[0]!.id };
    });

    const [ping] = receiver.deliveries;
    expect(ping!.payload).toMatchObject({ type: "phean.ping", events: [] });
    expect(verifySignature(secret, ping!.body, String(ping!.headers[SIGNATURE_HEADER.toLowerCase()]))).toBe(true);

    await test.step("the person decides on the Decisions page", async () => {
      await page.goto(`/w/${slug}/decisions`);
      await card(page, "1 request waiting on you")
        .locator(`[data-task="${taskId}"]`)
        .getByRole("group", { name: /^Answer / })
        .getByRole("button", { name: "Opsgenie" })
        .click();
      await expect(card(page, "Nothing waiting on you")).toBeVisible();
    });

    await test.step("the bot is called within seconds, with a signed event", async () => {
      const decided = () => receiver.deliveries.find((delivery) => delivery.payload.type === "phean.events");
      await expect.poll(() => Boolean(decided()), { timeout: 10_000, intervals: [100, 250, 500] }).toBe(true);
      const delivery = decided()!;
      expect(delivery.headers.authorization).toBe(ENDPOINT_KEY);
      expect(verifySignature(secret, delivery.body, String(delivery.headers[SIGNATURE_HEADER.toLowerCase()]))).toBe(true);
      expect(delivery.payload.events).toEqual([
        expect.objectContaining({ action: "task.input_answered", entityId: taskId, reasons: expect.arrayContaining(["asked_by_you"]), data: expect.objectContaining({ answer: "Opsgenie" }) }),
      ]);
    });

    await test.step("people see the webhook and its health on the Agents page", async () => {
      await openTab(page, slug, "Agents");
      const row = page.getByRole("row").filter({ hasText: "Ops bot" });
      await expect(row).toContainText("Delivering");
      await expect(row).toContainText(receiver.host);
    });

    await test.step("Edit webhook leads to its page, where it is removed", async () => {
      await page.getByRole("row").filter({ hasText: "Ops bot" }).getByRole("link", { name: "Edit webhook for Ops bot" }).click();
      page.once("dialog", (dialog) => dialog.accept());
      await page.getByRole("button", { name: "Remove webhook" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Add a webhook for Ops bot" })).toBeVisible();
      await openTab(page, slug, "Agents");
      const row = page.getByRole("row").filter({ hasText: "Ops bot" });
      await expect(row).toContainText("None");
      await expect(row.getByRole("link", { name: "Add webhook for Ops bot" })).toBeVisible();
    });
  } finally {
    await receiver.close();
  }
});

/**
 * A bot whose endpoint needs a key only its person holds names the header instead of asking for it
 * in chat. Its deliveries wait until the person fills the value in on the webhook's page, which never
 * shows it again; then what waited goes out with it.
 */
test("a person completes a webhook with the key the bot does not hold", async ({ page }) => {
  test.slow();
  const receiver = await startReceiver();
  try {
    const { slug } = await newWorkspace(page, "Initech");
    await openTab(page, slug, "Agents");
    const token = await issueToken(page, "Relay bot");

    const { secret, setupUrl, taskId } = await asAgent(token, async (agent) => {
      const registered = await agent.call<{ secret: string; setupUrl: string; webhook: { missingHeaderNames: string[] } }>("register_webhook", {
        url: receiver.url,
        topics: ["decisions"],
        needsHeaders: ["Authorization"],
      });
      expect(registered.webhook.missingHeaderNames).toEqual(["Authorization"]);
      const { created } = await agent.call<{ created: { id: string }[] }>("capture_tasks", { tasks: [{ title: "Pick a status page", status: "todo" }] });
      await agent.call("request_input", { taskId: created[0]!.id, kind: "decision", question: "Statuspage or Instatus?", options: ["Statuspage", "Instatus"] });
      return { secret: registered.secret, setupUrl: registered.setupUrl, taskId: created[0]!.id };
    });
    expect(new URL(setupUrl).pathname).toMatch(new RegExp(`^/w/${slug}/agents/ag_[^/]+/webhook$`));

    await test.step("a decision made now waits for the key", async () => {
      await page.goto(`/w/${slug}/decisions`);
      await page.locator(`[data-task="${taskId}"]`).getByRole("group", { name: /^Answer / }).getByRole("button", { name: "Instatus" }).click();
      await expect(card(page, "Nothing waiting on you")).toBeVisible();
      await page.waitForTimeout(1_000);
      expect(receiver.deliveries).toEqual([]);
    });

    await test.step("the Agents page says the webhook needs setup and leads there", async () => {
      await openTab(page, slug, "Agents");
      const row = page.getByRole("row").filter({ hasText: "Relay bot" });
      await expect(row).toContainText("Needs setup");
      await expect(row).toContainText("Needs Authorization");
      await row.getByRole("link", { name: "Edit webhook for Relay bot" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Relay bot's webhook" })).toBeVisible();
      await expect(page.getByRole("note")).toContainText("Relay bot needs a header it doesn't hold: Authorization");
    });

    await test.step("the person fills in the key and saves; what waited is delivered with it", async () => {
      await page.getByLabel("Authorization value").fill(ENDPOINT_KEY);
      await page.getByRole("button", { name: "Save webhook" }).click();
      await expect(page.getByText("Webhook saved. Anything that waited is on its way.")).toBeVisible();
      await expect.poll(() => receiver.deliveries.length, { timeout: 10_000, intervals: [100, 250, 500] }).toBeGreaterThan(0);
      const [delivery] = receiver.deliveries;
      expect(delivery!.headers.authorization).toBe(ENDPOINT_KEY);
      // The bot's own secret still verifies: completing the webhook did not rotate it.
      expect(verifySignature(secret, delivery!.body, String(delivery!.headers[SIGNATURE_HEADER.toLowerCase()]))).toBe(true);
      expect(delivery!.payload.events).toEqual([expect.objectContaining({ action: "task.input_answered", entityId: taskId })]);
    });

    await test.step("the value never comes back to the page", async () => {
      await page.reload();
      await expect(page.getByRole("note")).toHaveCount(0);
      await expect(page.getByLabel("Authorization value")).toHaveValue("");
      await expect(page.getByLabel("Authorization value")).toHaveAttribute("placeholder", "Saved. Type to replace");
      expect(await page.content()).not.toContain("e2e-endpoint-key");
      await page.getByRole("button", { name: "Send a test" }).click();
      await expect(page.getByText("It answered 204")).toBeVisible();
    });
  } finally {
    await receiver.close();
  }
});

test("a person adds a webhook for an agent, and sees the secret Phean made once", async ({ page }) => {
  const receiver = await startReceiver();
  try {
    const { slug } = await newWorkspace(page, "Umbrella");
    await openTab(page, slug, "Agents");
    await issueToken(page, "Night bot");
    await page.goto(`/w/${slug}/agents`);
    await page.getByRole("row").filter({ hasText: "Night bot" }).getByRole("link", { name: /Add webhook/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Add a webhook for Night bot" })).toBeVisible();

    await page.getByLabel("Endpoint URL").fill(receiver.url);
    await page.getByRole("button", { name: "Add a header" }).click();
    await page.getByLabel("Header 1 name").fill("Authorization");
    await page.getByLabel("Authorization value").fill(ENDPOINT_KEY);
    await page.getByRole("button", { name: "Add webhook" }).click();
    await expect(page.getByText("Webhook added.")).toBeVisible();
    const reveal = page.getByRole("status").filter({ hasText: "shown once" }).locator("code");
    await expect(reveal).toHaveText(/^whsec_/);
    const secret = (await reveal.textContent())!.trim();

    await page.getByRole("button", { name: "Send a test" }).click();
    await expect(page.getByText("It answered 204")).toBeVisible();
    const [ping] = receiver.deliveries;
    expect(ping!.payload.type).toBe("phean.ping");
    expect(verifySignature(secret, ping!.body, String(ping!.headers[SIGNATURE_HEADER.toLowerCase()]))).toBe(true);

    await page.reload();
    expect(await page.content()).not.toContain(secret);
  } finally {
    await receiver.close();
  }
});
