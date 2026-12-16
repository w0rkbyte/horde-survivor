import type { SavedData } from "../types/gameTypes";

const STORAGE_KEY = "horde-survivor-save-v1";

const defaults: SavedData = {
  bestSurvivalSeconds: 0,
  highestWave: 0,
  soundEnabled: true,
};

export class SaveManager {
  load(): SavedData {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...defaults };

      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== "object" || parsed === null) return { ...defaults };

      const data = parsed as Partial<SavedData>;
      return {
        bestSurvivalSeconds: this.validNumber(data.bestSurvivalSeconds),
        highestWave: this.validNumber(data.highestWave),
        soundEnabled: typeof data.soundEnabled === "boolean" ? data.soundEnabled : defaults.soundEnabled,
      };
    } catch (error) {
      console.warn("Could not load saved game data; using defaults.", error);
      return { ...defaults };
    }
  }

  save(data: SavedData): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (error) {
      console.warn("Could not save game data.", error);
    }
  }

  private validNumber(value: unknown): number {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
  }
}
