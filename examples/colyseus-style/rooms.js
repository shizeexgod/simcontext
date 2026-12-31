// Explicit room registry for a Colyseus-style example.
// In a real Colyseus app this would come from your room definitions,
// not from a filesystem scan by the MCP process.

export const rooms = [
  {
    id: 'lobby',
    kind: 'service',
    version: '1.0.0',
    dependencies: [],
    description: 'Lobby room: matchmaking and room list.',
  },
  {
    id: 'auth',
    kind: 'service',
    version: '1.1.0',
    dependencies: [],
    description: 'Auth helper used before joining a game room.',
  },
  {
    id: 'game',
    kind: 'server-script',
    version: '1.2.0',
    dependencies: ['lobby', 'auth'],
    description: 'Authoritative game room. Depends on lobby assignment and auth.',
  },
  {
    id: 'state',
    kind: 'shared',
    version: '1.0.1',
    dependencies: ['game'],
    description: 'Schema-based room state shared with clients.',
  },
  {
    id: 'client',
    kind: 'client-ui',
    version: '1.0.0',
    dependencies: ['state'],
    description: 'Client that renders room state.',
  },
];

export const documentation = [
  {
    id: 'lobby',
    language: 'en',
    title: 'Lobby room',
    excerpt: 'Players enter the lobby first. The lobby assigns them to a game room.',
  },
  {
    id: 'game',
    language: 'en',
    title: 'Game room',
    excerpt: 'Game room requires lobby and auth. State is defined in the schema and replicated.',
  },
  {
    id: 'state',
    language: 'en',
    title: 'State schema',
    excerpt: 'State depends on the game room. Clients receive patches, they do not own the state.',
  },
];

export const projectMeta = {
  id: 'colyseus-rooms',
  name: 'Colyseus-style rooms example',
  sdkVersion: 'example-1.0',
  example: true,
};
