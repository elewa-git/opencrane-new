# Conversation lifecycle journey

Date: 8 December 2026. Product source: `aca467b347bd2db6b5d39c141f510a8395b8d788`.

Journey on a fresh dev stack: **NOT RUN**.

## CI and admission

CI and `ci-ok` passed on the pushed product commit. All four test shards,
the browser and image fixtures, and the checks job passed.

The earlier admission attempts did not start a stack. On this run, the one-minute
load stayed below 8 for three minutes, slot 1 was free, and no `package-*` stack
was running. The guarded claim for slot 1 succeeded. Slot 2, the live pilot, was
not used.

## Fresh stack startup

The fresh stack passed owner setup, provider setup and website readiness. Its
startup then ran the built-in `infra/dev-stack/journey.ts` check. That command
exited with an error, so `up.sh --fresh --id 1` failed. The saved error names the
failed command but gives no assertion or cause. The private diagnostic contains
event summaries through the budget checks, but does not identify the failure.
The available evidence does not confirm a product defect.

The requested conversation journey did not start. No browser action from this
slice was run at either 1280 or 390 px.

## Requested steps

These steps are **NOT RUN**:

1. Finish welcome with `approvePersona()`.
2. Start two chats, resume the first, and reload to check both.
3. Archive one chat and reload to check its state.
4. Close the other chat and reload to check its state.
5. If the PR's group case is available, remove the creator and close the group
   as an Owner or Admin, then reload to check its read-only state.

## Cleanup and private files

The task copied the startup and service logs, the qualification diagnostics and
the startup screenshots to its private receipt before teardown. The screenshots
contain private-text test data, so they are not included in this public receipt.
The raw files are named `failure.log`, `last-error.log`,
`qualification-failure.log`, `integration-row-failure.json` and the service log
files. They remain outside the repository.

`infra/dev-stack/down.sh --id 1` completed. A final status check reported slot 1
free. Slot 2 and its live pilot were not touched.

## Other checks

| Check | Result |
| --- | --- |
| CI on product commit | PASS |
| `ci-ok` on product commit | PASS |
| Fresh stack startup | FAIL: built-in startup journey command exited without a useful cause |
| Conversation lifecycle journey | NOT RUN |
| Teardown and final slot status | PASS |
| Independent review | NOT RUN by this task |

No product code changed during this qualification attempt. The branch contains
90 added plus deleted shipped-code lines. The change reuses saved membership and
role checks, the existing close event and conditional append, and the existing
close review. It adds no dependency, event field, database rule or screen.

## Work log

1. Waited for CI and `ci-ok` on the pushed head.
2. Waited for the relaxed load rule and the non-pilot slot, then claimed slot 1.
3. Started a fresh stack. Its built-in startup journey failed without recording
   the underlying assertion.
4. Copied logs, diagnostics and screenshots to private storage before teardown.
5. Released slot 1 and left the live pilot untouched.
