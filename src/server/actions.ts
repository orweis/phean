import "server-only";

import { type Attempt, attempt, expectedErrorMessage, type TenantActionOptions as FrameworkActionOptions } from "@byo/core/next";
import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import type { z } from "zod";

import type { ActionState } from "@/lib/action-state";
import { routes } from "@/lib/routes";

import { requireWorkspace, web } from "./auth/session";
import type { PersonServiceFn, ServiceFn } from "./domain/service";
import { formToInput } from "./forms";

export { type Attempt, attempt, expectedErrorMessage };

interface TenantActionOptions<O> extends FrameworkActionOptions<O> {
  /** Whether that page takes the form's place in the history, so Back does not return to a form already saved. */
  replace?: boolean;
}

/**
 * Wraps a workspace-scoped domain service as a `useActionState` server action. The form posts a
 * `workspace` slug; the wrapper resolves it against the session (never trusting the slug alone),
 * reads the fields the service's schema names, and refreshes every page of that workspace.
 */
export function tenantAction<S extends z.ZodObject, O>(service: ServiceFn<S, O>, options: TenantActionOptions<O> = {}) {
  return async (_previous: ActionState, formData: FormData): Promise<ActionState> => {
    const slug = String(formData.get("workspace") ?? "");
    const { ctx } = await requireWorkspace(slug);

    // The service validates its own input, so the raw form fields can go straight in.
    const result = await attempt(() => service(ctx, formToInput(formData, service.schema) as z.input<S>));
    if (!result.ok) return result.state;
    const output = result.value;

    revalidatePath(routes.workspace(slug), "layout");
    if (options.redirectTo) redirect(options.redirectTo(output, ctx), options.replace ? RedirectType.replace : RedirectType.push);
    const message = typeof options.success === "function" ? options.success(output) : options.success;
    return { status: "success", message, data: options.data?.(output), at: Date.now() };
  };
}

/**
 * `tenantAction` for a service on the signed-in person's own account (their notification devices):
 * the person comes from the session, the fields from the form, and the Account page is refreshed.
 */
export function personAction<S extends z.ZodObject, O>(service: PersonServiceFn<S, O>, options: { success?: string | ((output: O) => string) } = {}) {
  return web.personAction(service, { path: routes.account(), ...options });
}
