export interface ProgressionState {
  level: number;
  xp: number;
  xpToNext: number;
}

export function awardExperience(state: ProgressionState, amount: number, multiplier: number): number {
  state.xp += Math.max(0, amount * multiplier);
  let levelsGained = 0;
  while (state.xp >= state.xpToNext) {
    state.xp -= state.xpToNext;
    state.level += 1;
    levelsGained += 1;
    state.xpToNext = Math.floor(state.xpToNext * 1.24 + 12);
  }
  return levelsGained;
}
