# AGENTS.md: Mafia Night

Read this first. Specs live in `docs/`. Keep changes small.

## What this is
Mobile-first web Mafia game. Server is the narrator and referee. Friends play mostly remote, sometimes in one room. Voice (LiveKit, audio first) comes in v2.

## Stack
- Client: React + Vite + TypeScript + Tailwind (Framer Motion not installed yet, add in v2)
- Server: Node 20 + Express + Socket.IO 4.8, in-memory state
- Shared: `packages/shared` (types, pure game engine, roles config)
- Tests: Vitest. Voice: LiveKit. Hosting: Vercel (client), Render (server)

## Layout
```
apps/client/   apps/server/   packages/shared/   docs/
```

## Commands
```
npm install            # root, npm workspaces
npm run dev            # server :3001 + client :5173 (client also reachable from phones on same Wi-Fi)
npm run test           # vitest: engine tests + server integration + wire-level leak test
npm run typecheck      # all workspaces
npm run build          # client production build
npm run start -w apps/server   # production server (runs with tsx, no build step)
# Voice is optional: set LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET (server env only, never in the client or git)
```
Dev tip: set `MIN_PLAYERS=3` in `apps/server/.env` style env to test with fewer than 5 tabs (3 is the minimum: Mafia, Doctor, Detective need 3 seats; 2 crashes role dealing). Each dev tab is its own player (sessionStorage).
(Update this list if scripts change.)

## Hard rules (never break)
1. **Server is authoritative.** Client sends intents only. Timers run on the server.
2. **Never send another player's role to a client.** All outgoing state goes through `getStateFor(playerId)`. Add or keep the leak test.
3. **Identity is `playerId` + token, never `socket.id`.**
4. **Validate every event:** room exists, phase matches, sender alive, target valid, action not repeated.
5. **Engine is pure.** `packages/shared` has no I/O, no timers, no `Date.now()` (pass time in).
6. **No secrets in the client or git.** `.env` ignored, `.env.example` committed.
7. **Do not log roles, tokens or full payloads.**
8. **Mute and permissions are enforced by the server** via LiveKit, not by client UI.

## Conventions
- TypeScript strict, no `any` without a comment.
- Small functions, early returns, clear names. Match existing style.
- Every engine rule change needs a Vitest test (night resolution, ties, win checks).
- Phase names and event names are defined once in `packages/shared`. Do not hardcode strings elsewhere.
- UI: every screen answers "what should I do now" and "who are we waiting on".
- Mobile first. Min tap target 44px. Dark by default.

## Workflow for agents
1. Read the relevant doc in `docs/` before coding.
2. State a short plan with a verify step for each part.
3. Make surgical changes. Do not refactor unrelated code. Mention unrelated issues, do not fix them.
4. Run `typecheck` and `test` before saying done. (No linter set up yet.)
5. Update the docs if behavior or schema changed.

## Status
- Done (days 1-2): rooms, lobby (code, link, QR), join/leave/rejoin, host settings (mafia count), role dealing, per-player state via `getStateFor`, leak tests, mobile client with hold-to-reveal role card, wake lock, resync on tab return.
- Done (day 3): night phase (Mafia vote, Doctor protect, Detective check), server-side resolution, server phase timers (`phaseEndsAt`), host skip, morning announcement, win check at night end, discussion placeholder, game-over screen. Night choices can be changed until the night ends (latest wins). NIGHT never ends early. `ALLOW_LAN=1` (dev only) opens CORS to private LAN ranges; `FAST_PHASES=1` (dev only) shortens phases.
- Done (day 4): day vote (VOTING, RUNOFF on ties, ELIMINATION), early end when everyone voted, win check after vote, host skip in every timed phase, rematch (`host:rematch`). New events: `vote:cast`, `host:rematch`.
- Done (day 5): host settings screen (timers with limits, tie rule, Doctor self-save, public votes, reveal on death), lobby kick (`host:kick`), pause/resume (`host:pause`, blocks actions while paused), `TRUST_PROXY_HOPS`, deploy config (`render.yaml`, `vercel.json`, `docs/DEPLOY.md`). Not deployed yet.
- Done (day 6): deployed. Server on Render (Singapore, free), client on Vercel, live URLs in `docs/DEPLOY.md`. Day 6 QA on the deployed site: 19/21 passed, 0 bugs, owner reported the real-phone checks fine (not itemized). WebSocket Origin check added (`allowRequest`). Render auto-deploy is OFF (`autoDeployTrigger: off`): a deploy wipes live rooms, so deploy by hand when nobody is playing.
- Done (day 6b): voice (LiveKit, audio only). Host switch `host:voice` (any phase, default off), `voice:token`, `voicePermissions` rule in shared (night and role reveal muted, dead players listen only, game over everyone speaks), `VoiceCoordinator` enforces it on LiveKit every state change and every 5 s (fail closed), `useVoice` + `VoiceBar` on the client (LiveKit code loads only when a player taps Join voice). Needs `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` on the server; without them the game runs and the host sees "not set up". Not built: private Mafia voice at night, "same room" mode, video.
- Done (day 6c): first real game played, everything worked. Fixed: mic did not return after night (client now waits for LiveKit's own canPublish before opening the mic and keeps the player's mic wish across night; button shows the real mic state), and the vote screen (progress bar, per-player counts and voter names, "Your pick" tag, result screen shows who voted for whom). Client-only change, no server redeploy needed.
- Done (day 7): you can now see yourself speaking (mic button glows, "You're speaking", `useVoice.selfSpeaking`); mic watchdog re-opens a dropped mic every 3 s while the server allows it (voting and runoff were already allowed by `voicePermissions`); rejoin tokens expire 5 minutes after a player goes offline (`REJOIN_TTL_MS`, `Player.disconnectedAt`, `rejoinExpired`); a room with nobody online for 5 minutes is closed by a 30 s sweeper; host `host:close` closes the room and tells everyone (`room:closed`); `?room=` is validated, read once and removed from the address bar, and never joins by itself; phase-change chime and vibration plus a 10 s warning tick (`useCues`, bell toggle next to the timer, per phone); host controls redesigned (`HostSkip` is now a host panel: Pause/Resume, Skip, Close room with a second tap; lobby has a QR toggle). Server change: needs a manual Render deploy, which wipes live rooms.
- Next: play another full real game with friends (6+ phones, different networks, 20+ minutes, voice on), fix what breaks. Then consider a Mafia-only night voice channel.
- QA: after every build day, add a Claude Code test prompt to `docs/CLAUDE_CODE_TEST_PROMPTS.md` and new checklist items to `docs/QA_CHECKLIST.md`.

## Out of scope unless asked
Accounts, database, video, native apps, public matchmaking.

## Docs index
`docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE_SCHEMA.md`, `docs/SECURITY.md`, `docs/DATA_AND_MODEL_CARDS.md`, `docs/COMPLIANCE.md`, `docs/QA_CHECKLIST.md`, `docs/CLAUDE_CODE_TEST_PROMPTS.md`, `docs/DEPLOY.md`
