# Terminal output masking

Journey on a fresh dev stack: FAIL. The core PDF answer timed out before the
focused masking request. Masking checks on this run: NOT RUN.

## Fresh journey after the startup repair

On 7 December 2026, the branch was rebased onto `305e1e7eb` without conflicts.
The fresh stack ran source `cd933e75c1b1a7657408243d1f827f006501508c`.
The computer image stayed at
`sha256:5e459d2fb956511e5b509ad362dd36e3391689d0521c072ea5ca14ce282a9865`.
Main changed the server and startup harness, with no computer image input changes.
Every source-file hash in the image evidence matched the checkout. All three
running computers used this image.

1. PASS: waited for slot 1 to be free and load below six for five minutes,
   sampled every 30 seconds. The final quiet interval lasted 329 seconds.
   Slot 2, the live pilot, was excluded. No other spare package was running.
2. PASS: claimed slot 1 explicitly. Started `up.sh --fresh --id 1` with the free
   stand-in model. Owner bootstrap, provider setup and website readiness passed.
3. PASS: the core fixture completed welcome through `completePersonalWelcome()`,
   which calls `approvePersona()`. It advanced through the 1280 and 390 px chat
   and computer-view checks, then the HTTP chat and reconnect checks. This follows
   from reaching the later PDF step; the launcher discarded buffered progress
   when the child failed.
4. FAIL: `uploadJourney()` raised `AssertionError: PDF answer timed out` at
   `infra/dev-stack/upload-journey.ts:42`. The clean PDF upload and infected-file
   refusal passed. The PDF reached delivered status and the question returned
   HTTP 200, but the expected turn completion was not seen before the existing
   deadline. The inner cause was not established. Host load rose above 30 during
   the run; its role in the failure has not been proved.
5. NOT RUN: the focused masking request, completed computer view and reopened
   saved screenshot at either width, and its signed-out refusal. No masking
   picture from an earlier run qualifies this run. No product retry, timeout
   change, selector change or second fresh installation was made.
6. PASS: copied 17 host logs, seven Compose logs, three computer logs and
   16 startup captures before teardown. Ran `down.sh --id 1`; the final
   `status.sh --id 1` reported free. The owner stack and live pilot were untouched.
   Startup ran from about 16:17 to 16:33 UTC. The stand-in spent 0 cents.

Raw files stay outside the repository: `startup.log`, `last-error.log`,
`failure.log`, `pods.json`, `events.json`, `teardown.log`, `final-status.log`,
service logs and startup captures. No new masking screenshots were produced.
The linked pictures below belong to the earlier successful journey only.

## Checks on the rebased source

- PASS: 76 focused terminal tests twice against the exact pinned image, in
  45.56 and 40.39 seconds, including the native desktop. Four further desktop
  tests passed twice. The model stand-in's nine Node tests passed.
- PASS: full workspace, package and dev-stack typecheck; event catalogue; Knip;
  changelog; changed-file ESLint; Markdown checks.
- PASS: public privacy and secret scans before the rebase push.
- NOT RUN: web tests and a separate production web build; no web source changed.
  Fresh startup built the development website.
- Harness corrections before the journey: the first native test command used
  an old default fixture because the image variable was wrong. The next command
  used the Kubernetes registry name, which host Docker could not resolve.
  Both were corrected to the local alias of the exact pinned image. The two
  passing runs above used that image. No product source changed.
- Make it right: no functions, dependencies, interfaces or size limits changed
  during this run. Existing helpers and the existing image were reused.
  The branch has 448 added plus deleted lines of shipped code against main;
  tests, documents and receipts are excluded.

The earlier image `24c75797c9ae` passed the masking browser journey at both
widths. The following records retain that history and the intervening failure.

## Combined runtime after main advanced

FAIL: the fresh stack started at `625bb3c5d` with combined image
`sha256:5e459d2fb956511e5b509ad362dd36e3391689d0521c072ea5ca14ce282a9865`.
Slot 1 was free and load stayed below six for 330 seconds, sampled every 30 seconds.
After an explicit slot-1 claim, `up.sh --fresh --id 1` passed owner bootstrap,
provider setup and website readiness. All three running computers used that image.

The first ordinary chat reply at 390 px failed with `model_error`. The browser
showed “Reply failed”; no response caret appeared. This is a product failure,
not a stale selector. No retry, timeout change or selector change was made.
The exact inner cause was not established. Main's Memory receipt records a similar
failure, but a shared cause has not been proved.

NOT RUN on this image: the remaining startup checks, the 1280 px startup chat,
and the focused masking browser steps at either width. The earlier browser images
below belong to the earlier successful run. The current image's native fixture
passed twice; its [filtered desktop](native-fixture.png) was visually checked.
All 85 focused tests passed twice in 56.25 and 53.72 seconds. Full workspace,
package and dev-stack typecheck also passed on the combined source.

