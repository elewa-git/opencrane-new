# Model access

Journey on a fresh dev stack: FAIL

## Run 4

On 9 December, I waited for slot 1 to be free and for the one-minute load to
stay below 8 for three minutes. Slot 2 is the live pilot and was not checked or
used. I claimed slot 1, started a fresh secondary stack with the free stand-in,
and confirmed that every service was healthy. Startup's built-in browser
qualification passed.

At 1280 px, the admin opened the model access screen, granted the chat model to
the member, and the member received a reply from the selected model. The admin
then removed both the member grant and the member's group grant. The next
member message did not receive a reply, but the chat showed “Reply failed” and
“Didn't complete · nothing was repeated” instead of a plain access refusal.
The run stopped at that product failure, so the 390 px steps were NOT RUN.

The exact cause is that the server refuses the model decision after access is
removed, but the computer records the failed turn with the generic
`model_error` reason. The chat renders that reason as “Reply failed” and gives
no explanation that access was removed. The journey does not pass its promised
member-visible refusal.

Screenshots show the [admin grant](screenshots/admin-grant-1280.png), the
[member reply](screenshots/member-reply-1280.png), and the [admin removal and
member failure](screenshots/admin-remove-1280.png) /
[member failure](screenshots/member-failure-1280.png). Startup and service logs
were sanitised and saved outside the repository before slot 1 was stopped.
The free stand-in made no real provider calls; spend was 0 cents.

## Earlier wait records

The earlier NOT RUN records below describe separate attempts before this run.

Date: 8 December 2026. Source: `c0b86bc43`.

The required pre-start condition was not met during the two-hour wait, from
07:42 to 09:42 UTC. Slot 1 reported free at every check. The one-minute load did
not stay below 6 for five minutes. The final reading was 11.82.

The checks ran about every 30 seconds. The live pilot was excluded from the slot
checks and was not used. No stack was claimed or started, so there was no claimed
stack to stop. There are no startup or service logs, or journey screenshots.

## What the journey checks

None of these browser steps ran. The runner checks the following at 1280 and
390 px, in separate admin and member browsers:

1. Open Models & providers and the chat model's Access drawer.
2. Remove the initial member grant, if present, then grant the model through the picker.
3. Send a member chat message and confirm the saved turn names that model.
4. Remove the grant through the Access drawer.
5. Send another message and check the member's visible refusal.

The runner requires the free stand-in provider. No real provider calls were made.
Real provider spend: 0 cents. Provider retirement is outside this journey.

The planned command, after starting a fresh claimed secondary stack, is:

```sh
DEV_STACK_ID=1 nice -n 10 node --experimental-strip-types infra/dev-stack/model-access-journey.ts
```

Fresh startup, grant changes, member replies and the refusal after removal remain
NOT RUN at both widths. This draft does not qualify the capability for merge.

## Separate journey attempt

The owner requested a separate run on 8 December. From 10:07 to 10:34 UTC,
slot 1 was first free, then occupied by another task's fresh stack, and later
free again. I did not use that stack. Once slot 1 was free, the one-minute load
stayed above 8 in every reading: 10.10, 11.86, 14.50, 10.74, 8.35, 11.56,
11.42 and 11.55. The required three minutes below 8 never began. No stack for
this journey was claimed or started. Slot 2, the live pilot, was not used.

This attempt is NOT RUN at both widths. There are no screenshots or startup
logs because this journey did not start. Real provider spend: 0 cents.

## Run 3

On 8 December, I waited three hours for the two earlier journeys and the load
rule. Journey #88 finished during the wait. At 16:19 UTC, slot 1 was free and
the one-minute load had stayed below 8 for more than three minutes. I claimed
slot 1 and started a fresh stack with the free stand-in provider. The owner
bootstrap, provider setup and website readiness passed. Startup then failed in
its built-in chat browser check, before the stack became ready and before the
model-access steps began.

The failing step was `browserChatJourney` in `browser-chat.ts`. It timed out
after 30 seconds waiting for `.caret` to appear after sending the startup chat
message. Browser transport reported no errors. The saved failure screenshot
shows the agent still working and the text “Folding…” when the check timed out.
This is a product chat response failure during startup qualification, so I
stopped without retrying or starting the model-access journey.

The [startup chat failure screenshot](startup-chat-failure.png) shows the failed
step. Sanitised startup and service logs are kept in the private task receipt as `failure.log`,
`last-error.log`, `qualification-failure.log` and the service `*.log` files.
Slot 1 was stopped after those files and the screenshot were saved. The live
pilot was not used. The free stand-in made no real provider calls; spend was
0 cents. The requested admin and member journey remains NOT RUN at both widths.

## Run 2

On 8 December, the one-minute load stayed below 8 for more than three minutes
while slot 1 was free. I claimed slot 1 and started a fresh secondary stack with
the free stand-in provider. The owner bootstrap and provider setup passed, and
the website reached readiness. The stack then ran its built-in browser
qualification, which failed before the stack became ready. Its safe failure
files only name the failed command; they do not give a cause. I could not tell
whether this was a product failure or a journey setup failure, so I did not
start the model-access journey.

The requested admin and member steps therefore remain NOT RUN at 1280 and
390 px. No real provider call was made; spend was 0 cents. The live pilot was
not used. Slot 1 was stopped and is free. Startup and service logs, plus the
startup journey screenshots, are kept in the private task receipt. There are
no screenshots from the requested model-access journey.

## Source checks

- PASS: access editor and model table tests, 46 tests on each of two runs.
- PASS: all workspace and infrastructure typechecks after correcting the new runner.
- PASS: event catalogue, 179 event types agree.
- PASS: knip, changelog lint, ESLint on the new runner and markdownlint.
- PASS: public privacy and secret scans before publication.
- PASS: installed Chromium launches. This check did not open the product.
- NOT RUN: a separate web production build; no website code changed.

The tests use controlled responses. They do not prove the live journey.
The existing screens and routes are already enabled in source. No product switch
or product behaviour has been changed.

Raw source-check logs remain outside the repository. The test logs are
`models-104-web-tests-1.log` and `models-104-web-tests-2.log`. The final full
typecheck log is `models-104-typecheck-final.log`; the browser-step cleanup also
passed the focused infrastructure typecheck in `models-104-dev-typecheck-final.log`.

## Code cleanup

The runner reuses real browser sign-in, stack ownership checks, task routing and
shared response schemas. Named functions handle access changes, chat and screenshots.
The browser closes when the journey finishes or fails. No dependency was added.
