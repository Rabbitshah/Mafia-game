# Roadmap and autonomous run plan

Written 2026-12-26. Read `AGENTS.md` first, then this file. When the owner says "start", follow this file without asking questions. Decide alone, write each decision down, and stop only for the items in "Stop and tell the owner".

## 1. Where the project is

| Area | State |
|---|---|
| Core game (rooms, night, day vote, runoff, rematch, settings, kick, pause) | Done, played for real |
| Voice (LiveKit, server-enforced mute) | Done, played for real |
| Day 7 (self mic meter, 5 min token expiry, close room, phase alerts, host panel, invite hardening) | Built, 138 tests pass, pushed to `main`. **Not deployed on Render. Not tested on real phones** |
| Hosting | Client on Vercel (auto-deploys from `main`). Server on Render free tier, manual deploy only |

**Known live mismatch:** Vercel already serves the Day 7 client, but Render still runs the old server. Until the server is deployed, "Close room" gets no answer and the 5 minute expiry does not exist. Fix: deploy the server when nobody is playing (needs the owner, see section 2).

## 2. What I need from the owner (only these)

1. **Deploy Day 7 to Render** when no game is live. Say "deploy" and I will do it with the Render tools, or do it by hand. This wipes live rooms.
2. **Play one real game after that deploy** (6+ phones, voice on) and say what broke. Real phones are the one thing I cannot test.
3. **Optional, free:** an uptime ping (UptimeRobot) on `<server>/health` every 10 minutes, to stop the free server sleeping. Or pay for Render Starter. If neither, friends wait up to 30 s for the first join.

Nothing else. No design choices, no priorities, no reviews.

## 3. Rules for the autonomous run

- **Branch:** work on branch `next`, never on `main`. Vercel deploys `main`, so merging half-built client work would break the live game against the old server. Merge `next` into `main` only in a "release" step (section 5), and only after the owner has deployed the matching server. Until then, push `next` so Vercel makes a preview URL.
- **Decisions:** make them yourself using the defaults below. Append one line per non-obvious decision to `docs/DECISIONS.md` (date, decision, why, what was rejected).
- **Each item is done only when:** engine rule has a Vitest test, server event has an integration test, `npm run typecheck`, `npm run test` and `npm run build` pass, the leak test still passes, `AGENTS.md` status and relevant docs are updated, a QA checklist item and test prompt entry exist, and it is committed on `next` with the trailer lines from the owner's commit rules.
- **Order matters.** Do phases in order. Inside a phase, do items top to bottom. If an item fails three honest attempts, write it to `docs/BLOCKED.md` with the error and move on.
- **Keep hard rules** in `AGENTS.md`: server is authoritative, no role leaks, engine is pure, no secrets in git, mute enforced on the server.
- **Do not add:** accounts, a database, video, native apps, public matchmaking.
- **Verify with evidence:** run the commands, read the output, take Playwright screenshots at 390x844 for every UI change. Never write "should work".
- **Log the work:** after any turn that changes project files, append the one-line entry to `.claude-app-log.md` as the owner's log rule says.

### Stop and tell the owner (and only these)
- Any secret, key or paid plan is needed.
- A Render deploy, restart or anything that would wipe live rooms.
- A security flaw that lets a player see another role, act for another player, or take a seat. Fix it on `next`, then report it.
- Data loss, force-push, or deleting something that was not made in this run.
- An item blocked after three attempts that also blocks later items.

## 4. Phases

### Phase A: Reliability (do first, small and high value)
1. **Host hand-over.** Today the host seat only moves in the lobby (`removePlayer`). If the host's phone dies mid-game, nobody can pause, skip or close. Rule: if the host has been offline 60 s, the host seat moves to the connected player who joined earliest. Add a "Make host" button for the host. Engine function plus tests (offline host, nobody online, rematch keeps the new host). Show a banner "X is now the host".
2. **`/health` endpoint** (no secrets, no room counts) for uptime pings. Test it.
3. **Reconnect UX.** Clear "Reconnecting... (n s)" banner, a manual "Retry" button after 20 s, and an error boundary so a crash shows a reload button instead of a black screen.
4. **GitHub Actions CI:** typecheck, test, build on every push and pull request.
5. **Playwright smoke test in the repo** (`npm run e2e`): 3 players, create, join, start, one night, one vote. Runs locally, not in CI at first.
6. **Server log hygiene check:** grep for any log line that could print roles, tokens or payloads. Fix or confirm.

