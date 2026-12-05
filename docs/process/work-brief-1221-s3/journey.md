# Personal Memory with shell and files

Journey on a fresh dev stack: FAIL

The tested package used `9d9bdd523cb56aa51443d0c46b9ad9443e2e8c11`. Its CI and both
package approvals passed. The first personal Memory turn stayed at “Folding…” for
120 seconds. The server recorded a bridge refusal before any model call for that turn.
The computer parser rejected the approved persona on a restricted personal turn.

The fix is in `3817df415a120f0d78da88e149acedc600d8821a`. Its new regression test was
seen failing before the fix. The rebuilt computer passes its installed-source,
licence and native protocol checks. A journey with that image is **NOT RUN** while
the updated package waits for exact-commit CI and image approvals.

## Steps seen in the browser

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Finish welcome after accepting the invitation and approving Aster | PASS | PASS |
| Save the preferred note label in personal Memory | PASS | NOT RUN |
| Ask a new personal chat to use that label and run Python file work | FAIL: no reply | NOT RUN |
| Check the fact, Aster name, shell work and reply after reload | NOT RUN | NOT RUN |
| Check the plain refusal when keys are not private | NOT RUN | NOT RUN |

The saved preference was “My preferred label for project note files is Juniper-742.”
The later prompt supplied neither that label nor the assistant name. It asked Python
to write and read a note and calculate 17 times 23. The request kept the default mode;
it did not switch Memory off. No failed model request was sent again.

Screenshots: [approved persona](persona-approved-1280.png),
[welcome at 1280 px](welcome-complete-1280.png),
[welcome at 390 px](welcome-complete-390.png),
[saved Memory receipt](memory-saved-1280.png),
[stalled personal turn](memory-stalled-1280.png).

## Fresh installation and cleanup

Only slot 1 was claimed. Slot 2 and its pilot forwarder were not changed.
The passing claim checks recorded at least 300 quiet seconds, more than 100 GB free,
and DiskPressure false. Other tasks held slot 1 during several waits.

The first preparation failed because a reclaimed slot still held an older backup-key
file. No service pods started. Full teardown removed the owned directory before the
next claim. The second and third packages used new namespaces and volumes.

Two collector errors interrupted the browser work before the Memory turn: an idle
budget request lost its connection, and an asynchronous wait did not wait for the
welcome status. A later selector also failed on the unsaved Memory form. These were
fixed in the collector. The third install's completed welcome was then checked in
the browser before continuing. Nothing was stored twice.

Startup and service logs and screenshots were copied before teardown. All installs
owned by this task were removed with `package-down --id 1` and `down.sh --id 1`.
The owned forwarders exited. Raw logs remain outside the repository, including
`attempt-1-package-private-prepare.log`, `attempt-2-services`, and
`attempt-3-memory-services`.

The package used the documented `accepted-dev-box-366` host exception because this
development host has swap. The fleet marker was unset only for private provider
preparation, real-provider installation and the real-provider browser commands,
under the owner's standing allowance. Static Memory editing made no model call.

Spending across the two running installs: **2 euro cents**, with **0 cents reserved**.

## Checks

- PASS: changed computer tests twice, 18 tests per run; 22 combined configuration tests.
- PASS: 8 native protocol tests against the rebuilt image and its personal Memory smoke check.
- PASS: installed-source checks; 400 of 400 runtime components accepted by the licence gate.
- PASS: full typecheck, final computer typecheck, event catalogue, knip, changed-file
  ESLint, Markdown and changelog checks.
- PASS: earlier server Memory, key and member-isolation tests; web tests and build.
- PASS: package licence checks, four source-review tests and 14 native-helper checksum tests.

The full package-layer check belongs to the new package approval run. Reply storage,
the report journal and egress remain unchanged. The stalled turn did not prove a
reply-saving failure.
