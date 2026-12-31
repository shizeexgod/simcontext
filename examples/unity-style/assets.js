// Explicit ScriptableObject / prefab registry for a Unity-style example.
// A real Unity exporter would read a reviewed list or an Editor script output,
// not walk Assets/ from the MCP process.

export const assets = [
  {
    id: 'game-config',
    kind: 'configuration',
    version: '1.0.0',
    dependencies: [],
    description: 'ScriptableObject: tick rate, max players, scene list.',
  },
  {
    id: 'player-prefab',
    kind: 'asset',
    version: '1.1.0',
    dependencies: ['game-config'],
    description: 'Player prefab. Depends on game config for spawn rules.',
  },
  {
    id: 'inventory-so',
    kind: 'shared',
    version: '1.0.2',
    dependencies: ['game-config'],
    description: 'Inventory ScriptableObject definitions.',
  },
  {
    id: 'quest-system',
    kind: 'server-script',
    version: '1.2.0',
    dependencies: ['inventory-so'],
    description: 'Quest logic that consumes inventory definitions.',
  },
  {
    id: 'hud',
    kind: 'client-ui',
    version: '1.0.1',
    dependencies: ['player-prefab', 'quest-system'],
    description: 'HUD canvas bound to player and quest state.',
  },
];

export const documentation = [
  {
    id: 'game-config',
    language: 'en',
    title: 'Game config',
    excerpt: 'Game config is the root. Player prefab and inventory definitions depend on it.',
  },
  {
    id: 'quest-system',
    language: 'en',
    title: 'Quest system',
    excerpt: 'Quests depend on inventory ScriptableObjects. Do not reorder without checking the graph.',
  },
  {
    id: 'hud',
    language: 'en',
    title: 'HUD',
    excerpt: 'HUD depends on the player prefab and the quest system.',
  },
];

export const projectMeta = {
  id: 'unity-sample',
  name: 'Unity-style ScriptableObject example',
  sdkVersion: 'example-1.0',
  example: true,
};
