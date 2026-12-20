# Technical Architecture

## 1. Stack
| Layer | Choice | Why |
|---|---|---|
| Client | React + Vite + TypeScript + Tailwind + Framer Motion | Fast, mobile-first, known stack |
| Realtime server | Node 20 + Express + Socket.IO 4.8 | Rooms, reconnect, authoritative loop |
| Shared | `packages/shared` (types, game engine) | Pure TS, unit-testable, no I/O |
| Voice (v2) | LiveKit Cloud, audio first | Server-controlled permissions, TURN included |
| Tests | Vitest (engine), Playwright later | Engine bugs are the main risk |
| Hosting | Vercel (client), Render free (server) | $0, WebSockets supported on Render |

## 2. Layout
```
mafia-game/
  apps/client/        React app
  apps/server/        Express + Socket.IO + LiveKit token route
  packages/shared/    types, engine, roles config
  docs/
  AGENTS.md
```

## 3. Data flow
```
Phone (React) <--WebSocket--> Socket.IO server <--> In-memory rooms Map
      |                              |
      |                              +--> LiveKit server API (mute, permissions)
      +--WebRTC audio--> LiveKit Cloud
```
- Server is the **only** source of truth. Client sends intents, never state.
- Public events: `io.to(code).emit`. Private: `io.to(playerSocket).emit`. Mafia: `io.to(code:mafia)`.
- Every server push is built by `getStateFor(playerId)`. Never send the full room.

## 4. Phase machine
`LOBBY -> ROLE_REVEAL -> NIGHT -> MORNING -> DISCUSSION -> VOTING -> (RUNOFF) -> ELIMINATION -> NIGHT | GAME_OVER`
- Transitions are pure functions: `(state, event) -> state`.
- Timers live on the server. State holds `phaseEndsAt`. Clients render countdowns.
- NIGHT never ends early (an early end would reveal who has the Doctor or Detective). It always runs the full timer or until the host skips. VOTING and RUNOFF end early once every living player has voted.

## 5. Client to server events
| Event | Who | Valid in phase |
|---|---|---|
| `room:create` | anyone | none |
| `room:join` {code, name} | anyone | LOBBY (or rejoin any) |
| `room:rejoin` {code, playerId, token} | known player | any |
| `host:settings` {timers, tieRule, doctorSelfSave, publicVotes, revealOnDeath, mafiaCount} | host | LOBBY |
| `host:start` | host | LOBBY |
| `host:kick` {target} | host | LOBBY |
| `host:skip` | host | any timed phase |
| `host:pause` (toggle) | host | any timed phase; night actions and votes are refused while paused |
| `host:close` | host | any phase; deletes the room, sends `room:closed` to every connected player, voids every token |
| `night:action` {target\|null} | role holder, alive | NIGHT (latest choice wins until night ends) |
| `vote:cast` {target\|null} | alive | VOTING, RUNOFF (latest wins; ends early when all alive have voted) |
| `host:rematch` | host | GAME_OVER |
| `host:voice` {enabled: boolean} | host | any phase (default off; refused with `VOICE_UNAVAILABLE` when the server has no LiveKit keys) |
| `voice:token` (ack: `{url, token}`) | any player in the room | any phase while voice is on; 6 per minute per player |
| `chat:send` (optional) | alive in day, mafia at night | DISCUSSION, NIGHT |

Every handler validates: room exists, phase matches, sender alive, target valid, action not already used.

## 6. Server to client events
`state:snapshot` (full per-player view, sent on join and reconnect), `phase:changed`, `night:result` (private), `vote:update`, `player:eliminated`, `game:over` (reveals all roles). The player view carries `voice: {available, enabled, canSpeak}` (three booleans, nothing about roles).

## 7. Reconnect
- Identity = `playerId` + secret `token` stored in `localStorage` (use `sessionStorage` in dev tabs).
- On reconnect client sends `room:rejoin`. Server rebinds socket, sends snapshot.
- Client listens to `visibilitychange` and forces resync. Re-request wake lock.
- Disconnected player keeps seat. Host can skip or remove after timeout.

## 8. Voice (LiveKit, audio only) - built in Day 6b
Voice is optional. It exists only when the server has `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`. The host switches it on or off at any time (`host:voice`, default off). Players see nothing until the host turns it on.

| Phase | Alive | Dead |
|---|---|---|
| Lobby, Morning, Discussion, Voting, Runoff, Elimination | speak and listen | listen only |
| Role reveal, Night | listen only (nobody speaks) | listen only |
| Game over | speak and listen | speak and listen |

- The rule is `voicePermissions` in `packages/shared`. It never looks at a role, so muting cannot leak who is Mafia.
- **Token:** client emits `voice:token`. The server checks the player is in the room, voice is on, and the 6-per-minute limit. The token has identity = `playerId`, room `mafia-<CODE>`, audio only (`canPublishSources` = microphone, no data), a 2-minute life, and `canPublish` from the rule at that moment.
- **Enforcement:** `VoiceCoordinator` (apps/server/src/voice.ts) runs on every state change and every 5 seconds. It lists the real LiveKit participants and corrects their permissions to match the rule, removes anyone not in the game, and removes a player if their permission cannot be changed (fail closed). When the host switches voice off, or the game room is deleted, the LiveKit room is closed.
- The mic button only shows the server's decision. Clients cannot unmute themselves.
- **Not built:** private Mafia voice channel at night, "same room" mode, video.

## 9. Rate limits and limits
| Limit | Value (start here, tune later) |
|---|---|
| Socket events per connection | 10 per second, drop and warn |
| Room creations per IP | 5 per minute |
| Players per room | 15 |
| Rooms alive | 50 total, 2 hour idle cleanup |
| Name length | 1 to 20 chars |
| LiveKit free tier | about 5,000 participant-minutes per month (verify) |

## 10. Deployment
- Client: Vercel. `VITE_SERVER_URL` env.
- Server: Render web service. CORS allow only the Vercel domain. Health route `/healthz`.
- Env (server only): `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `CLIENT_ORIGIN`, `TRUST_PROXY_HOPS`. See `DEPLOY.md`.
- Do not deploy during a game. Restart kills in-memory rooms.

## 11. Scaling note
One server instance only. Past that, add Redis and the Socket.IO Redis adapter. Not needed for friends.

## 12. ADRs (decisions)
1. In-memory state over database: simplest, games last under an hour.
2. Socket.IO over Supabase Realtime: authoritative secrets and timers are easier on a real server.
3. LiveKit over raw WebRTC: server-enforced mute and TURN included.
4. Voice permissions are fixed by reading LiveKit's live participant list on every change and every 5 seconds, not by remembering what we sent. A missed or failed call heals itself, and a wrong permission lasts seconds at most.
5. Render auto-deploy is off (`autoDeployTrigger: off`). A deploy wipes all rooms, so deploys happen only when asked.
6. Audio-first: video costs battery and bandwidth for little gain.
