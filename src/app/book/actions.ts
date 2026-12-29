"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import type { ActionState } from "@/lib/action-state";
import { routes } from "@/lib/routes";
import { attempt } from "@/server/actions";
import { SchedulingRequestInput } from "@/server/domain/schemas";
import { answerOpeningAsVisitor, requestOpening } from "@/server/entry";
import { formToInput } from "@/server/forms";

/**
 * A stranger's request from a scheduling page. No session: the domain limits it by address and by
 * page, and checks the note. `website` is a field people never see; whatever fills it is a bot.
 */
export async function requestOpeningAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  if (formData.get("website")) return { status: "error", message: "That didn't go through. Try again later.", at: Date.now() };
  const windows = String(formData.get("windows") ?? "");
  const input = { ...formToInput(formData, SchedulingRequestInput.omit({ windows: true })), ...(windows && { windows: readJson(windows) }) };
  const from = await headers();
  const result = await attempt(() => requestOpening(input, from));
  if (!result.ok) return result.state;
  const { state, token, message } = result.value;
  if (!token) return { status: "error", message, at: Date.now() };
  return { status: "success", message, data: { state, url: routes.bookRequest(String(formData.get("page")), token) }, at: Date.now() };
}

function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The visitor takes a time offered back, or calls it off. The token in the address is what proves it is theirs. */
export async function answerOpeningAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const token = String(formData.get("token") ?? "");
  const accept = String(formData.get("accept") ?? "") || undefined;
  const result = await attempt(() => answerOpeningAsVisitor(token, { accept, cancel: formData.get("cancel") === "true" || undefined }));
  if (!result.ok) return result.state;
  revalidatePath(routes.bookRequest(result.value.handle, token));
  return { status: "success", at: Date.now() };
}