Before `down.sh --id 1`, 17 host logs, eight Compose logs, three computer logs
and the failure picture were copied outside the repository. The final
`status.sh --id 1` reported free. The pilot and owner stack were untouched.
Raw files: `startup-rebased.log`, `rebased-last-error.log`, `rebased-failure.log`,
`rebased-chat-failure.png`, `computer-images-rebased.log`, `capture-rebased-final.log`
and `teardown-rebased.log`. The service copies are kept with those private records.

## Earlier successful fresh-stack steps

1. PASS: waited for slot 1 to be free and load below six for five minutes, checked
   every 30 seconds. The final quiet interval lasted 329 seconds. Slot 2, the live
   pilot, was excluded. No other slot-1 package was running.
2. PASS: claimed slot 1 explicitly. Ran `up.sh --fresh --id 1` and
   `status.sh --id 1`. The standard startup browser, access, upload, lifecycle,
   spending, sign-out and replay checks passed. Host listeners stayed on loopback.
3. PASS: signed in as the ordinary member and opened their own assistant chat.
   Sent the terminal request at 1280 px, then at 390 px on the same install.
4. PASS: inspected the completed computer view at both widths. The API key,
   bearer token, session secret, JWT and private-key block were hidden. The plain
   protection note and ordinary first line were readable.
5. PASS: saved a screenshot through the view, reloaded the chat and reopened the
   preview at each width. Both previews showed the same filtered desktop,
   including the ordinary final line.
6. PASS: a signed-out computer-view request returned HTTP 403.
7. PASS: copied 16 host logs, seven Compose logs and four computer logs before
   teardown. Ran `down.sh --id 1`; `status.sh --id 1` reported free. Slot 2 and
   the owner stack were untouched.

| Width | Completed computer view | Saved screenshot after reload |
| --- | --- | --- |
| 1280 px | [Masked output](completed-view-1280.png) | [Saved preview](saved-screenshot-1280.png) |
| 390 px | [Masked output](completed-view-390.png) | [Saved preview](saved-screenshot-390.png) |

[Browser results](results.json) record captures and the signed-out refusal.
Visual inspection supplies the masking verdict. The phone view uses actual-size
zoom and crops the lower terminal lines. Its saved preview shows the whole desktop.

## Capture limits and harness notes

The early 1280 px pictures show the idle terminal before command output arrived.
The early phone pictures show filtered output. Browser pictures alone therefore
do not prove the Running state at 1280 px. The real native fixture separately
checks visible output before process exit, and passed twice against this image.
Completed views and saved previews passed at both widths.

The masking browser driver passed on its only run. A separate image inventory
check initially expected three computers. The standard budget journey creates a
fourth; the corrected check required all four to be running on the verified image.
No browser step was repeated and no product code or timeout changed for that check.

An earlier startup was stopped before the masking browser driver ran. A further
byte-split colour test had exposed a product problem, so the image was rebuilt
before the fresh install above. Logs from that cancelled startup were copied before
teardown. It was a product-change restart, rather than a harness reinstall.

The startup driver also produced 21 captures for its other checks. They were kept
outside the repository, and only those generated changes were restored afterwards.

## Source checks

- PASS: 85 focused terminal tests twice against the verified installed image.
  Runs took 42.38 and 37.47 seconds. They cover split control text, filtered history,
  EOF, command environment changes, short values and repeated hidden notices.
  A 64 MiB chunk completes within a 128 MiB heap and releases the next ordinary line.
- PASS: workspace, package and dev-stack typecheck; computer typecheck repeated
  after the final output-filter change. Event catalogue, Knip, changelog, Markdown
  and changed-file ESLint passed.
- PASS: production Dockerfile build, installed-source and filesystem checks,
  all 400 image components and the package licence gate. Reviewed component
  records are unchanged.
- PASS: the two operator document contract tests twice after repairing a removed
  release-note input. Their maintained-document assertions remain unchanged.
- NOT RUN locally: full root suite, full publishing script and a saved full
  application-image check. No application image was built here. Earlier MCP wire
  probes R2 and R7 failed on branch and unchanged main and were not repeated.

[Fix details and check table](fix-round-2.md) record the failing tests and fixes.
[Earlier check record](checks.json) and [first CI fix record](fix-round-1.md) retain
the earlier work. The 6 December journey passed on the previous image.

Raw files stay outside the repository: `startup.log`, `masking-journey.log`,
`computer-images.log`, `status-before-mask.log`, `status-after-mask.log`,
`teardown.log`, service logs and the startup captures. Large scanner output and
all failure logs also stay there. No real credential was printed or real model used.
