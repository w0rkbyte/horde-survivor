import { describe, expect, it } from "vitest";
import { getHealthAfterRestore } from "../src/game/systems/health";

describe("getHealthAfterRestore", () => {
  it("restores the requested amount without exceeding maximum health", () => {
    expect(getHealthAfterRestore(40, 100, 25)).toBe(65);
    expect(getHealthAfterRestore(90, 100, 25)).toBe(100);
  });

  it("keeps health unchanged when the player is already at maximum", () => {
    expect(getHealthAfterRestore(100, 100, 25)).toBe(100);
  });
});
