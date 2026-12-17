import { describe, expect, it } from "vitest";
import { getCameraRelativeMovement, getMovementVector } from "../src/game/systems/movement";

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

  it("maps forward movement to the camera's forward direction", () => {
    const vector = getCameraRelativeMovement(
      { left: false, right: false, up: true, down: false },
      Math.PI / 2,
    );

    expect(vector.x).toBeCloseTo(-1);
    expect(vector.y).toBeCloseTo(0);
  });

  it("keeps camera-relative diagonal speed normalized", () => {
    const vector = getCameraRelativeMovement(
      { left: false, right: true, up: true, down: false },
      0.6,
    );

    expect(Math.hypot(vector.x, vector.y)).toBeCloseTo(1);
  });
});
