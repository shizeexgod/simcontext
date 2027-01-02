import { chooseSpawnLimit, type SpawnRules } from './rules';

export function createSpawnController(rules: SpawnRules) {
  const limit = chooseSpawnLimit(rules);
  const players = new Set<string>();
  return {
    tryJoin(playerId: string): boolean {
      if (players.has(playerId)) return true;
      if (players.size >= limit) return false;
      players.add(playerId);
      return true;
    },
    leave(playerId: string): void {
      players.delete(playerId);
    }
  };
}
