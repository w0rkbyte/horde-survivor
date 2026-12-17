import type { EnemyType, PlayerClass, UpgradeId } from "../types/gameTypes";

export const gamePalette = {
  background: 0x111218,
  stone: 0x292630,
  magic: 0x66536e,
  arcane: 0x438dab,
  blood: 0xa63e46,
  gold: 0xc69b61,
  ink: 0x17171e,
} as const;

export const gameBalance = {
  combat: {
    knockbackSpeed: 260,
    criticalKnockbackSpeed: 420,
    knockbackDurationMs: 180,
    criticalKnockbackDurationMs: 260,
    hitFlashDurationMs: 120,
    criticalHitFlashDurationMs: 190,
    hitParticles: 8,
    criticalHitParticles: 16,
  },
  player: {
    health: 100,
    speed: 265,
    damage: 22,
    attackInterval: 360,
    projectileSpeed: 620,
    projectileLifetime: 1300,
    projectileRadius: 5,
    dashSpeed: 720,
    dashDuration: 170,
    dashCooldown: 1400,
    invulnerabilityMs: 850,
    pickupRadius: 360,
    meleeAngleRadians: 1.2,
    classes: {
      vanguard: { health: 125, speed: 245, damage: 40, attackInterval: 560, meleeRange: 118, projectileCount: 1, chainTargets: 0, chainRange: 0, chainJumpRange: 0 },
      ranger: { health: 100, speed: 265, damage: 22, attackInterval: 360, meleeRange: 0, projectileCount: 3, chainTargets: 0, chainRange: 0, chainJumpRange: 0 },
      mage: { health: 90, speed: 250, damage: 26, attackInterval: 560, meleeRange: 0, projectileCount: 0, chainTargets: 4, chainRange: 420, chainJumpRange: 235 },
    } satisfies Record<PlayerClass, {
      health: number;
      speed: number;
      damage: number;
      attackInterval: number;
      meleeRange: number;
      projectileCount: number;
      chainTargets: number;
      chainRange: number;
      chainJumpRange: number;
    }>,
  },
  waves: {
    durationMs: 24000,
    initialSpawnMs: 1150,
    minimumSpawnMs: 220,
    spawnReductionPerWave: 58,
    maxEnemies: 200,
    safeSpawnDistance: 520,
    healthPerWave: 0.13,
    damagePerWave: 0.09,
    speedPerWave: 0.012,
  },
  pickups: {
    heartSpawnIntervalMs: 30000,
    heartLifetimeMs: 30000,
    maxHearts: 2,
    heartHealingFraction: 0.25,
    heartMinSpawnDistance: 260,
    heartMaxSpawnDistance: 520,
  },
  enemies: {
    zombie: { health: 52, speed: 66, damage: 9, range: 34, cooldown: 1050, reward: 8, radius: 16, color: 0x718766 },
    runner: { health: 25, speed: 142, damage: 6, range: 30, cooldown: 800, reward: 7, radius: 12, color: 0xc69b61 },
    brute: { health: 165, speed: 48, damage: 22, range: 42, cooldown: 1450, reward: 18, radius: 24, color: 0xa63e46 },
    spitter: { health: 42, speed: 72, damage: 12, range: 320, cooldown: 1750, reward: 12, radius: 15, color: 0x438dab },
    elite: { health: 280, speed: 84, damage: 24, range: 42, cooldown: 1050, reward: 50, radius: 27, color: 0x66536e },
    boss: { health: 1800, speed: 54, damage: 38, range: 54, cooldown: 900, reward: 180, radius: 48, color: 0xa63e46 },
  } satisfies Record<EnemyType, {
    health: number;
    speed: number;
    damage: number;
    range: number;
    cooldown: number;
    reward: number;
    radius: number;
    color: number;
  }>,
  upgrades: {
    health: { label: "Vitality", description: "+25 max health and restore 25 health", value: 25 },
    damage: { label: "Arcane Force", description: "+20% attack damage", value: 0.2 },
    attackSpeed: { label: "Swift Casting", description: "Attack 15% faster", value: 0.15 },
    moveSpeed: { label: "Fleet Footed", description: "+10% movement speed", value: 0.1 },
    critical: { label: "Keen Eye", description: "+8% critical hit chance", value: 0.08 },
    armor: { label: "Iron Skin", description: "Take 10% less damage", value: 0.1 },
    projectiles: { label: "Multi-shot", description: "+1 projectile per attack", value: 1 },
    xpGain: { label: "Quick Study", description: "+20% experience gained", value: 0.2 },
    meleeRange: { label: "Long Reach", description: "+15% melee attack range", value: 0.15 },
    chainTargets: { label: "Forked Current", description: "+1 chain lightning target", value: 1 },
    chainRange: { label: "Arc Conductor", description: "+15% chain lightning range", value: 0.15 },
  } satisfies Record<UpgradeId, { label: string; description: string; value: number }>,
} as const;

export const arenaConfig = {
  width: 2400,
  height: 1600,
  gridSize: 80,
  playerRadius: 18,
} as const;
