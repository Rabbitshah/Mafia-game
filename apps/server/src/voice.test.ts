import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import type { Creds, PlayerView, VoicePermission } from '@mafia/shared';
import { createGameServer } from './server';
import { createLivekitProvider, type VoiceParticipant, type VoiceProvider } from './voice';

/** In-memory stand-in for LiveKit that records what the game server asked it to do. */
class FakeVoice implements VoiceProvider {
  url = 'wss://fake.livekit.test';
  issued: { code: string; identity: string; permission: VoicePermission }[] = [];
  rooms = new Map<string, Map<string, VoicePermission>>();
  closed: string[] = [];
  removed: string[] = [];
  failSetPermission = false;

  async issueToken(code: string, player: { id: string; name: string }, permission: VoicePermission) {
    this.issued.push({ code, identity: player.id, permission });
    return `token-for-${player.id}`;
  }
  /** Pretend a client connected with the permission baked into its token. */
  join(code: string, identity: string, permission: VoicePermission) {
    if (!this.rooms.has(code)) this.rooms.set(code, new Map());
    this.rooms.get(code)!.set(identity, permission);
  }
  async listParticipants(code: string): Promise<VoiceParticipant[]> {
    return [...(this.rooms.get(code) ?? [])].map(([identity, p]) => ({ identity, ...p }));
  }
  async setPermission(code: string, identity: string, permission: VoicePermission) {
    if (this.failSetPermission) throw new Error('voice server unreachable');
    this.rooms.get(code)?.set(identity, permission);
  }
  async removeParticipant(code: string, identity: string) {
    this.rooms.get(code)?.delete(identity);
    this.removed.push(identity);
  }
  async closeRoom(code: string) {
    this.rooms.delete(code);
    this.closed.push(code);
  }
  perm(code: string, identity: string) {
    return this.rooms.get(code)?.get(identity);
  }
}

interface TestClient {
  socket: Socket;
  last: () => PlayerView | undefined;
  emit: <T = Record<string, unknown>>(event: string, payload?: unknown) => Promise<{ ok: boolean; error?: string } & T>;
}

let server: ReturnType<typeof createGameServer> | undefined;
let sockets: Socket[] = [];

afterEach(async () => {
  for (const s of sockets) s.close();
  sockets = [];
  if (server) {
    await server.close();
    await new Promise((resolve) => server!.httpServer.close(resolve));
    server = undefined;
  }
});

async function boot(voice?: VoiceProvider) {
  server = createGameServer({ clientOrigin: 'http://localhost:5173', minPlayers: 5, voice });
  await new Promise<void>((resolve) => server!.httpServer.listen(0, resolve));
  const url = `http://localhost:${(server.httpServer.address() as AddressInfo).port}`;

  async function client(): Promise<TestClient> {
    const socket = connect(url, { transports: ['websocket'], forceNew: true });
    sockets.push(socket);
    let last: PlayerView | undefined;
    socket.on('state:snapshot', (v: PlayerView) => (last = v));
    await new Promise<void>((resolve) => socket.on('connect', () => resolve()));
    return { socket, last: () => last, emit: (event, payload) => new Promise((resolve) => socket.emit(event, payload, resolve)) };
  }

  async function lobby(n = 5) {
    const host = await client();
    const created = await host.emit<Creds>('room:create', { name: 'P0' });
    const players: { c: TestClient; creds: Creds }[] = [{ c: host, creds: created as unknown as Creds }];
    for (let i = 1; i < n; i++) {
      const c = await client();
      const joined = await c.emit<Creds>('room:join', { code: created.code, name: `P${i}` });
      players.push({ c, creds: joined as unknown as Creds });
    }
    return players;
  }

  return { client, lobby, code: (players: { creds: Creds }[]) => players[0]!.creds.code };
}

const settle = () => new Promise((r) => setTimeout(r, 50));
const allowed = { canPublish: true, canSubscribe: true };
const listenOnly = { canPublish: false, canSubscribe: true };

describe('voice when the server has no voice provider', () => {
  it('reports voice as unavailable and refuses every voice event', async () => {
    const { lobby } = await boot();
    const players = await lobby();
    await settle();
    expect(players[0]!.c.last()!.voice).toEqual({ available: false, enabled: false, canSpeak: false });
    expect((await players[0]!.c.emit('host:voice', { enabled: true })).error).toBe('VOICE_UNAVAILABLE');
    expect((await players[1]!.c.emit('voice:token')).error).toBe('VOICE_UNAVAILABLE');
  });
});

