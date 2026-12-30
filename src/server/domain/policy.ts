import { assertCan as assertCanAct, can as canAct } from "@byo/core/domain";

import { ACTIONS, type Action } from "@/lib/permissions";

// The matrix and the messages come from here.
import "../../byo";
import type { Actor, Ctx } from "./context";

export { ACTIONS, type Action };

/** The framework's check, held to Phean's actions so a typo does not compile. */
export const can = (actor: Actor, action: Action): boolean => canAct(actor, action);

export function assertCan(ctx: Ctx, action: Action): void {
  assertCanAct(ctx, action);
}
