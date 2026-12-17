export function getHealthAfterRestore(currentHealth: number, maxHealth: number, amount: number): number {
  if (!Number.isFinite(currentHealth) || !Number.isFinite(maxHealth) || !Number.isFinite(amount)
    || maxHealth < 0 || amount < 0) {
    throw new RangeError("Health restoration values must be finite and non-negative.");
  }
  return Math.min(maxHealth, currentHealth + amount);
}
