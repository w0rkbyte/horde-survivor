import { describe, expect, it } from "vitest";
import { applyUpgrade, chooseUpgrades } from "../src/game/systems/upgrades";
import type { PlayerStats } from "../src/game/types/gameTypes";

function createStats(): PlayerStats {
  return {
    maxHealth: 100,
    damage: 22,
    attackInterval: 360,
    moveSpeed: 265,
    criticalChance: 0.05,
    armor: 0,
    projectileCount: 1,
    xpMultiplier: 1,
    meleeRange: 118,
    chainTargets: 4,
    chainRange: 420,
    chainJumpRange: 235,
  };
}

describe("upgrade progression", () => {
  it("offers three distinct choices", () => {
    const choices = chooseUpgrades(() => 0.5);

    expect(choices).toHaveLength(3);
    expect(new Set(choices).size).toBe(3);
  });

  it("stacks upgrades while respecting combat stat caps", () => {
    const stats = createStats();

    for (let count = 0; count < 20; count += 1) {
      applyUpgrade("critical", stats);
      applyUpgrade("armor", stats);
      applyUpgrade("projectiles", stats);
      applyUpgrade("attackSpeed", stats);
    }

    expect(stats.criticalChance).toBe(0.75);
    expect(stats.armor).toBe(0.65);
    expect(stats.projectileCount).toBe(8);
    expect(stats.attackInterval).toBe(120);
  });

  it("only offers attacks supported by the selected class", () => {
    const rollsFor = (playerClass: "vanguard" | "ranger" | "mage") =>
      Array.from({ length: 32 }, (_, seed) => {
        let state = seed + 1;
        return chooseUpgrades(() => {
          state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
          return state / 4294967296;
        }, playerClass);
      }).flat();
    const vanguardChoices = rollsFor("vanguard");
    const mageChoices = rollsFor("mage");
    const rangerChoices = rollsFor("ranger");

    expect(vanguardChoices).not.toContain("projectiles");
    expect(vanguardChoices).toContain("meleeRange");
    expect(mageChoices).not.toContain("projectiles");
    expect(mageChoices).toContain("chainTargets");
    expect(mageChoices).toContain("chainRange");
    expect(rangerChoices).toContain("projectiles");
    expect(rangerChoices).not.toContain("chainTargets");
    expect(rangerChoices).not.toContain("chainRange");
  });
});
