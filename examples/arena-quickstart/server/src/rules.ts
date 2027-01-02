// Authored demo: server-side policy, not connected to the Godot scene at runtime.
export interface SpawnRules {
  maxPlayers: number;
  spawnSlots: number;
}

export function chooseSpawnLimit(rules: SpawnRules): number {
  return Math.max(0, Math.min(rules.maxPlayers, rules.spawnSlots));
}
