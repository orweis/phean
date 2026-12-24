import { unstable_rethrow } from "next/navigation";

import type { ActionState } from "./action-state";

/** What an action that got no reply says. It may still have gone through, so it never claims nothing was saved. */
export const NO_REPLY = "No reply from Phean. Check your connection and try again.";

/**
 * Runs a server action, turning a request that never came back (a phone losing its signal) into an
 * ordinary failure the form can show. Thrown out of an action, it would replace the whole page with
 * the error screen and lose what was typed. Next's own signals (a redirect, not found) still pass.
 */
export async function runAction(action: (state: ActionState, form: FormData) => Promise<ActionState>, state: ActionState, form: FormData): Promise<ActionState> {
  try {
    return await action(state, form);
  } catch (error) {
    unstable_rethrow(error);
    console.error(error);
    return { status: "error", message: NO_REPLY };
  }
}
