import { describe, expect, it } from "vitest";

import { crewPose, CYCLE, ROLL } from "@/components/marketing/crew-pose";

const TALL: Record<string, number> = { lead: 13.4, mid: 11.4, tail: 9.4 };
const tall = (id: string) => TALL[id.split("-")[0]!]!;
const climb = Array.from({ length: 1201 }, (_, i) => i * 0.04);

describe("the crew's push", () => {
  it("never slides a foot that is down", () => {
    const landed = new Map<string, number>();
    for (const distance of climb) {
      for (const { id, down, at } of crewPose(distance).feet) {
        if (!down) landed.delete(id);
        else if (!landed.has(id)) landed.set(id, at[0]);
        else {
          expect(Math.abs(at[0] - landed.get(id)!) / tall(id)).toBeLessThan(0.015);
          expect(at[1]).toBe(0);
        }
      }
    }
  });

  it("steps with one leg and then the other, and always has a foot and a hand down", () => {
    for (const distance of climb) {
      const { feet, hands } = crewPose(distance);
      for (const agent of Object.keys(TALL)) {
        expect(feet.some(({ id, down }) => id.startsWith(agent) && down)).toBe(true);
        expect(hands.some(({ id, down }) => id.startsWith(agent) && down)).toBe(true);
      }
    }
    const [first, half] = [crewPose(1), crewPose(1 + CYCLE / 2)];
    expect(first.feet.find(({ id }) => id === "lead-near")!.down).toBe(half.feet.find(({ id }) => id === "lead-far")!.down);
  });

  it("keeps a hand on the stone where it took hold, so it turns with it", () => {
    const held = new Map<string, number>();
    for (const distance of climb) {
      const { hands, stone } = crewPose(distance);
      for (const { id, down, at } of hands.filter((hand) => hand.id.startsWith("lead"))) {
        const angle = Math.atan2(stone.at[1] - at[1], at[0] - stone.at[0]) / (Math.PI / 180) - stone.turn;
        if (!down) held.delete(id);
        else if (!held.has(id)) held.set(id, angle);
        else {
          const slip = ((((angle - held.get(id)!) % 360) + 540) % 360) - 180;
          expect(Math.abs((slip * Math.PI * ROLL) / 180) / tall(id)).toBeLessThan(0.01);
        }
      }
    }
  });

  it("turns the stone by as far as it has rolled", () => {
    for (const distance of climb) {
      const { stone } = crewPose(distance);
      expect((stone.turn * Math.PI * ROLL) / 180).toBeCloseTo(stone.at[0], 6);
    }
  });

  it("keeps every arm and leg within what plush can give", () => {
    for (const distance of climb) {
      for (const effort of [0, 1]) {
        const { hands, feet } = crewPose(distance, 0, effort);
        for (const { arm } of hands) {
          expect(arm).toBeGreaterThan(0.12);
          expect(arm).toBeLessThan(0.58);
        }
        for (const { leg } of feet) {
          expect(leg).toBeGreaterThan(0.08);
          expect(leg).toBeLessThan(0.52);
        }
      }
    }
  });

  it("stands on both feet wherever it stops, and strains without moving them", () => {
    for (let stop = 0; stop < 14; stop++) {
      const still = crewPose((stop * CYCLE) / 2).feet;
      for (const strain of [-0.18, 0.32]) {
        crewPose((stop * CYCLE) / 2, strain).feet.forEach(({ down, at }, i) => {
          expect(down).toBe(true);
          expect(at[0]).toBeCloseTo(still[i]!.at[0], 6);
        });
      }
    }
  });
});
