import { describe, expect, it } from 'vitest';
import {
  addPlayer,
  createRoom,
  getStateFor,
  setVoice,
  startGame,
  voicePermissions,
  type Phase,
  type Rng,
  type Room,
} from './index';

const rng: Rng = () => 0.3;
const T0 = 1_000_000;

function lobby(n = 5): Room {
  let room = createRoom('ABC234', { id: 'p0', name: 'P0', tokenHash: 'h', socketId: 's0' }, T0);
  for (let i = 1; i < n; i++) {
    const r = addPlayer(room, { id: `p${i}`, name: `P${i}`, tokenHash: 'h', socketId: `s${i}` }, T0);
    if (!r.ok) throw new Error(r.error);
    room = r.value;
  }
  return room;
}

const withVoice = (room: Room): Room => {
  const r = setVoice(room, 'p0', true, T0);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const inPhase = (room: Room, phase: Phase): Room => ({ ...room, phase });
const kill = (room: Room, id: string): Room => {
  const players = new Map(room.players);
  players.set(id, { ...players.get(id)!, alive: false });
  return { ...room, players };
};

describe('host voice switch', () => {
  it('is off by default and only the host can change it, in any phase', () => {
    const room = lobby();
    expect(room.settings.voice).toBe(false);
    expect(setVoice(room, 'p1', true, T0)).toEqual({ ok: false, error: 'NOT_HOST' });
    expect(setVoice(room, 'p0', 'yes', T0)).toEqual({ ok: false, error: 'BAD_SETTINGS' });

    const started = startGame(room, 'p0', rng, T0);
    if (!started.ok) throw new Error(started.error);
    const on = setVoice(inPhase(started.value, 'DISCUSSION'), 'p0', true, T0);
    expect(on.ok && on.value.settings.voice).toBe(true);
    const off = setVoice(on.ok ? on.value : room, 'p0', false, T0);
    expect(off.ok && off.value.settings.voice).toBe(false);
  });
});

describe('voicePermissions', () => {
  it('gives nothing when voice is off or the player is not in the room', () => {
    expect(voicePermissions(lobby(), 'p0')).toBeNull();
    expect(voicePermissions(withVoice(lobby()), 'ghost')).toBeNull();
  });

  it('lets everyone speak in the lobby and listen always', () => {
    const room = withVoice(lobby());
    expect(voicePermissions(room, 'p1')).toEqual({ canPublish: true, canSubscribe: true });
  });

  it.each(['ROLE_REVEAL', 'NIGHT'] as Phase[])('mutes everyone during %s but still lets them listen', (phase) => {
    const room = inPhase(withVoice(lobby()), phase);
    for (const id of ['p0', 'p1', 'p4']) expect(voicePermissions(room, id)).toEqual({ canPublish: false, canSubscribe: true });
  });

  it.each(['MORNING', 'DISCUSSION', 'VOTING', 'RUNOFF', 'ELIMINATION'] as Phase[])(
    'lets living players speak during %s and mutes dead ones',
    (phase) => {
      const room = kill(inPhase(withVoice(lobby()), phase), 'p2');
      expect(voicePermissions(room, 'p1')).toEqual({ canPublish: true, canSubscribe: true });
      expect(voicePermissions(room, 'p2')).toEqual({ canPublish: false, canSubscribe: true });
    },
  );

  it('lets everyone, dead or alive, speak after the game ends', () => {
    const room = kill(inPhase(withVoice(lobby()), 'GAME_OVER'), 'p2');
    expect(voicePermissions(room, 'p2')).toEqual({ canPublish: true, canSubscribe: true });
  });

  it('never depends on the role: same answer for every living player at every phase', () => {
    const started = startGame(withVoice(lobby(7)), 'p0', rng, T0);
    if (!started.ok) throw new Error(started.error);
    for (const phase of ['NIGHT', 'DISCUSSION', 'VOTING'] as Phase[]) {
      const room = inPhase(started.value, phase);
      const answers = new Set([...room.players.keys()].map((id) => JSON.stringify(voicePermissions(room, id))));
      expect(answers.size).toBe(1);
    }
  });
});

describe('voice in the player view', () => {
  it('reports unavailable when the server has no voice provider, even if the host switched it on', () => {
    const view = getStateFor(withVoice(lobby()), 'p1', { voiceAvailable: false })!;
    expect(view.voice).toEqual({ available: false, enabled: false, canSpeak: false });
  });

  it('reports enabled and canSpeak from the same rule the voice server uses', () => {
    const day = inPhase(withVoice(lobby()), 'DISCUSSION');
    expect(getStateFor(day, 'p1', { voiceAvailable: true })!.voice).toEqual({ available: true, enabled: true, canSpeak: true });
    expect(getStateFor(inPhase(day, 'NIGHT'), 'p1', { voiceAvailable: true })!.voice.canSpeak).toBe(false);
    expect(getStateFor(kill(day, 'p1'), 'p1', { voiceAvailable: true })!.voice.canSpeak).toBe(false);
  });

  it('shows voice off when available but the host has not switched it on', () => {
    expect(getStateFor(lobby(), 'p1', { voiceAvailable: true })!.voice).toEqual({ available: true, enabled: false, canSpeak: false });
  });
});
