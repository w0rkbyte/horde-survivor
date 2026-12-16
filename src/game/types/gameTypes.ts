export type EnemyType = "zombie" | "runner" | "brute" | "spitter" | "elite" | "boss";
export type PlayerClass = "vanguard" | "ranger" | "mage";

export type UpgradeId =
  | "health"
  | "damage"
  | "attackSpeed"
  | "moveSpeed"
  | "critical"
  | "armor"
  | "projectiles"
  | "xpGain"
  | "meleeRange"
  | "chainTargets"
  | "chainRange";

export interface PlayerStats {
  maxHealth: number;
  damage: number;
  attackInterval: number;
  moveSpeed: number;
  criticalChance: number;
  armor: number;
  projectileCount: number;
  xpMultiplier: number;
  meleeRange: number;
  chainTargets: number;
  chainRange: number;
  chainJumpRange: number;
}

export interface SavedData {
  bestSurvivalSeconds: number;
  highestWave: number;
  soundEnabled: boolean;
}
