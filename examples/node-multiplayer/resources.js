// Example resource registry for a small Node multiplayer server.
// In a real project this would come from your actual module loader or config.

export const resources = [
  {
    id: 'core',
    kind: 'shared',
    version: '1.0.0',
    dependencies: [],
    description: 'Shared types, player id, and tick clock.',
  },
  {
    id: 'auth',
    kind: 'service',
    version: '1.1.0',
    dependencies: ['core'],
    description: 'Session tokens and basic identity. No real credentials in this example.',
  },
  {
    id: 'rooms',
    kind: 'server-script',
    version: '1.0.2',
    dependencies: ['core', 'auth'],
    description: 'Room creation, join, and leave.',
  },
  {
    id: 'state',
    kind: 'server-script',
    version: '1.2.0',
    dependencies: ['rooms'],
    description: 'Authoritative room state and replication hints.',
  },
  {
    id: 'client',
    kind: 'client-ui',
    version: '1.0.0',
    dependencies: ['state'],
    description: 'Minimal client that displays room members.',
  },
];

export const documentation = [
  {
    id: 'rooms',
    language: 'en',
    title: 'Rooms',
    excerpt: 'Rooms depend on core and auth. Create a room only after the player is authenticated.',
  },
  {
    id: 'state',
    language: 'en',
    title: 'State',
    excerpt: 'State is authoritative on the server. Clients receive snapshots.',
  },
];

export const projectMeta = {
  id: 'node-rooms',
  name: 'Node multiplayer rooms example',
  sdkVersion: 'example-1.0',
  example: true,
};
