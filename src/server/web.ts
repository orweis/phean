import "server-only";

import { cookies } from "next/headers";
import { cache } from "react";

import { APPEARANCE_COOKIE, parseAppearance, type Appearance } from "@/lib/appearance";
import { parseTheme, THEME_COOKIE, type ThemeId } from "@/lib/themes";

import type { Stage } from "@/lib/workflow";

import { requireWorkspace } from "./auth/session";
import { getWorkflow } from "./domain/workflow";

export { absoluteUrl, orNotFound } from "@byo/core/next";

/** The viewer's appearance, read from its cookie so the first paint is already in it. */
export async function getAppearance(): Promise<Appearance> {
  return parseAppearance((await cookies()).get(APPEARANCE_COOKIE)?.value);
}

/** The viewer's colour theme, read from its cookie like the appearance, so the first paint is already in it. */
export async function getTheme(): Promise<ThemeId> {
  return parseTheme((await cookies()).get(THEME_COOKIE)?.value);
}

/** The workspace's board stages, read once per request, for any component that names a task's stage. */
export const workspaceWorkflow = cache(async (slug: string): Promise<Stage[]> => {
  const { ctx } = await requireWorkspace(slug);
  return getWorkflow(ctx, {});
});
