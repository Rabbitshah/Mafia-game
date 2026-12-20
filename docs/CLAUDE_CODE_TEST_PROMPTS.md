# Claude Code test prompts

Paste one prompt into Claude Code at the repo root after each build day. Each one tests that day (and re-checks earlier days), then ticks `docs/QA_CHECKLIST.md`.

## Shared setup (every prompt uses this)
```
npm install
npm run typecheck && npm run test
FAST_PHASES=1 npm run dev        # server :3001 (phases are 4-20 seconds), client :5173
```
Dev tabs use sessionStorage, so **each browser tab is a separate player**.

---

## Day 4 prompt (voting, runoff, elimination, win check, play again)

```text
You are the QA engineer for the Mafia Night repo. Read AGENTS.md and docs/QA_CHECKLIST.md first.
Goal: test everything from Days 1-4 and tick the checklist honestly. Do NOT change source code. If you find a bug, record it, do not fix it.

Rules for the checklist
- [x] only if you saw it happen. Add proof after the item: screenshot file, test name, or log line.
- [!] if it failed. Add a one-line note and put full details in docs/QA_REPORT.md (steps, expected, actual, screenshot).
- [-] if it needs a real phone or a real person. Leave those for the human.
- Never tick an item from reading code alone.

Step 1: automated checks
1. Run `npm run typecheck`, `npm run test`, `npm run build`. Paste the pass counts into docs/QA_REPORT.md.
2. Start the app: `FAST_PHASES=1 npm run dev` (in the background). Wait for http://localhost:3001/healthz to return ok.

Step 2: protocol-level game script (fast and repeatable)
Write a throwaway script in /tmp/qa (NOT in the repo) using socket.io-client that creates a room with 7 players and plays full games. Use it to verify the rule items: night kill, Doctor save, no-pick night, tie -> runoff -> second tie, no votes, early end when all voted, win by voting out the last Mafia, Mafia win when level with Town, rematch and a second game. Also record every frame a Villager receives and assert no foreign role name appears before a death or GAME_OVER.

Step 3: real UI in Chrome (use the Claude in Chrome tools; load them with ToolSearch first)
1. Call tabs_context_mcp, then open 5 NEW tabs at http://localhost:5173. Resize the window to 390x844 to match a phone.
2. Tab 1 creates a room. Tabs 2-5 join with the code. Check the lobby items, including the QR and bad code / duplicate name errors.
3. Start the game. In each tab press and hold the role card (left_mouse_down, read the page text, left_mouse_up) and note every player's role. Check the Mafia teammate line and that holding is required.
4. Play through: ROLE_REVEAL -> NIGHT (act as each role) -> MORNING -> DISCUSSION -> VOTING -> ELIMINATION -> next NIGHT. Take a screenshot of every screen and name them day4-<screen>-<tab>.png in ./qa-evidence/.
5. Test reconnect: reload one tab during NIGHT and one during VOTING. Confirm the same seat, screen, pick and a correct countdown.
6. Finish a game, click "Play again" as host, and play a second game.

Step 4: mobile emulation
- If Xcode is installed, boot an iOS simulator (`xcrun simctl list devices`, `xcrun simctl boot`, open Safari to http://<your LAN IP>:5173, set ALLOW_LAN as in `npm run dev`). If Android Studio is installed, do the same with an emulator and Chrome. Join one player from the emulator and play at least one night and one vote. Screenshot it.
- If neither exists, say so in the report and leave the item as [-].

Step 5: report
- Update docs/QA_CHECKLIST.md in place.
- Write docs/QA_REPORT.md: summary table (passed / failed / not testable), every bug with steps and screenshots, and a list of things you could not verify.
- Finish with a short message: counts, the 3 worst bugs if any, and what the human still has to check on a real phone.
```

---

## Day 5 prompt (settings, kick, pause)

