import type { RecordKind } from "@/lib/goal-records";

/**
 * What the orchestrator is told when a review is due, in `get_goal`'s `owed`, so that it does it well
 * without having loaded the phean-goal-reviews skill. Keep them in step with that skill.
 */
export const RECORD_PROMPTS: Record<RecordKind, string> = {
  status: `Write the status for the people who own this goal and will read nothing else today. Pass it as status in the plan call that ends this run (or to write_goal_record when there is nothing to plan).
- Start from the last status: say what moved since, and correct what turned out wrong. If its predictions failed, say so.
- progress is how much of the outcome exists, not how many tasks are closed.
- estimate: work it out from the pace so far, what is left and who you wait for, and give earliest, likely and latest. State the basis. With nothing to go on, send null; never invent a date.
- milestones: the few steps that decide whether the goal is reached, with dates.
- swot: one to three points each, specific to this week. A point that would fit any project is left out.
- If nothing changed, say that in the headline and keep the rest short.`,
  retro: `Look back on the work since the last retro, your own first, and change how it is done. Call get_goal_records for the facts Phean counted, past retros and the active lessons, then write_goal_record with retro.
- Score yourself, each worker that worked, and the team from 1 to 10. 5 is work that did its job; keep 9 and 10 for what you would show others. Every score rests on a fact: tasks let go, taken back or redone, answers a person took back, days a project stood idle.
- Judge the briefing before the worker: a task let go twice was often unclear, which is your score.
- lessons are the point. Each is an instruction someone can follow tomorrow, for "orchestrator", "team" or one worker, with what happened that shows it. One to three good ones beat eight.
- Check the active lessons: did each help? Drop with dropLessons what did not, what is done, and what a new one replaces. Never bring back one a person took off.
- Lessons never contradict the guidance. If the guidance itself is wrong, change it with update_goal if your person asked for that, or ask with request_input.`,
  strategy: `Step back from the list and ask whether this is the way to the goal at all. Then write_goal_record with strategy.
- vision: the world once the goal is reached, concretely: who does what differently, what can be seen or counted.
- ahead: the plan from here by horizon, nearest first.
- directions: new ways to reach the goal, not more of the same. Think of a route that skips the hardest step, someone who solved it already, half the time, ten times the reach. Give each the smallest step that would test it.
- opposite (ipcha mistabra): take the two or three beliefs the plan leans on most and argue the reverse as strongly as an honest opponent would. Weigh the evidence and give a verdict: holds, shaken or overturned.
- Then act on it in your next plan: create the first step of the best direction, and a task that checks each shaken belief. What would change what the goal is for is the people's call: ask with request_input.`,
};
