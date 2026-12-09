# Model access

Journey on a fresh dev stack: PASS

Date: 9 December 2026. Runtime source: `516e4e2cd`.
The later image-record update changed no running code or image.

## What passed

The journey ran once on a fresh secondary stack in slot 1. Its startup checks
passed, and every service was healthy before the model-access steps began.
The free stand-in provider was used throughout. Real-provider spend: 0 cents.

At both widths, the admin granted `gpt-6.1-sol` through Models & providers.
The member sent a message and received a reply. The runner checked the saved
computer turn and confirmed that it named the selected model.

At 1280 px, the admin removed both the member grant and the Budget journey group
grant. The next member message showed one sentence:
“You no longer have access to this model. Ask an admin.”
At 390 px, the group grant stayed removed. The admin granted and then removed
the member grant again. The next message showed the same sentence.
The reply area showed no generic “Reply failed” line.

| Width | Grant | Selected-model reply | Removal | Plain refusal |
| --- | --- | --- | --- | --- |
| 1280 px | [PASS](screenshots/admin-grant-1280.png) | [PASS](screenshots/member-reply-1280.png) | [PASS](screenshots/admin-remove-1280.png) | [PASS](screenshots/member-refusal-1280.png) |
| 390 px | [PASS](screenshots/admin-grant-390.png) | [PASS](screenshots/member-reply-390.png) | [PASS](screenshots/admin-remove-390.png) | [PASS](screenshots/member-refusal-390.png) |

The screenshots were checked at both widths. The refusal is visible and fits
within the page. Email text and credential inputs were masked by the runner.
No harness retry or reinstall was needed during this journey.

## Fresh stack and cleanup

Before claiming slot 1, I checked it about every 30 seconds. It was first occupied,
then free. The one-minute load stayed below 8 for more than three minutes before
the claim. Slot 2 is the live pilot and was excluded from the slot checks.
It was not used or changed.

After the source checks and image build, I stopped heavy work and checked the
startup condition again. The claimed slot was idle, and no packaged installation
was running in slot 1. The load stayed below 8 for more than three minutes.
Startup began after that check. The supplied Zitadel key was passed by file path.

The commands used slot 1 explicitly:

```sh
infra/dev-stack/claim.sh --id 1
nice -n 10 infra/dev-stack/up.sh --fresh --id 1
infra/dev-stack/status.sh --id 1
DEV_STACK_ID=1 nice -n 10 node --experimental-strip-types infra/dev-stack/model-access-journey.ts
infra/dev-stack/down.sh --id 1
```

The runner completed both widths on the same fresh installation. Before teardown,
16 sanitised service logs were saved outside the repository; none was withheld.
The startup, journey and teardown logs are `up.log`, `journey.log` and `down.log`.
Slot 1 was stopped and released. The final status check reported `free`.

The startup harness also rewrote screenshots belonging to other journeys.
Before committing, 19 tracked screenshots were restored. Two new startup
screenshots were moved to the private receipt. Only this journey's screenshots
are included here.

## The fix and its checks

The gateway now names a confirmed model permission refusal with
`model_access_refused`. The computer keeps that short reason for the turn and
saves it in the failed-turn report. The chat uses it to explain lost access.
The refusal still holds no money and sends nothing to the provider.
No retry or replacement model was added.

The failing tests were committed first in `681425f66`. They reproduced the lost
reason in the computer and the generic failure shown by the chat. A real gateway
test also reproduced the missing reason after a model grant was removed.
Its first setup attempt needed this checkout's pinned test binaries; the test
then failed for the missing reason as expected.

- PASS: 76 computer, permission and chat-state tests on each of two final runs.
- PASS: three gateway and saved-report tests on each of two runs. The gateway
  refusal-marker assertion also passed twice.
- PASS: disabling the permission guard made all eight permission tests fail and
  made the gateway test fail with HTTP 200 where it required HTTP 403.
  The guard was restored before qualification.
- PASS: all workspace and infrastructure typechecks. The final chat helper cleanup
  was checked again in the web and server workspaces.
- PASS: event catalogue; all 179 event types agree.
- PASS: knip, changelog lint, scoped ESLint with no warnings, and markdownlint.
  The infrastructure runner was checked with the same lint rules and its own
  TypeScript project.
- PASS: dependency checks on changed product source. A circular type import found
  during cleanup was removed; the helper returns an activity record directly.
- PASS: computer image build, source contents, 400-component licence review and
  the focused bridge fixture. The shared failure reasons also matched the image.
- PASS: package licence checks for all eight image roles after synchronising the
  package records with the checked computer image. The licence inventory itself
  was unchanged. CI had caught the stale package pin before that correction.
- PASS: public privacy and secret scans before the source pushes.

The computer image ends in digest
`f9a01659274957869bf9e54aedde1a18827605358531b4a1ccbbf68827a0ccf9`.
Its small checked-image record is [computer evidence](../../../apps/computer/evidence.json).
Raw inventories and logs remain in the private task receipt.

## Earlier evidence

Run 4 found the original failure at 1280 px. Grant and reply passed, but removing
the member and group grants produced “Reply failed” and “Didn't complete · nothing
was repeated”. Its 390 px steps were NOT RUN. The
[earlier member failure](screenshots/member-failure-1280.png) records that finding.

Earlier attempts either could not meet the startup load rule or failed during
startup qualification. The
[earlier startup failure](startup-chat-failure.png) belongs to one of those attempts.
Those attempts did not qualify the model-access journey.

## Review fixes and checks

The later fixes leave the behaviour shown above unchanged. This round did not
start a dev stack or rerun the journey. The earlier fresh-install PASS still
applies to the grant, reply, removal and refusal steps at both widths.

Tests were committed first in `5aaef05dc`. The unreadable-response test failed
because no diagnostic was written. The fix in `0233f3a10` logs the operation and
safe parse error type as structured JSON. It logs no response bytes or raw error
message. The requested refusal conditionals now use braces and separate statements.

- PASS: 12 new combined-denial cases cover denied or unavailable membership,
  assistant access and conversation access beside either model permission denial.
  They check both the public response body and the internal refusal reason.
- PASS: removing only `generalPermissions.every(permissionAllowed)` made all
  12 new cases fail, with 24 assertion failures. The original eight cases still
  passed. The guard was restored before the final checks.
- PASS: 62 computer and authority tests on each of two final runs, plus
  34 chat-state tests on each of two web runs.
- PASS: all workspace, package and dev-stack typechecks; event catalogue; knip;
  changelog lint; changed-file ESLint without warnings; markdownlint; dependency checks.

The optional test and journey style finding was skipped under the owner's
8 December rule.

The first CI run after these fixes failed the package licence check because the
computer image record still covered the earlier source. A separate image was
built from `b1a721bb4`, without changing a running stack. Its source-content check,
104-file notice check, 400-component licence review and focused bridge fixture
passed. The licence inventory was byte-for-byte unchanged. The template and
package records now name the checked image whose digest ends in `4a6c2f917d`.
Raw records are `image-build.log`, `contents.log`, `notice-completeness.log`,
`licences.log` and `bridge-capabilities.log` in the private task receipt.