describe('host switch and tokens', () => {
  it('is off by default, host-only, and gates tokens', async () => {
    const fake = new FakeVoice();
    const { lobby } = await boot(fake);
    const players = await lobby();
    await settle();
    expect(players[1]!.c.last()!.voice).toEqual({ available: true, enabled: false, canSpeak: false });

    expect((await players[1]!.c.emit('voice:token')).error).toBe('VOICE_OFF');
    expect((await players[1]!.c.emit('host:voice', { enabled: true })).error).toBe('NOT_HOST');
    expect((await players[0]!.c.emit('host:voice', { enabled: 'yes' })).error).toBe('BAD_SETTINGS');
    expect((await players[0]!.c.emit('host:voice', { enabled: true })).ok).toBe(true);
    await settle();
    for (const p of players) expect(p.c.last()!.voice).toEqual({ available: true, enabled: true, canSpeak: true });

    const res = await players[1]!.c.emit<{ url: string; token: string }>('voice:token');
    expect(res).toMatchObject({ ok: true, url: 'wss://fake.livekit.test', token: 'token-for-' + players[1]!.creds.playerId });
    expect(fake.issued).toEqual([{ code: players[0]!.creds.code, identity: players[1]!.creds.playerId, permission: allowed }]);
  });

  it('refuses a token to a socket that is not in a room, and rate limits per player', async () => {
    const fake = new FakeVoice();
    const { lobby, client } = await boot(fake);
    const players = await lobby();
    await players[0]!.c.emit('host:voice', { enabled: true });
    const stranger = await client();
    expect((await stranger.emit('voice:token')).error).toBe('NOT_IN_ROOM');

    const results = [];
    for (let i = 0; i < 8; i++) results.push((await players[1]!.c.emit('voice:token')).error ?? 'ok');
    expect(results.filter((r) => r === 'ok')).toHaveLength(6);
    expect(results.filter((r) => r === 'RATE_LIMIT')).toHaveLength(2);
  });

  it('gives the token the permission for the current phase (muted at night)', async () => {
    const fake = new FakeVoice();
    const { lobby, code } = await boot(fake);
    const players = await lobby();
    await players[0]!.c.emit('host:voice', { enabled: true });
    await players[0]!.c.emit('host:start');
    await settle();
    await players[2]!.c.emit('voice:token'); // ROLE_REVEAL: silent
    expect(fake.issued.at(-1)!.permission).toEqual(listenOnly);
    await players[0]!.c.emit('host:skip'); // NIGHT
    await settle();
    expect(players[0]!.c.last()!.phase).toBe('NIGHT');
    await players[3]!.c.emit('voice:token');
    expect(fake.issued.at(-1)!.permission).toEqual(listenOnly);
    expect(code(players)).toBeTruthy();
  });
});

