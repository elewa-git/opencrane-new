# Personal Memory tools

Journey on a fresh dev stack: NOT RUN

Product commit: `edd017db92840bf0485c07d9882f2132d2644ea2`.
The planned final journey requires a fresh source install in secondary slot 1.
Slot 2 is the live pilot and was untouched. The free model stand-in makes actual Recall and Remember
calls through the computer proxy, AI gateway and Memory server. Its answer uses
returned facts and confirmed receipts. Real provider cost: 0 euro cents.

## Final fresh-stack attempt

NOT RUN: the one-journey-at-a-time rule and dev-stack slot lock prevented a new
claim after the final gates. The low-load window began at 14:22 UTC, but slot 1
became busy before five minutes completed. It became free at 14:51 UTC, with
one-minute load still 14.02. At 14:52:23 UTC the slot was free and load was 9.24.
The required five continuous minutes below six had not begun.

The eight-hour task limit left insufficient time for that wait, fresh startup,
both browser widths and teardown. No new stack was claimed. Every stack previously
claimed by this task was torn down after its logs and screenshots were copied.
The final product commit has no passing live journey and is not ready to merge.

## Browser steps

These are the required steps for the final product commit. Earlier results are
listed separately below.

| Width | Required steps | Final commit result |
| --- | --- | --- |
| 1280 px | Finish welcome; save a fact on Memory; use Recall in a personal chat | NOT RUN |
| 1280 px | Use Remember; check its confirmed result; reload Memory and find the new fact | NOT RUN |
| 390 px | Repeat welcome, screen save, Recall, Remember and Memory reload | NOT RUN |
| 390 px | Use another member's Memory and assistant; confirm the first member's facts stay private | NOT RUN |

## Access and persistence checks

PASS: backend tests use the ordinary personal chat connection through the real
proxy, gateway and Memory server, with disposable NATS, PostgreSQL and OpenFGA.
They check own-fact Recall, Remember visible through the Memory screen API,
other-member read and write refusals, and removal of a read grant within two seconds.
Correct and Forget update the same API. A signed Remember call without its one-use
history preparation refuses. Full saved-fact history is read before admission;
the signed write reads only later changes.

PASS: removing the personal Remember history check made its refusal test fail
with HTTP 200 instead of 403. Allowing another member's scope made the isolation
test fail with that member's fact. Both rules were restored before the final checks.

Browser Correct and Forget: NOT RUN. Browser grant removal: NOT RUN. Backend tests
cover those operations. Real-model judgement: NOT RUN. Packaged live install:
NOT RUN. The stand-in proves tool delivery, access and persistence.

## Local checks

PASS: 512 selected Vitest tests in 13 files. Every changed test file passed twice.
One existing paid real-provider gateway test was skipped because real calls were
not enabled. Earlier failed or interrupted runs are not counted as passing.
The final history regression passed twice; its last run also passed all 19 existing
Remember backend tests, for 26 passing tests in that run.

PASS: 308 Node and Helm checks. These include 11 stand-in, 12 runtime, 284 rendered
chart and one generation check. Every changed test file passed twice.

PASS: complete repository typecheck, including workspace, package and dev-stack
checks. Server typecheck passed again after the final Memory history change.

PASS: event catalogue (179 types), whole-stream read limits (302 recorded reads),
knip (two existing configuration hints), changelog lint, changed-file ESLint,
Markdown lint, README checks and dependency checks. Web source did not change;
earlier fresh source startups built the website successfully.
CI and independent review remain pending.

## Code cleanup

The change shares the four tool definitions and bundled catalogue, reuses signed
call checks and existing Memory commands, removes a product import from scripts
and removes one whole-conversation read. Remember uses the existing one-use history
preparation for both chat and saved facts. Named helpers separate runtime setup and
initial write history. The stand-in reuses the shared parser and deferred tool caller.
Shipped-code change: 456 added plus 152 deleted lines, 608 in total.

## Earlier fresh-stack failures

Earlier installs exposed missing runtime Memory routing, a managed model transport
that cut off valid history preparation, and full saved-fact reads inside Remember's
short write check. Each cause received a failing regression before its fix.
Recall later returned the screen fact in the browser and native history. Remember
attempted a write, but its success reply was refused. Those attempts remain FAIL.
An earlier diagnostic helper could match the chat prompt when checking whether a
fact was saved; its saved flag is discarded. Only a Memory card after reload counts.
An uncertain write was never resubmitted.

The built-in general journey also failed a file reply, exceeded its fixed
20-minute launch limit on another install, and failed a model reply on a third.
These failures are separate from the focused Memory steps. Raw startup and service
logs, native histories and failed screenshots were copied outside the repository
before each teardown. Raw files include `startup.log`, `last-error.log`,
`recall-native.jsonl` and `third-startup.log`.

The task shell starts at nice 10. All checks ran at that priority or lower. Only
this task's source services were restored to normal runtime priority during the
later attempts; the browser and builds stayed at nice 10. No pilot or owner process
was changed. The final run waits for a free non-pilot slot and five minutes with
one-minute load below six before claiming it.

## Earlier screenshots

These screenshots belong to a failed fresh install before the final history fix.
They do not qualify the final product commit.

- [Recall returned the member's fact at 1280 px](earlier-recall-1280.png).
- [Remember did not confirm a save at 1280 px](earlier-remember-refusal-1280.png).
