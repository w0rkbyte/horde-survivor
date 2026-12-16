import { describe, expect, it } from "vitest";
import { getMovementVector } from "../src/game/systems/movement";

describe("getMovementVector", () => {
  it("normalizes diagonal input so it is not faster than straight movement", () => {
    const vector = getMovementVector({ left: false, right: true, up: true, down: false });

    expect(Math.hypot(vector.x, vector.y)).toBeCloseTo(1);
    expect(vector.x).toBeCloseTo(Math.SQRT1_2);
    expect(vector.y).toBeCloseTo(-Math.SQRT1_2);
  });

  it("returns a stationary vector when no direction is pressed", () => {
    expect(getMovementVector({ left: false, right: false, up: false, down: false })).toEqual({
      x: 0,
      y: 0,
    });
  });

  it("cancels opposing directions", () => {
    expect(getMovementVector({ left: true, right: true, up: false, down: false })).toEqual({
      x: 0,
      y: 0,
    });
  });
});
