import { redirect } from "next/navigation";
import { afterEach, expect, it, vi } from "vitest";

import { IDLE } from "@/lib/action-state";
import { NO_REPLY, runAction } from "@/lib/run-action";

afterEach(() => vi.restoreAllMocks());

it("passes an action's own result on", async () => {
  await expect(runAction(async () => ({ status: "success", message: "Saved." }), IDLE, new FormData())).resolves.toEqual({ status: "success", message: "Saved." });
});

it("turns a request that never came back into a failure the form can show", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const lost = async () => Promise.reject(new TypeError("Failed to fetch"));
  await expect(runAction(lost, IDLE, new FormData())).resolves.toEqual({ status: "error", message: NO_REPLY });
});

it("lets a redirect through", async () => {
  await expect(runAction(async () => redirect("/w/acme"), IDLE, new FormData())).rejects.toThrow("NEXT_REDIRECT");
});
