import type { CSSProperties } from "react";

import { BELT, CREW_PHONE, CREW_WIDE, type Standing } from "./hero-crew";

type Cut = keyof typeof BELT;

const CREW = { wide: CREW_WIDE, phone: CREW_PHONE };

/** Everyone who works on the main belt, and so can bring a stone to it. */
export const LINE: Record<Cut, Standing[]> = {
  wide: CREW.wide.filter(({ holds }) => holds),
  phone: CREW.phone.filter(({ holds }) => holds),
};

/** Who brings the stone this time: the one at the foot, or someone along the line, by their place in `LINE`. */
export interface Turn {
  by: "foot" | "line";
  wide: number;
  phone: number;
}

export const FIRST: Turn = { by: "foot", wide: -1, phone: -1 };

/** What the hero's CSS needs to play a turn (`.hero-turn`): how far along they stand, where the stone starts, and how far the belt runs. */
export function turnStyle(turn: Turn, cut: Cut): CSSProperties | undefined {
  if (turn.by === "foot") return;
  const { foot, head, slats, shrink } = BELT[cut];
  const { x, y, height, at } = LINE[cut][turn[cut]]!;
  // `at` leaves the hands' own reach out, so where the stone lands is worked out from the belt.
  // It goes down a little ahead of them, so they are seen behind it, pushing.
  const by = cut === "wide" ? (x + 2.3 - foot[0]) / (head[0] - foot[0]) : at + 0.05;
  const along = (axis: 0 | 1) => foot[axis] + (head[axis] - foot[axis]) * by;
  const point = (px: number, py: number) => `${px.toFixed(2)}cqw ${py.toFixed(2)}cqw`;
  return {
    [`--by-${cut}`]: by.toFixed(3),
    [`--low-${cut}`]: point(x + height * 0.02, y + height * 0.12),
    [`--over-${cut}`]: point(x + height * 0.02, y - height * 0.95),
    [`--set-${cut}`]: point(along(0), along(1)),
    [`--run-${cut}`]: (shrink ** Math.round(slats * (1 - by))).toFixed(4),
    [`--say-x-${cut}`]: x,
    [`--say-y-${cut}`]: (y - height * 1.24).toFixed(2),
  } as CSSProperties;
}