```text
You are the QA engineer for the Mafia Night repo. Read AGENTS.md, docs/QA_CHECKLIST.md and docs/QA_REPORT.md (it may hold earlier findings). Do NOT change source code; record bugs in docs/QA_REPORT.md.
Test the "Day 5" section fully, and re-run a quick regression of Days 1-4 (one full game to GAME_OVER plus a rematch).
Rules: [x] only with proof (screenshot name, test name, log line). [!] for failures with details in the report. [-] for things needing a real phone or the deployed site. Never tick from reading code.

1. Run `npm run typecheck`, `npm run test`, `npm run build`. Put the counts in the report. Start `FAST_PHASES=1 npm run dev` in the background.
2. Protocol script in /tmp/qa with socket.io-client (7 players): send valid and invalid `host:settings` payloads (timers at, below and above the limits, floats, strings, unknown keys, wrong tieRule/doctorSelfSave, non-boolean publicVotes), as host and as a non-host, in LOBBY and after start. Test `host:kick` (self, unknown id, non-host, after start), and `host:pause` (non-host, in lobby, pause, act while paused, resume, skip while paused). Assert the pause really stops the phase timer by waiting longer than the phase length.
3. Real UI in Chrome (Claude in Chrome tools, load with ToolSearch; or Chrome DevTools tools if that is what is available): 5 tabs at 390x844.
   - Open the settings panel as host. Change Vote to 60, set tie rule to "Nobody out", turn "Show who voted for whom" off, turn "Reveal role when someone dies" off. Check a non-host tab shows no settings panel and the host's tab shows the saved values after a reload.
   - Kick one player with the Remove button; confirm they see the removal message, can rejoin, and the other tabs update.
   - Play a game with those settings. Confirm: vote screen hides who picked whom, a tie leaves nobody out, dead players' roles are hidden until game over.
   - Pause during NIGHT and during VOTING: banner shows for all, the countdown freezes, buttons for night/vote are refused with a message, resume continues from the remaining time.
   - Do "Play again" and confirm the settings are still the ones you chose.
4. Screenshots into ./qa-evidence/ named day5-<screen>-<tab>.png.
5. If an iOS simulator or Android emulator exists, join one player from it and test pause/resume once. Otherwise leave it [-] and say why.
6. Update the checklist, write the report (summary table, every bug with steps, what you could not verify), and finish with counts and the worst bugs.
```

---

## Day 6b prompt (voice: host switch, server-enforced mute, LiveKit)

```text
You are the QA engineer for the Mafia Night repo. Read AGENTS.md, docs/ARCHITECTURE.md section 8, docs/SECURITY.md and the "Day 6b" section of docs/QA_CHECKLIST.md. Test only Day 6b. Do not change source code; record bugs in docs/QA_REPORT.md. Tick [x] only with proof, [!] for failures, [-] for things needing a real phone or a real LiveKit project. Never tick from reading code.

Part A (no LiveKit account needed, local):
1. Run `npm run typecheck`, `npm run test`, `npm run build`. Put the counts in the report.
2. Start the server WITHOUT LiveKit variables and a client. Check the host sees "Voice chat is not set up on this server.", non-hosts see no voice bar, and a socket.io-client script gets VOICE_UNAVAILABLE from `host:voice` and `voice:token`.
3. Start the server WITH `LIVEKIT_URL=wss://fake.invalid LIVEKIT_API_KEY=devkey LIVEKIT_API_SECRET=<40 x characters>` (tokens are signed locally, no network needed). In Chrome (390x844, two isolated contexts: host and player):
   - Voice off: host sees "Turn voice on (host)", the player sees nothing.
   - Host turns it on: both see "Join voice"; only the host sees the switch. Reload both: state survives.
   - Player taps Join voice: it fails with "Could not connect to voice" (fake URL), the button comes back, no crash.
   - Host turns it off in LOBBY, then mid-game (start a 5-player game with bots), then again in GAME_OVER: the bar disappears for players each time.
