# Test helper style check

Journey on a fresh dev stack: NOT RUN

Date: 29 November 2026. Fresh CORE will run on slot 1 after the source checks
and the image approvals for the pushed product commit pass. Slot 2 holds the
live pilot and is excluded from the wait and all stack commands.

## Source checks

The baseline passed 23 tests in four files before editing. An earlier attempt
failed because the gateway tool directory had not been linked into this worktree.
That attempt was stopped. The missing link was added, without changing code.

The affected tests, package checks and typecheck are running. Changed-file ESLint
passes for the application and library helpers. Infrastructure files are outside
the repository ESLint scope. A separate size check covers those files too.
The event catalogue agrees on 175 event types. Knip passes with its two existing
configuration hints. No web source or web test helper changed.

The first real native-output check timed out during fixture startup while other
local checks were running. Its cause is being checked. No timeout or assertion
has been changed.

## Code cleanup

Approval setup now has separate named functions for the HTTP reader, tool policy
and raw requests. The helper imports the existing `RetainedCall` type. The viewer
helper has named member and computer setup steps and a named cleanup function.
The sign-in provider fixture separates requests for applications, people and keys.
Computer and restore helpers use explicit branches and named inputs. Model
selection fixtures reuse the existing connection event digest.

All test assertions, event values, exported names, retries and timeouts stay the
same. No production source, dependency or package responsibility changes. The
README contracts therefore stay the same. Existing tests pin behaviour; this
mechanical cleanup adds no new behaviour or failing regression test.

The size check found no new or changed function above its limits. The unchanged
`oauthSelectionFixture` still has six parameters and 92 counted lines; it is listed
for follow-up with its callers.

The [scope list](scope.json) records the historical window, remaining repairs and
files skipped because open pull requests change them. Raw logs stay on the box.
The worktree stays available for review. No independent review was run here.

## Fresh CORE

NOT RUN yet. No stack has been claimed by this worktree.
