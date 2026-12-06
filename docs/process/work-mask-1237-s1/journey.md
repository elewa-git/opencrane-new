# Terminal output masking

Journey on a fresh dev stack: PASS

On 6 December 2026, an ordinary member asked their assistant to print a dummy API
key, bearer token and session secret in its terminal. The computer view and a saved
screenshot showed `[hidden]` in place of the values. Both showed the plain note,
“Some output is hidden to protect secrets.” Ordinary output stayed readable.

The run used fresh secondary slot 1, source
`84f64e9a8c1a81402a2714c0d6b01c5afff22822`, rebased onto `a23892bf7`.
The computer image was
`sha256:b975a117a9525312ab72eb6aac785c7488424a8f33685958ab65dcda78e6e39a`.
Only the screenshot preview selectors in the journey harness changed during the run.
The free model stand-in ran the real terminal command. No real credential was
printed or real model used; spent 0 cents.

## Fresh-stack steps

1. PASS: waited for slot 1 to be free and load to stay below six for five minutes.
   Slot 2, the live pilot, was excluded throughout.
2. PASS: claimed slot 1 explicitly and ran `up.sh --fresh --id 1` and
   `status.sh --id 1`. All three computers became Ready. The standard startup
   browser, live-view, upload, suspension, access and replay checks passed.
3. PASS: signed in as the ordinary member and opened their own assistant chat.
   Sent the terminal request at 1280 px and again at 390 px on the same stack.
4. PASS: inspected the computer view at both widths. The API key, bearer token and
   session secret were hidden. The protection note and ordinary output were readable.
5. PASS: saved a screenshot through the computer view, reloaded the chat and opened
   its preview at each width. Inspected both previews and confirmed the same masking.
6. PASS: a signed-out computer-view request returned HTTP 403.
7. PASS: copied screenshots and service logs before teardown. Ran `down.sh --id 1`;
   slot 1 reported free afterwards. Slot 2 and the owner stack were untouched.

| Width | Computer view | Saved screenshot after reload |
| --- | --- | --- |
| 1280 px | [Masked output](completed-view-1280.png) | [Saved preview](saved-screenshot-1280.png) |
| 390 px | [Masked output](completed-view-390.png) | [Saved preview](saved-screenshot-390.png) |

The phone computer view uses its actual-size zoom. It shows the protected values
and ordinary first line; its viewport crops the lower terminal lines. The saved
preview shows the whole desktop, including the ordinary final line.
[Browser results](results.json) record captures and the signed-out refusal;
visual inspection supplies the masking verdict.

## Harness retry

The first focused attempt reached the masked 1280 px view and saved its screenshot.
It then timed out looking for an `Open` button. Screenshot cards use `Open preview`
and the file name labels their dialog. The harness now uses those existing names.
The observed failing attempt preceded this small selector correction. The retry
passed on the same stack. No product code, guard, timeout or assertion was weakened.
Startup and service logs were copied before the retry and before teardown.

Raw logs remain outside the repository: `startup.log`, `masking-journey.log`,
`server.log`, `computers.log`, `dispatcher.log` and `teardown.log`. The first harness
attempt and its failure screenshot are retained separately there.

## Source checks

- PASS: 49 focused terminal tests twice against the pinned installed image.
- PASS: 59 CI grouping and real Docker context tests twice; nine model fixture
  tests twice; four package image source checks twice.
- PASS: workspace, package and dev-stack typecheck, event catalogue (179 types),
  Knip, changelog, Markdown, changed-file ESLint and package licence checks.
- NOT RUN: web tests and build; this branch changes no web source.
- NOT RUN: a full saved application image layer check; no application image was
  built in this task. The four source checks and real Docker context checks passed.

The initial terminal test command used a cluster-only registry hostname from the
host. Its three Docker cases could not start. Selecting the same digest from the
local image store resolved the harness error; both prepared runs passed.
An initial image-layer command lacked its required saved archive. The four source
checks passed when selected explicitly; saved-image checks remain NOT RUN.

[Earlier check record](checks.json) and [CI fix receipt](fix-round-1.md) retain the
previous work. Earlier fresh starts were refused by a volume-size admission rule;
the main-branch fix included by this rebase cleared that refusal. Earlier MCP wire
probes R2 and R7 failed with both branch and unchanged main source; this task did not
repeat or change them. The [installed-image fixture](native-fixture.png) is separate
from the fresh-stack browser evidence above.
