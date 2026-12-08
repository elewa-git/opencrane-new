# Conversation lifecycle journey

Date: 8 December 2026. Product source: `dc635a47e2c9e6ac668f0456a2ea8d664874a30a`.

Journey on a fresh dev stack: **NOT RUN**.

## Admission

The owner's One Journey at a Time rule requires the spare slot to be free and the
one-minute load to stay below 6 for five minutes before claiming a stack.
The admission wait lasted about two and a half hours after CI passed. The
one-minute load did not stay below 6 for five minutes. Slot 1 was also claimed
by another task and had a running dev stack at the final checks. Startup was
not safe within this task's 3.5-hour limit.

This task did not claim or start a stack. Slot 2 is the live pilot and was not
queried or changed. No guard or fleet setting was bypassed.

The private admission record is `convs88-wait.log`. Raw logs remain outside this
repository. There are no journey screenshots because the browser has not run.

## Planned browser steps

These steps are **NOT RUN**, at both 1280 and 390 px:

1. Finish welcome using the existing persona approval helper.
2. Start two separate chats and resume the first from the conversation list.
3. Archive the first, reload, and find it in Archived with its composer available.
4. Open the second from Recent, cancel its close review, then close it.
5. Reload and check that only the second is closed and read-only.
6. Check that a missing conversation shows no saved messages.
7. Use two group fixtures with the member as creator and the Owner as participant.
   Check that the Owner has no close action while the creator is active.
8. Remove the creator through People. Close each group from the list, then reload
   and check its read-only state.

No real model has been called by this task. No development stack needs teardown
because none has been claimed.

## Own checks

All tests and checks ran under `nice -n 10`. Database fixtures used the shared
disposable test database. No full root test suite ran.

| Check | Result |
| --- | --- |
| Tests first | PASS: Owner/Admin closure failed with 403; the list hid the action. A later race test failed with 503 instead of a refusal or conflict. Both failures were observed before their fixes. |
| Existing HTTP chat tests | PASS: all 50 passed in both targeted runs. |
| New closure tests | PASS: all eight passed in the combined 58-test run and again separately. They cover roles, active creator refusal, content privacy, duplicate close, list action, other modes, missing ids, saved demotion and membership races. |
| Full typecheck | PASS, including package and dev-stack TypeScript. |
| Final server typecheck | PASS after the conflict response fix. |
| Event catalogue | PASS: 179 event types agree. |
| Knip | PASS; two existing configuration hints. |
| Changed-file ESLint | PASS, with no warnings. |
| Changelog | PASS. |
| Markdownlint | PASS, including this receipt. |
| Recorded whole-stream reads | PASS: 303 known reads and five rebuild reads; none added. |
| Size debt | PASS; one parameter-count allowance removed. |
| Web tests and build | NOT RUN separately; no web source changed. |
| Independent review | NOT RUN by this task. |
| CI | PASS on product commit `faa212bfc493302ae64f20812b553aaba6cf3c94` after one rerun. |

Private check logs are named `convs88-tests1.log`, `convs88-tests2.log`,
`convs88-tests3.log`, `convs88-typecheck.log`, `convs88-server-typecheck-final.log`,
`convs88-events.log`, `convs88-knip.log`, `convs88-eslint-final.log`,
`convs88-changelog.log`, `convs88-markdown.log`, `convs88-reads.log` and
`convs88-debt.log`.

## Make it right

The change reuses saved membership and role checks, the existing close event and
conditional append, and the existing close review. The new group permission file
keeps the exception separate from ordinary participant access. It grants no chat
reading or file rights. The list helper now has five parameters instead of six.
The existing HTTP fixture moved into test support so both test files share it.
No dependency, event field, database rule or screen was added.

Shipped code: **90 added plus deleted lines**.

## Work log

1. Read the issue and its comments. The remaining decision permits Owner/Admin
   closure after a group creator is removed from the installation.
2. Commit the failing permission tests, then the failing membership-race test.
3. Enable the rule in the existing close command and list action. Keep role and
   creator changes inside the existing two-second write check.
4. Run the checks and wait for CI. Wait for a safe slot and quiet host. Keep
   NOT RUN when the host or spare slot does not meet the admission rules.

Live behaviour remains unqualified. This receipt makes no capability completion
or independent review claim.
