"use client";

import type { GoalWithProgress } from "@/server/domain/goals";

import { EditGoalForm } from "./goal-forms";

/**
 * The project edit form as a client component, so a list of many projects sends each form's data
 * once (the projects are shared) and draws a form only when its panel opens.
 */
export function EditProjectForm(props: { slug: string; goal: GoalWithProgress; goals: readonly GoalWithProgress[] }) {
  return <EditGoalForm {...props} />;
}
