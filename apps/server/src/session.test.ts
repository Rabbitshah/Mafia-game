import { io as connect, type Socket } from 'socket.io-client';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Creds } from '@mafia/shared';
import { createGameServer } from './server';

const TTL = 400;
let server: ReturnType<typeof createGameServer>;
let url: string;
const sockets: Socket[] = [];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface TC {
  socket: Socket;
  creds: Creds;
  closed: () => boolean;
  emit: (e: string, p?: unknown) => Promise<{ ok: boolean; error?: string }>;
}

async function open(): Promise<Omit<TC, 'creds'>> {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  sockets.push(socket);
  let closed = false;
  socket.on('room:closed', () => (closed = true));
  await new Promise<void>((r) => socket.on('connect', () => r()));
  return { socket, closed: () => closed, emit: (e, p) => new Promise((res) => socket.emit(e, p, res)) };
}

async function mk(code?: string, name = 'P0'): Promise<TC> {
  const c = await open();
  const r = await c.emit(code ? 'room:join' : 'room:create', code ? { code, name } : { name });
  return { ...c, creds: r as unknown as Creds };
}

async function lobby(n: number): Promise<TC[]> {
  const host = await mk();
  const all = [host];
  for (let i = 1; i < n; i++) all.push(await mk(host.creds.code, `P${i}`));
  return all;
}

beforeEach(async () => {
  server = createGameServer({
    clientOrigin: 'http://localhost:5173',
    minPlayers: 5,
    lobbyGraceMs: 60_000, // keep lobby seats so only the rejoin window is under test
    rejoinTtlMs: TTL,
    sweepEveryMs: 50,
  });
  await new Promise<void>((r) => server.httpServer.listen(0, r));
  url = `http://localhost:${(server.httpServer.address() as AddressInfo).port}`;
});
afterEach(async () => {
  for (const s of sockets.splice(0)) s.close();
  await server.close();
  await new Promise((r) => server.httpServer.close(r));
});

describe('rejoin window', () => {
  it('lets a player back in within the window and refuses them after it', async () => {
    const ps = await lobby(5);
    const target = ps[3]!;
    target.socket.close();
    await wait(100);
    const early = await open();
    expect((await early.emit('room:rejoin', target.creds)).ok).toBe(true);
    early.socket.close();

    await wait(TTL + 150);
    const late = await open();
    // Same answer as a wrong token, so the reply does not reveal that the seat exists.
    expect(await late.emit('room:rejoin', target.creds)).toEqual({ ok: false, error: 'REJOIN_FAILED' });
    // Everyone else is online, so the room stays open.
    expect(server.rooms.has(ps[0]!.creds.code)).toBe(true);
  });

  it('never expires a player who is connected', async () => {
    const ps = await lobby(5);
    await wait(TTL + 150);
    const other = await open();
    expect((await other.emit('room:rejoin', ps[2]!.creds)).ok).toBe(true);
  });

  it('keeps the first drop time, so a quick reconnect resets the window', async () => {
    const ps = await lobby(5);
    const target = ps[1]!;
    for (let i = 0; i < 3; i++) {
      target.socket.close();
      await wait(TTL / 2);
      const c = await open();
      expect((await c.emit('room:rejoin', target.creds)).ok).toBe(true);
      sockets.push(c.socket);
      target.socket = c.socket;
    }
  });
});

describe('closing a room', () => {
  it('closes a room nobody has been in for the window, which voids every token', async () => {
    const ps = await lobby(5);
    const { code } = ps[0]!.creds;
    for (const p of ps) p.socket.close();
    await wait(TTL + 300);
    expect(server.rooms.has(code)).toBe(false);
    const c = await open();
    for (const p of ps) expect(await c.emit('room:rejoin', p.creds)).toEqual({ ok: false, error: 'REJOIN_FAILED' });
  });

  it('keeps a room open while one player is still online', async () => {
    const ps = await lobby(5);
    for (const p of ps.slice(1)) p.socket.close();
    await wait(TTL + 300);
    expect(server.rooms.has(ps[0]!.creds.code)).toBe(true);
  });

  it('lets the host close the room: everyone is told, tokens stop working, nobody else may close it', async () => {
    const ps = await lobby(5);
    expect(await ps[1]!.emit('host:close')).toEqual({ ok: false, error: 'NOT_HOST' });
    expect(server.rooms.size).toBe(1);

    expect((await ps[0]!.emit('host:close')).ok).toBe(true);
    await wait(100);
    expect(server.rooms.size).toBe(0);
    for (const p of ps.slice(1)) expect(p.closed()).toBe(true);

    const c = await open();
    for (const p of ps) expect((await c.emit('room:rejoin', p.creds)).error).toBe('REJOIN_FAILED');
  });

  it('frees a player connection after the room closed so they can create or join again', async () => {
    const ps = await lobby(5);
    await ps[0]!.emit('host:close');
    await wait(100);
    const p = ps[2]!;
    expect((await p.emit('room:create', { name: 'again' })).error).toBe('ALREADY_IN_ROOM');
    expect((await p.emit('room:leave')).ok).toBe(true);
    expect((await p.emit('room:create', { name: 'again' })).ok).toBe(true);
  });
});
