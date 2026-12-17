export interface MovementInput {
  readonly left: boolean;
  readonly right: boolean;
  readonly up: boolean;
  readonly down: boolean;
}

export interface MovementVector {
  readonly x: number;
  readonly y: number;
}

export function getMovementVector(input: MovementInput): MovementVector {
  const x = Number(input.right) - Number(input.left);
  const y = Number(input.down) - Number(input.up);
  const length = Math.hypot(x, y);

  if (length === 0) {
    return { x: 0, y: 0 };
  }

  return { x: x / length, y: y / length };
}

export function getCameraRelativeMovement(input: MovementInput, cameraYaw: number): MovementVector {
  const direction = getMovementVector(input);
  const cosine = Math.cos(cameraYaw);
  const sine = Math.sin(cameraYaw);
  return {
    x: direction.x * cosine + direction.y * sine,
    y: -direction.x * sine + direction.y * cosine,
  };
}
