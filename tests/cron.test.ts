import { afterEach, describe, expect, it, vi } from "vitest";

import { cronAuthorized, cronAuthorizedWith } from "@/server/cron";

describe("cron route authorization", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("accepts only the exact bearer when CRON_SECRET is set", () => {
    for (const env of [undefined, "preview", "production"]) {
      expect(cronAuthorizedWith("Bearer s3cret", "s3cret", env)).toBe(true);
      expect(cronAuthorizedWith("Bearer s3cre", "s3cret", env)).toBe(false);
      expect(cronAuthorizedWith("Bearer s3cret!", "s3cret", env)).toBe(false);
      expect(cronAuthorizedWith("s3cret", "s3cret", env)).toBe(false);
      expect(cronAuthorizedWith(null, "s3cret", env)).toBe(false);
    }
  });

  it("refuses every Vercel deployment without CRON_SECRET, previews included", () => {
    expect(cronAuthorizedWith(null, undefined, "production")).toBe(false);
    expect(cronAuthorizedWith(null, undefined, "preview")).toBe(false);
    expect(cronAuthorizedWith(null, undefined, "development")).toBe(false);
    expect(cronAuthorizedWith(null, "", "preview")).toBe(false);
  });

  it("stays open without CRON_SECRET only where VERCEL_ENV is unset", () => {
    expect(cronAuthorizedWith(null, undefined, undefined)).toBe(true);
    expect(cronAuthorizedWith(null, undefined, "")).toBe(true);
  });

  it("reads the request and environment when used", () => {
    vi.stubEnv("CRON_SECRET", "from-env");
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(cronAuthorized(new Request("http://x/api/digest", { headers: { authorization: "Bearer from-env" } }))).toBe(true);
    expect(cronAuthorized(new Request("http://x/api/digest"))).toBe(false);
  });
});