describe('server-side enforcement', () => {
  it('mutes everyone at night and unmutes them in the day, with no client involved', async () => {
    const fake = new FakeVoice();
    const { lobby, code } = await boot(fake);
    const players = await lobby();
    const room = code(players);
    await players[0]!.c.emit('host:voice', { enabled: true });
    for (const p of players) await p.c.emit('voice:token');
    for (const p of players) fake.join(room, p.creds.playerId, allowed); // everyone connected and speaking

    await players[0]!.c.emit('host:start'); // ROLE_REVEAL
    await server!.voice.request(room);
    for (const p of players) expect(fake.perm(room, p.creds.playerId)).toEqual(listenOnly);

    await players[0]!.c.emit('host:skip'); // NIGHT
    await players[0]!.c.emit('host:skip'); // MORNING
    await players[0]!.c.emit('host:skip'); // DISCUSSION
    await settle();
    expect(players[0]!.c.last()!.phase).toBe('DISCUSSION');
    await server!.voice.request(room);
    for (const p of players) expect(fake.perm(room, p.creds.playerId)).toEqual(allowed);
  });

  it('mutes a player the moment they die but keeps them listening', async () => {
    const fake = new FakeVoice();
    const { lobby, code } = await boot(fake);
    const players = await lobby();
    const room = code(players);
    await players[0]!.c.emit('host:voice', { enabled: true });
    for (const p of players) await p.c.emit('voice:token');
    for (const p of players) fake.join(room, p.creds.playerId, allowed);

    const live = server!.rooms.get(room)!;
    const victim = players[3]!.creds.playerId;
    const dead = new Map(live.players);
    dead.set(victim, { ...dead.get(victim)!, alive: false });
    server!.rooms.set(room, { ...live, phase: 'DISCUSSION', players: dead });
    await server!.voice.request(room);

    expect(fake.perm(room, victim)).toEqual(listenOnly);
    expect(fake.perm(room, players[1]!.creds.playerId)).toEqual(allowed);
  });

  it('removes someone who is in the voice room but not in the game', async () => {
    const fake = new FakeVoice();
    const { lobby, code } = await boot(fake);
    const players = await lobby();
    const room = code(players);
    await players[0]!.c.emit('host:voice', { enabled: true });
    await players[1]!.c.emit('voice:token');
    fake.join(room, 'someone-who-left', allowed);
    await server!.voice.request(room);
    expect(fake.removed).toContain('someone-who-left');
    expect(fake.perm(room, 'someone-who-left')).toBeUndefined();
  });

  it('fails closed: if the permission cannot be changed, the player is removed instead', async () => {
    const fake = new FakeVoice();
    const { lobby, code } = await boot(fake);
    const players = await lobby();
    const room = code(players);
    await players[0]!.c.emit('host:voice', { enabled: true });
    await players[2]!.c.emit('voice:token');
    const id = players[2]!.creds.playerId;
    fake.join(room, id, allowed);
    fake.failSetPermission = true;
    await players[0]!.c.emit('host:start'); // ROLE_REVEAL needs a mute
    await server!.voice.request(room);
    expect(fake.removed).toContain(id);
  });

  it('closes the voice room when the host switches voice off, and refuses new tokens', async () => {
    const fake = new FakeVoice();
    const { lobby, code } = await boot(fake);
    const players = await lobby();
    const room = code(players);
    await players[0]!.c.emit('host:voice', { enabled: true });
    await players[1]!.c.emit('voice:token');
    fake.join(room, players[1]!.creds.playerId, allowed);

    expect((await players[0]!.c.emit('host:voice', { enabled: false })).ok).toBe(true);
    await server!.voice.request(room);
    await settle();
    expect(fake.closed).toContain(room);
    expect(fake.rooms.has(room)).toBe(false);
    expect((await players[1]!.c.emit('voice:token')).error).toBe('VOICE_OFF');
    expect(players[1]!.c.last()!.voice.enabled).toBe(false);
  });

  it('closes the voice room when the game room is deleted', async () => {
    const fake = new FakeVoice();
    const { lobby, code } = await boot(fake);
    const players = await lobby();
    const room = code(players);
    await players[0]!.c.emit('host:voice', { enabled: true });
    await players[1]!.c.emit('voice:token');
    fake.join(room, players[1]!.creds.playerId, allowed);
    server!.rooms.delete(room);
    await server!.voice.request(room);
    expect(fake.closed).toContain(room);
  });
});

describe('the voice view', () => {
  it('only carries three booleans and nothing about roles', async () => {
    const fake = new FakeVoice();
    const { lobby } = await boot(fake);
    const players = await lobby();
    await players[0]!.c.emit('host:voice', { enabled: true });
    await players[0]!.c.emit('host:start');
    await settle();
    for (const p of players) {
      const v = p.c.last()!.voice;
      expect(Object.keys(v).sort()).toEqual(['available', 'canSpeak', 'enabled']);
      expect(Object.values(v).every((x) => typeof x === 'boolean')).toBe(true);
    }
  });
});

describe('LiveKit token', () => {
  const decode = (jwt: string) => JSON.parse(Buffer.from(jwt.split('.')[1]!, 'base64url').toString());
  const provider = createLivekitProvider({ url: 'wss://example.livekit.cloud', apiKey: 'devkey', apiSecret: 'x'.repeat(40) });

  it('is audio-only, no data, short-lived, and bound to the player and room', async () => {
    const t = decode(await provider.issueToken('ABC234', { id: 'player-1', name: 'Ann' }, allowed));
    expect(t.sub).toBe('player-1');
    expect(t.name).toBe('Ann');
    expect(t.iss).toBe('devkey');
    expect(t.video).toMatchObject({ room: 'mafia-ABC234', roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: false });
    expect(t.video.canPublishSources).toHaveLength(1);
    expect(t.exp - t.nbf).toBeLessThanOrEqual(120);
    expect(t.video.roomAdmin).toBeUndefined();
  });

  it('carries canPublish false for a muted player', async () => {
    const t = decode(await provider.issueToken('ABC234', { id: 'player-2', name: 'Bo' }, listenOnly));
    expect(t.video).toMatchObject({ canPublish: false, canSubscribe: true, canPublishData: false });
  });
});