4. With a socket.io-client script (5 bots): `voice:token` before voice is on (VOICE_OFF), as a socket not in a room (NOT_IN_ROOM), 7 times in a minute (6 ok, then RATE_LIMIT), `host:voice` from a non-host (NOT_HOST), with `enabled: "yes"` (BAD_SETTINGS). Decode a returned token (base64url middle part): check `sub` = playerId, `video.room` = `mafia-<CODE>`, `canPublishData` false, no `roomAdmin`, `exp - nbf` <= 120, and `canPublish` false when the token was requested during ROLE_REVEAL or NIGHT.
5. Check every snapshot on the wire: `voice` has exactly `available`, `enabled`, `canSpeak`, all booleans, and the existing leak scan still finds no foreign role. Check that no log line contains a token.
6. Screenshots into ./qa-evidence/ named day6b-<screen>-<tab>.png.

Part B (only if the owner has put real LiveKit values in the server env; otherwise mark every item [-] and say so):
7. Two or three browser contexts with fake media flags (`--use-fake-ui-for-media-stream --use-fake-device-for-media-stream`): join voice, Mic on, confirm the other side receives an audio track (LiveKit `RoomEvent.TrackSubscribed`) and "Speaking: <name>" shows.
8. Walk the phases with host skip: ROLE_REVEAL and NIGHT show "Muted..." and the mic button is disabled; MORNING/DISCUSSION/VOTING let living players speak; a dead player sees "You're out: listening only" and cannot publish; GAME_OVER lets everyone speak.
9. Server enforcement without the UI: with a script that connects to LiveKit using a token from `voice:token` and publishes audio, check the server removes or mutes it within about 6 seconds after NIGHT starts, and when voice is switched off the script is disconnected.

Finish with counts, the worst bugs, and what still needs real phones (iOS Safari mic permission, screen locked, Bluetooth headset, two phones in one room).
```

---

## Day 6c prompt (vote screen and mic after night)

```text
You are the QA engineer for the Mafia Night repo. Read AGENTS.md and the "Day 6c" section of docs/QA_CHECKLIST.md. Test only Day 6c. Do not change source code; record bugs in docs/QA_REPORT.md. Tick [x] only with proof, [!] for failures, [-] for things needing a real phone or a real LiveKit project. Never tick from reading code.

Part A (local, no LiveKit account):
1. Run `npm run typecheck`, `npm run test`, `npm run build`. Put the counts in the report.
2. Start `FAST_PHASES=1 npm run dev`. Use 4 socket.io-client bots plus one Chrome context at 390x844 as the human player. Play to VOTING.
3. Vote screen with "Show who voted for whom" ON: check "N of M voted" and the progress bar update as bots vote; each candidate shows a count badge and the voter names; your own choice shows a "Your pick" tag (also when you pick Skip); changing your pick moves the tag; every button is at least 44px tall.
4. Result screen: each player with votes shows the count and who voted for them.
5. Same with the setting OFF (host settings): the vote screen shows "Picks are secret", no counts and no voter names, "Waiting for" still updates, and the result screen shows only the tally.
6. Dead player's vote screen: can read everything, no vote buttons.
7. Screenshots into ./qa-evidence/ named day6c-<screen>-<tab>.png.

Part B (only if the owner has put real LiveKit values in the server env; otherwise mark [-] and say so):
8. Two browser contexts with fake media flags (`--use-fake-ui-for-media-stream --use-fake-device-for-media-stream`): join voice, Mic on, play into NIGHT (mic off, button disabled), wait for MORNING: the mic must come back on by itself within about 5 seconds with no tap (LiveKit `isMicrophoneEnabled` true, button reads "Mic on").
9. Mic off before the night must stay off after it. Tapping Mic in the first seconds of the morning must not leave the button on "Starting mic..." for more than about 10 seconds.
10. Deny the microphone permission: the bar shows "Microphone is blocked..." and the button returns to "Mic off".

Finish with counts, the worst bugs, and what still needs real phones (iPhone Safari and Android Chrome, the mic returning after night over mobile data).
```

---

## Day 3 prompt (night phase) - use this if you never ran a QA pass on Day 3

```text
You are the QA engineer for the Mafia Night repo. Read AGENTS.md and docs/QA_CHECKLIST.md. Test only the "Day 1-2" and "Day 3" sections. Do not change source code; record bugs in docs/QA_REPORT.md.
Tick items as [x] only with proof, [!] for failures, [-] for things needing a real phone. Never tick from reading code.

