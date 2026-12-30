import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";

/**
 * Checks a delivery the way a bot does, from what the docs promise: `Phean-Signature: t=<unix seconds>,v1=<hex>`,
 * v1 being HMAC-SHA256(secret, `${t}.${body}`), no more than five minutes old. Written out here, not
 * imported, so these tests catch a change that would break receivers already running.
 */
export function signedBy(secret: string, { body, headers }: { body: string; headers: IncomingHttpHeaders }): boolean {
  const [, timestamp, signature] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(String(headers["phean-signature"])) ?? [];
  if (!timestamp || !signature || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}
