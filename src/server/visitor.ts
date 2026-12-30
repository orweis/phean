import "server-only";

import { cookies } from "next/headers";

import { VISITOR_COOKIE, VISITOR_PASS_DAYS } from "@/lib/openings";
import { routes } from "@/lib/routes";

import { getSessionIfReachable } from "./auth/session";
import { readVisitorPass, visitorPass } from "./domain/visitor-email";

/** Who is on a scheduling page: the account they are signed in to, and an address they proved with a code before. */
export async function currentVisitor(): Promise<{ account: { name: string; email: string } | null; verified: string | null }> {
  const [session, jar] = await Promise.all([getSessionIfReachable(), cookies()]);
  return { account: session && { name: session.user.name, email: session.user.email }, verified: readVisitorPass(jar.get(VISITOR_COOKIE)?.value) };
}

/** Remembers that this browser's visitor reads mail at the address. */
export async function rememberVisitor(email: string): Promise<void> {
  (await cookies()).set(VISITOR_COOKIE, visitorPass(email), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: routes.bookRoot, maxAge: VISITOR_PASS_DAYS * 24 * 60 * 60 });
}
