#!/usr/bin/env node
/**
 * Explicit Godot-style exporter example.
 *
 * In a real Godot project you would generate this list from your own
 * resource registry, ProjectSettings, or a reviewed addon — not by
 * recursively scanning the filesystem from the MCP process.
 *
 * This script only emits the explicit list defined below.
 */
import { writeFileSync } from 'node:fs';

const resources = [
  {
    id: 'core',
    kind: 'shared',
    version: '1.0.0',
    dependencies: [],
    description: 'Autoload: player id, tick, and shared signals.',
  },
  {
    id: 'player',
    kind: 'client-ui',
    version: '1.1.0',
    dependencies: ['core'],
    description: 'Player scene and input handling.',
  },
  {
    id: 'inventory',
    kind: 'server-script',
    version: '1.0.3',
    dependencies: ['core'],
    description: 'Server-authoritative inventory.',
  },
  {
    id: 'quests',
    kind: 'server-script',
    version: '1.2.0',
    dependencies: ['inventory'],
    description: 'Quest progress that consumes inventory items.',
  },
  {
    id: 'hud',
    kind: 'client-ui',
    version: '1.0.1',
    dependencies: ['player', 'quests'],
    description: 'HUD showing health, inventory count, and active quest.',
  },
];

const documentation = [
  {
    id: 'inventory',
    language: 'en',
    title: 'Inventory',
    excerpt: 'Inventory depends on core. Quests depend on inventory. Do not grant items before core is ready.',
  },
  {
    id: 'quests',
    language: 'en',
    title: 'Quests',
    excerpt: 'Quest completion may remove items from inventory. Check the resource graph before reordering.',
  },
  {
    id: 'hud',
    language: 'ru',
    title: 'HUD',
    excerpt: 'HUD зависит от player и quests. Отображает состояние, не изменяет его.',
  },
];

const manifest = {
  manifestVersion: 1,
  project: {
    id: 'godot-rooms',
    name: 'Godot-style multiplayer example',
    sdkVersion: 'example-1.0',
    example: true,
  },
  resources,
  documentation,
  config: {
    name: 'dev',
    tickRate: 20,
    maxPlayers: 8,
    resources: resources.map(r => r.id),
  },
  policy: {
    tickRate: { min: 10, max: 60 },
    maxPlayers: { min: 1, max: 32 },
  },
};

const out = process.argv[2] ?? 'context.json';
writeFileSync(out, JSON.stringify(manifest, null, 2), 'utf8');
console.log(`Wrote ${out} (${resources.length} resources, Godot-style example)`);
