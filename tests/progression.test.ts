import { describe, expect, it } from "vitest";
import { awardExperience, type ProgressionState } from "../src/game/systems/progression";

describe("experience progression", () => {
  it("carries overflow XP across multiple level thresholds", () => {
    const state: ProgressionState = { level: 1, xp: 0, xpToNext: 30 };

    expect(awardExperience(state, 100, 1)).toBe(2);
    expect(state).toEqual({ level: 3, xp: 21, xpToNext: 72 });
  });

  it("applies the XP multiplier and ignores negative rewards", () => {
    const state: ProgressionState = { level: 1, xp: 0, xpToNext: 30 };

    expect(awardExperience(state, 10, 2)).toBe(0);
    expect(state.xp).toBe(20);
    expect(awardExperience(state, -50, 2)).toBe(0);
    expect(state.xp).toBe(20);
  });
});
