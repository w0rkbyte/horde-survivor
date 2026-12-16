import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SaveManager } from "../src/game/managers/SaveManager";

const values = new Map<string, string>();

beforeEach(() => {
  values.clear();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SaveManager", () => {
  it("uses safe defaults for missing or corrupted records", () => {
    const save = new SaveManager();
    expect(save.load()).toEqual({ bestSurvivalSeconds: 0, highestWave: 0, soundEnabled: true });

    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    values.set("horde-survivor-save-v1", "{bad json");
    expect(save.load()).toEqual({ bestSurvivalSeconds: 0, highestWave: 0, soundEnabled: true });
  });

  it("round-trips valid records and sanitizes invalid fields", () => {
    const save = new SaveManager();
    save.save({ bestSurvivalSeconds: 96, highestWave: 5, soundEnabled: false });
    expect(save.load()).toEqual({ bestSurvivalSeconds: 96, highestWave: 5, soundEnabled: false });

    values.set("horde-survivor-save-v1", JSON.stringify({
      bestSurvivalSeconds: -2,
      highestWave: Number.POSITIVE_INFINITY,
      soundEnabled: "no",
    }));
    expect(save.load()).toEqual({ bestSurvivalSeconds: 0, highestWave: 0, soundEnabled: true });
  });
});
