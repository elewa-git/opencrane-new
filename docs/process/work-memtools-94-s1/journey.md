# Personal Memory tools

Journey on a fresh dev stack: PASS.

The Memory flow passed at 1280 and 390 px on 10 December 2026.

Source: `c55a5e7651cd8ce4c3f198e5de1fdcfc399b0988`. Both widths used the same
product on secondary slot 1. Each used a different member and started with empty
personal Memory. The assistant saved the first fact after an empty Recall.
The second assistant fact stayed visible after reload at both widths.
Dispatcher “timeout exceeded when trying to connect” lines: **0**.
Real-model spend: **0 euro cents**. Slot 1 is released and its final status is `free`.
The live pilot on slot 2 was untouched.

## Fresh installation and welcome

PASS: slot 1 was free and the one-minute load stayed below 8 for 195 seconds
before the claim. The highest sample in that window was 6.69. All local source
checks had finished. No heavy local check ran alongside startup or the browser flow.
Every dev-stack command named slot 1. Only this stack's 15 runtime processes were
restored to normal priority. Builds, tests and checks used `nice -n 10`.

PASS: `claim.sh --id 1`, `up.sh --fresh --id 1` and `status.sh --id 1`.
Standard startup passed its browser, upload, live-view, spending, sign-out, replay
and listener checks. Website readiness took 45,663 ms.

Standard startup completed the first member's welcome at 390 px. The later
1280 px flow checked that saved completion before using Memory. The phone flow
completed the second member's welcome in the UI before opening their empty Memory.
Welcome was not reset or repeated on either account.

## Memory steps

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Welcome is complete before the Memory calls | PASS | PASS |
| Memory starts empty | PASS | PASS |
| Assistant Remember saves the first fact after empty Recall | PASS | PASS |
| First assistant fact appears after Memory reload | PASS | PASS |
| Save another fact through the Memory form | PASS | PASS |
| Recall includes that form-saved fact in the reply | PASS | PASS |
| Another Remember returns a completed saved reply | PASS | PASS |
| New assistant fact appears after reload | PASS | PASS |
| Block Recall in My tools and see its refusal in chat | PASS | PASS |
| Saved Memory still reads back after that refusal and reload | PASS | PASS |

The free stand-in drove real calls through the proxy, gateway and backend. It
reported a saved fact only after a real saved receipt. This checks tool delivery
and persistence; real-model judgement and packaged qualification are NOT RUN.
Blocking Recall was a personal tool choice. Live grant removal is NOT RUN.

## Harness continuations on the same install

The initial harness stopped at the desktop's second Remember reload. Its wait
matched the earlier “Saved your personal fact” reply while the new prompt was
still pending. The screenshot shows that pending prompt. The backend then saved
it normally. The corrected wait selects the new assistant turn and waits for Done.
Only the remaining desktop steps continued: read the original saved reply, reload
Memory, block Recall, see the refusal and read Memory back. No prompt was resent.

The next harness stop happened before the phone Memory steps. The sign-in helper
waited for a chat composer before the welcome and workspace navigation. The fix
waits for the composer after those steps. Only the phone flow then continued.

Both stops were harness failures. The small result file records both continuations.
There was no product change, reinstall or repeated write prompt between them.
The phone closes its full-screen Session panel through its visible Back button.

## Source checks

PASS: 106 focused Vitest cases. Every added case passed at least twice, including
the first save, the refusal of missing evidence for loaded facts and the proof and
grant checks. The 13 stand-in, generation and proxy Node tests passed twice.

PASS: removing only `!assistantAllowed` made all 14 new assistant-grant cases fail;
the original 18 rights cases still passed. The guard was restored. Missing, revoked
and mismatched assistant grants are checked while the other checks remain valid.

PASS: full typecheck, event catalogue, knip, changelog lint, changed-file ESLint
without warnings, Markdown, README and whole-stream-read checks. Knip kept its two
existing configuration hints. Both public privacy scans passed before the source push.
ESLint does not cover the infrastructure files; those also passed typecheck and
runtime tests, and their changed functions were checked directly for size and style.

PASS: source CI, including `ci-ok`, for `c55a5e765`, in
[run 48499281910](https://github.com/elewa-git/opencrane-new/actions/runs/48499281910).
No independent review verdict is claimed.

The ordered commits added failing tests before the empty-Memory fix, then extracted
routing, lifetime selection, response handling and startup settings. The existing
oversized functions became smaller. Every listed new guard has braces.
The proof still checks its signature and turn identity. A non-empty loaded set still
requires every reference. No new event type or dependency was added.
Fetches found main unchanged; no rebase was needed or left in progress. The branch
retained commits beyond main before pushing.

## Logs, screenshots and cleanup

PASS: 19 complete sanitised startup and service logs were preserved privately before
`down.sh --id 1`. No log line was withheld. The preserved final dispatcher log also
contains zero connection-timeout lines. Teardown passed, and `status.sh --id 1`
reported `free`. The 21 standard-startup screenshots were preserved privately and
their repository folders restored.

Raw files include `round4-startup.log`, `round4-final-server.log`,
`round4-final-dispatcher.log`, `round4-final-models-container.log`,
`round4-initial-results.json`, `round4-desktop-results.json` and the three browser
attempt logs. Only the small result JSON and masked Memory screenshots are added here.

- [Result, source SHA and both harness continuations](round4/results.json)
- [Empty Memory at 1280 px](round4/empty-memory-1280.png)
- [First assistant saved reply at 1280 px](round4/first-remember-1280.png)
- [Fact saved on Memory at 1280 px](round4/memory-saved-1280.png)
- [Recall at 1280 px](round4/recall-1280.png)
- [Second assistant saved reply at 1280 px](round4/remember-1280.png)
- [Visible blocked Recall at 1280 px](round4/blocked-recall-1280.png)
- [Memory after reload and refusal at 1280 px](round4/memory-reloaded-1280.png)
- [Empty Memory at 390 px](round4/empty-memory-390.png)
- [First assistant saved reply at 390 px](round4/first-remember-390.png)
- [Fact saved on Memory at 390 px](round4/memory-saved-390.png)
- [Recall at 390 px](round4/recall-390.png)
- [Second assistant saved reply at 390 px](round4/remember-390.png)
- [Visible blocked Recall at 390 px](round4/blocked-recall-390.png)
- [Memory after reload and refusal at 390 px](round4/memory-reloaded-390.png)

Earlier failed installs remain in Git history. This receipt describes only the
fresh install and continuations above.
