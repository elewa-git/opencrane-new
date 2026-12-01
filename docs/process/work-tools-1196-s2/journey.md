# Add-on requests

## Fresh-stack journey: PASS

Source commit: `88a3a10cad7be2ea2168d0f1a781574d0e0c41f2`.

On 1 December 2026, a fresh secondary stack passed the complete browser journey
at 1280 px and 390 px. Slot 1 was claimed after five continuous minutes with
load below 6 and no other qualifying secondary journey. The live pilot was
excluded from that wait and left alone.

The owner claimed the new silo and invited a member and an admin through real
sign-in. The existing journey fixture supplied a tool named Team calendar. The
admin reviewed and published it through the normal authenticated APIs. All
request forms, decisions and outcome links were then used through Playwright
against the running website. No ID was typed. The free stand-in was used;
model spend was 0 cents.

## Browser steps

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Member requests two add-ons from My tools | [PASS](requests-1280.png) | [PASS](requests-390.png) |
| Admin sees the requester and request time in Integrations | [PASS](admin-queue-1280.png) | [PASS](admin-queue-390.png) |
| Admin declines one with a reason and links a reviewed tool as Added | [PASS](admin-decided-1280.png) | [PASS](admin-decided-390.png) |
| Member sees both outcomes and follows the added tool link | [PASS](outcomes-1280.png), [tool](linked-tool-1280.png) | [PASS](outcomes-390.png), [tool](linked-tool-390.png) |
| Non-admin decision is refused and Integrations shows its access refusal | [PASS](non-admin-refused-1280.png) | [PASS](non-admin-refused-390.png) |
| Another member's personal request list stays empty | PASS | PASS |

At each width the member requested Calendar and Stock. The admin declined Stock
with “Use the existing stock system” and marked Calendar as Added by choosing
Team calendar from the list. The member saw both outcomes and opened the tool.
The decision attempt from the member's authenticated browser returned HTTP 403
with `admin_required`. That member also saw the Integrations access refusal.
The other member's own request endpoint returned an empty list. Every screenshot
check also found no horizontal page overflow. [The small result file](result.json)
records the browser steps.

Screenshots were copied out of the slot before teardown. Startup and service
logs were saved privately as `startup.log` and files in `service-logs`.
The Docker log copy was withheld because its redaction check refused a structured
secret field. Application and pod logs were retained. After teardown, a second
guarded down command and a status check both reported `free`. No slot 1
containers or Kubernetes namespaces remained.

## Source checks

| Check | Result |
| --- | --- |
| Changed backend tests, tool-list regression and event checks, twice | PASS — 633 tests each run |
| Changed web tests, twice | PASS — full web suite and a 67-test focused repeat |
| Full web suite | PASS — 1,711 tests in 95 files |
| Production web build | PASS |
| Full typecheck, including package and dev-stack code | PASS |
| Event catalogue | PASS — 177 event types |
| Knip | PASS — two existing configuration hints |
| ESLint on changed code | PASS — no warnings |
| Changelog, Markdown, README, whole-stream-read and lint-debt checks | PASS |
| Public privacy and secret scans | PASS — staged receipt and source commit range |

All test, lint, typecheck and build commands used `nice -n 10`. No full root
suite was run. The build retained existing Mermaid, CSS-budget and noVNC warnings.

The first test commit, `24934e5eb`, failed because the request POST returned 404.
The event identity test also failed before the actor and stream checks were added.
Temporarily removing the admin checks made the refusal test fail on HTTP 200
instead of 403. Removing the personal-list filter made the privacy test return
another member's requests. Both checks were restored before the passing runs.
Further failing tests pinned
PostgreSQL-safe text, a refused invalid-event result, and late queue reads after
an access refusal. The existing text guard and abort controller now cover them.

A full web attempt under heavy host load timed out in the unchanged long-reply
Markdown test. The final full suite and focused repeat used two workers and passed.
No test timeout was changed.

## Cleanup

The two pages share one request panel. The browser and server share the event
field checks. Both writes use one append helper and the existing membership
checks. Reads check membership once after loading. The route's status and origin
checks are small named functions. Request decisions read one saved event and
reuse the existing tool-review check. No dependency or whole-stream read was added.

The journey source changed 563 lines of shipped code, counting additions and deletions.

## Earlier fresh startup: FAIL

The first fresh startup on 1 December stopped before the browser opened. The
gateway pod could not be scheduled because the node had a disk-pressure taint.
The taint was already present before this build started. The startup error,
`failure.log`, `last-error.log` and `scheduling.log` were saved privately before
slot 1 was stopped. The first collector missed Docker service logs. It was
corrected to collect and redact Docker and pod logs before the next teardown.

Unused image caches and old package-runner caches were cleared. The node then
reported healthy. Cache cleanup left running workloads and volumes in place.
The slot and load wait was restarted before another fresh attempt.

## Review fixes

Source commit: `e4625f48b`.

The branch was rebased onto `origin/main` successfully. Product behaviour is
unchanged. The fresh-stack journey above remains PASS. A new journey is NOT RUN
because this round adds a test, moves test setup and expands code for readability.

The controlled race test starts with a current tool review. It saves a tool
change after the model accepts that review and before the real conditional
append. Removing only the tool sequence recheck made the test fail: the server
returned HTTP 200 and saved the decision. With that recheck restored, it returns
HTTP 503 with the underlying “Reviewed tool changed” error. The request stream
stays at its earlier position and its read table still has no decision.

The test was committed first. The shared database, projection, app and session
setup now lives in `apps/server/test/support/addon-requests.ts`. Existing route
tests use it. Refusal branches use braces, chained calls use named steps, and
a comment explains why membership and the selected tool review must remain
current when the event is appended. No access or input check was weakened.

The slice now changes 633 lines of shipped code. No dependency was added.

| Check for these fixes | Result |
| --- | --- |
| Backend route and event tests, twice on the final code | PASS — 6 tests each run |
| Changed web tests, twice | PASS — 4 tests each run |
| Full typecheck, including package and dev-stack code | PASS |
| Changed-file ESLint | PASS — no warnings |
| Event catalogue, Knip and changelog | PASS |
| Whole-stream-read and lint-debt checks | PASS |
| Markdown | PASS |
| Public privacy and secret scans | PASS |

All test, lint and typecheck commands use `nice -n 10`. Backend tests use the
shared disposable PostgreSQL database and real NATS and OpenFGA fixtures.
No full root test suite or secondary dev stack was started for this round.