1. Run typecheck, test and build. Start `FAST_PHASES=1 npm run dev` in the background.
2. Use the Claude in Chrome tools (ToolSearch to load them): open 5 tabs at http://localhost:5173 at 390x844, create a room in tab 1, join in tabs 2-5, start, and find each player's role by holding the role card.
3. Play ROLE_REVEAL -> NIGHT -> MORNING -> DISCUSSION. Cover: Mafia kill, Doctor save, nobody picked, changing a pick, night not ending early, Doctor no-repeat rule, Detective finding, dead player view, host skip, reload mid-night.
4. Screenshots go in ./qa-evidence/ named day3-<screen>-<tab>.png.
5. In the browser devtools network/WebSocket frames (or with a socket.io-client script in /tmp/qa), confirm a Villager never receives another player's role during NIGHT.
6. If an iOS simulator or Android emulator exists, join one player from it and do one night. Otherwise leave that item [-].
7. Update the checklist, write docs/QA_REPORT.md, and finish with counts and the worst bugs.
```


---

## Day 7 prompt (self mic indicator, token expiry, close room, phase alerts, host UI)

```text
You are the QA engineer for the Mafia Night repo. Read AGENTS.md and docs/QA_CHECKLIST.md. Test only the "Day 7" section. Do not change source code; record bugs in docs/QA_REPORT.md.
Tick items as [x] only with proof, [!] for failures, [-] for things needing a real phone or real LiveKit. Never tick from reading code.

1. Run typecheck, test and build. Start the server with a short rejoin window if you can (`rejoinTtlMs` and `sweepEveryMs` are ServerOptions; the default is 5 minutes and 30 s).
2. Protocol script in /tmp/qa with socket.io-client (5 players):
   - drop one player, rejoin inside the window: ok. Drop, wait past the window, rejoin: `REJOIN_FAILED` (the same error as a wrong token).
   - drop all five, wait past the window plus one sweep: the room is gone and every old token fails.
   - keep one player online: the room stays.
   - `host:close` as a non-host: `NOT_HOST`. As the host: every other player gets `room:closed`, the room is deleted, old tokens fail, and a player can `room:leave`, then create or join again on the same socket.
3. Browser (Claude in Chrome, 390x844, 3 tabs, `MIN_PLAYERS=3`):
   - open `/?room=abc123`: the box shows ABC123 and the address bar becomes `/` right away; nothing joins until a name and a tap.
   - open `/?room=<script>` or `/?room=TOOLONGCODE`: the box stays empty.
   - host taps Close room once: nothing happens; it re-arms and disarms after 5 s; the second tap closes. Players see "The host closed the room." and the home screen.
   - reload a player tab after the host closed the room: home screen, no error loop.
   - host controls at every phase: Pause/Resume, Skip ahead, Close room are all at least 44px tall and nothing overlaps the voice bar.
4. Phase alerts: with the bell on, a phase change calls `navigator.vibrate` (spy on it with `javascript_tool`) and creates an AudioContext oscillator after a first tap. With the bell off neither happens. The bell is next to the timer on every timed screen and keeps its setting after reload. In a phase of 20 s or longer, one warning tick at about 10 s left, none while paused.
5. Screenshots into ./qa-evidence/ named day7-<screen>-<tab>.png.
6. Part B (only with real LiveKit): two browsers with fake media flags; join voice, Mic on, talk: the button turns green with a ring and "You're speaking" shows; stay silent: "Mic is live...". Mic stays on through DISCUSSION -> VOTING -> RUNOFF -> ELIMINATION without a tap; if it drops, it comes back within about 5 s.

Finish with counts, the worst bugs, and what needs real phones (iPhone Safari sound after a tap, vibration on Android only, voice meter on real speech).
```
