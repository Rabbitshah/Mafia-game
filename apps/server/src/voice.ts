import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { voicePermissions, type Player, type Room, type VoicePermission } from '@mafia/shared';

/** What the voice server says a connected participant may currently do. */
export interface VoiceParticipant {
  identity: string;
  canPublish: boolean;
  canSubscribe: boolean;
}

/**
 * The voice backend. The game server is the only caller. LiveKit is the real implementation;
 * tests use a fake. `code` is the game room code, mapped to a voice room inside the provider.
 */
export interface VoiceProvider {
  /** Public WebSocket URL that clients connect to. Not a secret. */
  url: string;
  issueToken(code: string, player: Pick<Player, 'id' | 'name'>, permission: VoicePermission): Promise<string>;
  listParticipants(code: string): Promise<VoiceParticipant[]>;
  setPermission(code: string, identity: string, permission: VoicePermission): Promise<void>;
  removeParticipant(code: string, identity: string): Promise<void>;
  closeRoom(code: string): Promise<void>;
}

/** Tokens only need to live long enough to connect. Short, so a leftover token is useless soon. */
const TOKEN_TTL = '2m';

const isNotFound = (err: unknown): boolean => {
  const e = err as { status?: number; code?: string } | null;
  return e?.status === 404 || e?.code === 'not_found';
};

/** Treat "already gone" as success. */
async function ignoreNotFound(fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    if (!isNotFound(err)) throw err;
  }
}

export interface LivekitConfig {
  /** wss://your-project.livekit.cloud */
  url: string;
  apiKey: string;
  apiSecret: string;
}

export function createLivekitProvider(cfg: LivekitConfig): VoiceProvider {
  const roomName = (code: string) => `mafia-${code}`;
  // The admin API speaks HTTP(S) on the same host as the WebSocket URL.
  const api = new RoomServiceClient(cfg.url.replace(/^ws/, 'http'), cfg.apiKey, cfg.apiSecret);
  // Permissions are replaced as a whole, so always send every field. Audio only, never data.
  const grant = (p: VoicePermission) => ({
    canPublish: p.canPublish,
    canSubscribe: p.canSubscribe,
    canPublishData: false,
    canPublishSources: p.canPublish ? [TrackSource.MICROPHONE] : [],
  });

  return {
    url: cfg.url,
    async issueToken(code, player, permission) {
      const token = new AccessToken(cfg.apiKey, cfg.apiSecret, { identity: player.id, name: player.name, ttl: TOKEN_TTL });
      token.addGrant({ room: roomName(code), roomJoin: true, canUpdateOwnMetadata: false, ...grant(permission) });
      return token.toJwt();
    },
    async listParticipants(code) {
      try {
        const list = await api.listParticipants(roomName(code));
        return list.map((p) => ({
          identity: p.identity,
          canPublish: p.permission?.canPublish ?? false,
          canSubscribe: p.permission?.canSubscribe ?? false,
        }));
      } catch (err) {
        if (isNotFound(err)) return []; // nobody has joined yet
        throw err;
      }
    },
    async setPermission(code, identity, permission) {
      await api.updateParticipant(roomName(code), identity, { permission: grant(permission) });
    },
    removeParticipant: (code, identity) => ignoreNotFound(() => api.removeParticipant(roomName(code), identity)),
    closeRoom: (code) => ignoreNotFound(() => api.deleteRoom(roomName(code))),
  };
}

/** Voice is optional: without all three variables the game runs and the host sees "not set up". */
export function voiceFromEnv(env: NodeJS.ProcessEnv): VoiceProvider | undefined {
  const url = env.LIVEKIT_URL?.trim();
  const apiKey = env.LIVEKIT_API_KEY?.trim();
  const apiSecret = env.LIVEKIT_API_SECRET?.trim();
  if (!url || !apiKey || !apiSecret) return undefined;
  if (!/^wss?:\/\//.test(url)) {
    console.error('LIVEKIT_URL must start with wss:// (or ws:// for a local server). Voice is disabled.');
    return undefined;
  }
  return createLivekitProvider({ url, apiKey, apiSecret });
}

/**
 * Keeps the voice server in step with the game. The game state is the single source of truth:
 * whoever is in a voice room gets exactly the permissions `voicePermissions` says, and anyone who
 * should not be there is removed. It runs on every state change and on a timer, and it reads the
 * live participant list instead of remembering what it did, so a missed call fixes itself.
 */
export class VoiceCoordinator {
  /** Rooms where someone asked for a token, so a voice room may exist. */
  private readonly active = new Set<string>();
  private readonly inflight = new Map<string, Promise<void>>();
  private readonly dirty = new Set<string>();

  constructor(
    readonly provider: VoiceProvider | undefined,
    private readonly getRoom: (code: string) => Room | undefined,
  ) {}

  get available(): boolean {
    return this.provider !== undefined;
  }

  markActive(code: string): void {
    this.active.add(code);
  }

  isActive(code: string): boolean {
    return this.active.has(code);
  }

  /** Re-check a room soon. Calls that arrive while a check is running are merged into one rerun. */
  request(code: string): Promise<void> {
    if (!this.provider || !this.active.has(code)) return Promise.resolve();
    const running = this.inflight.get(code);
    if (running) {
      this.dirty.add(code);
      return running;
    }
    const run = (async () => {
      do {
        this.dirty.delete(code);
        try {
          await this.enforce(code);
        } catch (err) {
          console.error('voice enforce failed', (err as Error).message); // never log tokens or payloads
        }
      } while (this.dirty.has(code));
      this.inflight.delete(code);
    })();
    this.inflight.set(code, run);
    return run;
  }

  /** Timer hook: re-check every room that may have voice participants. */
  tick(): void {
    for (const code of [...this.active]) void this.request(code);
  }

  private async enforce(code: string): Promise<void> {
    const provider = this.provider;
    if (!provider) return;
    const room = this.getRoom(code);
    if (!room || !room.settings.voice) {
      // Room is gone or the host switched voice off: disconnect everyone.
      this.active.delete(code);
      await provider.closeRoom(code);
      return;
    }
    for (const p of await provider.listParticipants(code)) {
      const want = voicePermissions(room, p.identity);
      if (!want) {
        await provider.removeParticipant(code, p.identity);
        continue;
      }
      if (p.canPublish === want.canPublish && p.canSubscribe === want.canSubscribe) continue;
      try {
        await provider.setPermission(code, p.identity, want);
      } catch {
        // Fail closed: if we cannot change what they may do, they must not stay.
        await provider.removeParticipant(code, p.identity);
      }
    }
  }
}
