import { gameBalance } from "../config/balance";
import type { PlayerClass, PlayerStats, UpgradeId } from "../types/gameTypes";

const upgradeIds = Object.keys(gameBalance.upgrades) as UpgradeId[];

export function chooseUpgrades(random: () => number = Math.random, playerClass: PlayerClass = "ranger"): UpgradeId[] {
  const choices = upgradeIds.filter((id) => {
    if (playerClass === "vanguard") return id !== "projectiles" && id !== "chainTargets" && id !== "chainRange";
    if (playerClass === "mage") return id !== "projectiles" && id !== "meleeRange";
    return id !== "meleeRange" && id !== "chainTargets" && id !== "chainRange";
  });
  for (let index = choices.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [choices[index], choices[swapIndex]] = [choices[swapIndex], choices[index]];
  }
  return choices.slice(0, 3);
}

export function applyUpgrade(id: UpgradeId, stats: PlayerStats): void {
  const upgrade = gameBalance.upgrades[id];
  switch (id) {
    case "health":
      stats.maxHealth += upgrade.value;
      break;
    case "damage":
      stats.damage *= 1 + upgrade.value;
      break;
    case "attackSpeed":
      stats.attackInterval = Math.max(120, stats.attackInterval * (1 - upgrade.value));
      break;
    case "moveSpeed":
      stats.moveSpeed = Math.min(450, stats.moveSpeed * (1 + upgrade.value));
      break;
    case "critical":
      stats.criticalChance = Math.min(0.75, stats.criticalChance + upgrade.value);
      break;
    case "armor":
      stats.armor = Math.min(0.65, stats.armor + upgrade.value);
      break;
    case "projectiles":
      stats.projectileCount = Math.min(8, stats.projectileCount + upgrade.value);
      break;
    case "xpGain":
      stats.xpMultiplier = Math.min(5, stats.xpMultiplier * (1 + upgrade.value));
      break;
    case "meleeRange":
      stats.meleeRange = Math.min(260, stats.meleeRange * (1 + upgrade.value));
      break;
    case "chainTargets":
      stats.chainTargets = Math.min(8, stats.chainTargets + upgrade.value);
      break;
    case "chainRange":
      stats.chainRange = Math.min(800, stats.chainRange * (1 + upgrade.value));
      break;
  }
}