### Phase B: Gameplay depth
Defaults for every choice below are already decided. Each role is a host setting, **off by default**, so the classic game never changes.
1. **Role engine refactor (only what is needed):** roles declared in `packages/shared` roles config with night ability, win team and "looks like" flag, so new roles are data plus small rules. Keep tests green first.
2. **Jester:** wins alone if the town votes them out. Game ends at that moment.
3. **Bodyguard:** protects one player at night and dies in their place if the Mafia hit them. Cannot protect the same player twice in a row.
4. **Godfather:** Mafia member who looks innocent to the Detective.
5. **Vigilante:** one shot for the whole game, at night. If they shoot a town member, they die the next morning.
6. **Role presets by player count** (a "Recommended for N players" button in settings) so the host never has to balance by hand. Balance rule: Mafia about one third, never more than half, special roles only when enough players.
7. **Last words:** a voted-out player gets 15 s of speaking time before elimination ends (voice already allows dead players to listen; give them publish rights for that window only, enforced by `voicePermissions`).
8. **Dead player view:** dead players see the vote tally live and a "ghost" text chat only dead players can read. Never show living players' roles to anyone except by the existing reveal setting.
9. **Mafia private text chat at night** (server relays only to living Mafia, rate limited, 200 characters, never logged). This replaces the need to talk during night.
10. **Win conditions screen:** show every team's goal at role reveal.

### Phase C: Experience
1. **Narrator voice:** browser speech synthesis reads short lines at phase start ("Night falls", "The town wakes"). Per-phone toggle next to the bell. Client only.
2. **Rules and help screen** (one tap from home and lobby): roles, phases, how to use voice.
3. **Installable app (PWA):** manifest, icons, theme colour, offline shell. No service-worker caching of game data.
4. **Reactions:** four emoji, one tap, shown for 3 s, rate limited server side.
5. **Accessibility pass:** screen-reader labels on every button, focus order, contrast 4.5:1, honour reduced motion, text scales to 200%.
6. **Haptics and sound polish:** a second softer cue for "someone voted" is not needed. Skip.
7. **Same-room mode (phones in one room):** a host-only "table mode" that mutes voice for everyone, keeps the timers, narrator and alerts, and shows a big shared timer screen the host can put on a TV. No new server rules beyond a setting.

### Phase D: Voice (hardest, last)
1. **Mafia-only night voice.** Today night mutes everyone. Goal: living Mafia can talk to each other at night. Use LiveKit per-track subscription permissions so only Mafia hear Mafia, enforced on the server in `VoiceCoordinator` every 5 s like the rest. Must pass a test that a Villager's subscription list never includes a Mafia track at night, and must fail closed (everyone muted) on any error. Ship it behind a host setting, off by default. If LiveKit's API cannot do this cleanly, write the finding in `docs/BLOCKED.md` and keep the text chat from Phase B.
2. **Voice quality checks:** echo and headphone hint in the voice bar, mic level test before joining.

### Phase E: Hardening and release prep
1. Security pass over every event handler: input shapes, rate limits, phase checks, size limits. Add tests for each gap found.
2. Load check with a script: 15 players, 10 rooms at once, no errors, memory stable.
3. Update `docs/SECURITY.md`, `docs/ARCHITECTURE.md`, `docs/PRD.md`, `docs/DEPLOY.md`.
4. Write `docs/RELEASE_NOTES_NEXT.md`: what changed, which parts need a server deploy, which are client only, what to test on phones.

## 5. Release step (the owner triggers it)
1. Owner says "release".
2. Confirm no live game. Merge `next` into `main`. Deploy the server on Render first, then let Vercel deploy the client.
3. Run the QA prompt for the new phases against the live site.
4. Report counts and the worst bugs.

## 6. Decisions already made (do not ask)
- English only. No analytics, no accounts, no stored game history.
- New roles are opt-in settings, classic game stays the default.
- Dead players never see living players' roles unless "reveal on death" is on.
- Text chat is short-lived, never stored, never logged.
- Every new client feature must work with voice switched off.
- If two designs are close, pick the simpler one and record it in `docs/DECISIONS.md`.

## 7. Start prompt for the owner to paste
```text
Read AGENTS.md and docs/ROADMAP.md. Follow the "Rules for the autonomous run" exactly. Work on branch `next`, start at Phase A item 1, and keep going through the phases in order. Decide everything yourself and record decisions in docs/DECISIONS.md. Do not ask me anything. Stop only for the items under "Stop and tell the owner". When you finish a phase, write a short status in AGENTS.md and continue to the next. At the end give me the release notes.
```
