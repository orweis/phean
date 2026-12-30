import "server-only";

import { isAPIError } from "better-auth/api";
import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import type { z } from "zod";

import type { ActionState } from "@/lib/action-state";
import { routes } from "@/lib/routes";

import { getViewer, requireWorkspace } from "./auth/session";
import { getDb } from "./db/client";
import { personContext, type Ctx } from "./domain/context";
import { isDomainError } from "./domain/errors";
import type { PersonServiceFn, ServiceFn } from "./domain/service";
import { formToInput } from "./forms";

/** A user-facing message for expected failures; anything else propagates to the error boundary. */
export function expectedErrorMessage(error: unknown): string | null {
  if (isDomainError(error)) return error.message;
  if (isAPIError(error)) return error.body?.message ?? error.message;
  return null;
}

export type Attempt<T> = { ok: true; value: T } | { ok: false; state: ActionState };

/** Runs `fn`, turning expected failures into a form error state; anything else (including redirects) is rethrown. */
export async function attempt<T>(fn: () => Promise<T>): Promise<Attempt<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (error) {
    const message = expectedErrorMessage(error);
    if (message === null) throw error;
    return { ok: false, state: { status: "error", message, ...(isDomainError(error) && { code: error.code }), at: Date.now() } };
  }
}

interface TenantActionOptions<O> {
  success?: string | ((output: O) => string);
  /** Values handed back to the form, e.g. a token that is shown exactly once. */
  data?: (output: O) => Record<string, unknown>;
  redirectTo?: (output: O, ctx: Ctx) => string;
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
  return async (_previous: ActionState, formData: FormData): Promise<ActionState> => {
    const { user } = await getViewer();
    const result = await attempt(() => service(personContext(getDb(), user), formToInput(formData, service.schema) as z.input<S>));
    if (!result.ok) return result.state;
    revalidatePath(routes.account());
    const message = typeof options.success === "function" ? options.success(result.value) : options.success;
    return { status: "success", message, at: Date.now() };
  };
}
