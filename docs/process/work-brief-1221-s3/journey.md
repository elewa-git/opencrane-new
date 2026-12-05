# Personal Memory with shell and files

Journey on a fresh dev stack: FAIL

The latest tested package used `d552357796aba61ff0891b9142fd9bf42dc67118`.
[CI](https://github.com/elewa-git/opencrane-new/actions/runs/47543761275),
[application approval](https://github.com/elewa-git/opencrane-new/actions/runs/47543834519)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/47543838354)
passed for that exact commit. Both approval artifacts were present and unexpired.

The member finished onboarding, approved Aster and saved a preference. The fact was
visible at both widths. The later personal Memory request failed after six seconds.
The computer recorded `model_error`. The server saved the computer start, but no
Memory preparation or load. The computer saved no model-execution record.
No model request was sent again.

Source inspection found an access-setup gap. Initial loading still requires a
published Memory tool policy and explicit Memory grants for the member and assistant.
Fresh onboarding creates model grants, but not that Memory setup. The initial-load
tests supply it explicitly. Deciding how a fresh installation supplies those grants
needs an owner decision. The narrowed change does not silently remove these checks.
The saved failure does not identify the exact failed access check.

An earlier package at `9d9bdd523cb56aa51443d0c46b9ad9443e2e8c11` stalled before
admission because its computer parser rejected the approved persona. Failing-first
commit `f4ac0463d` pinned that failure. Fix `3817df415` and the rebuilt image removed
that refusal: the latest journey saved a computer start.

## Steps seen in the browser

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Finish welcome after accepting the invitation and approving Aster | PASS | PASS |
| Save and view the preferred note label in personal Memory | PASS | PASS |
| Ask a new personal chat to use that label and run Python file work | FAIL: model_error | NOT RUN |
| Check the fact, Aster name, shell work and reply after reload | NOT RUN | NOT RUN |
| Check the plain refusal when keys are not private | NOT RUN | NOT RUN |

The saved preference was “My preferred label for project note files is Juniper-742.”
The later prompt supplied neither that label nor the assistant name. It asked Python
to write and read a note and calculate 17 times 23. The request kept the default mode;
it did not switch Memory off. No failed model request was sent again.

Screenshots: [approved persona](persona-approved-1280.png),
[welcome at 1280 px](welcome-complete-1280.png),
[welcome at 390 px](welcome-complete-390.png),
[saved Memory at 1280 px](memory-saved-1280.png),
[saved Memory at 390 px](memory-saved-390.png),
[latest failed reply](reply-1280.png),
[earlier stalled personal turn](memory-stalled-1280.png).

## Fresh installation and cleanup

Only slot 1 was claimed. Slot 2 and its pilot forwarder were not changed.
The passing claim checks recorded at least 300 quiet seconds, more than 100 GB free,
and DiskPressure false. Other tasks held slot 1 during several waits.

The first preparation failed because a reclaimed slot still held an older backup-key
file. No service pods started. Full teardown removed the owned directory before the
next claim. The second, third and fourth packages used new namespaces and volumes.
The final claim recorded 331 quiet seconds, 102.9 GB free and DiskPressure false.

Two collector errors interrupted the browser work before the Memory turn: an idle
budget request lost its connection, and an asynchronous wait did not wait for the
welcome status. A later selector also failed on the unsaved Memory form. These were
fixed in the collector. The third install's completed welcome was then checked in
the browser before continuing. On the fourth install, resizing from desktop left
the collector checking the old panel state. It now waits for the mobile panel state
before opening it. The continuation read the existing fact at both widths and made
the install's first Memory chat request. Nothing was stored twice.

The failed reply was captured before the collector hit another panel selector error.
That later error did not cause the saved `model_error` or hide a passing reply.

Startup and service logs and screenshots were copied before teardown. All installs
owned by this task were removed with `package-down --id 1` and `down.sh --id 1`.
The owned forwarders exited. Raw logs remain outside the repository, including
`attempt-1-package-private-prepare.log`, `attempt-2-services`, and
`attempt-3-memory-services`, and `attempt-4-final-services`. The final install's
conversation, computer and report summaries were also copied before teardown.
Slot 1 reported free after teardown.

The package used the documented `accepted-dev-box-366` host exception because this
development host has swap. The fleet marker was unset only for private provider
preparation, real-provider installation and the real-provider browser commands,
under the owner's standing allowance. Static Memory editing made no model call.

Spending across the three running installs: **3 euro cents**, with **0 cents reserved**.
The latest install spent 1 cent on provider setup and welcome. Its failed personal
Memory turn reached no saved model execution and added no charge.

## Checks

- PASS: changed computer tests twice, 18 tests per run; 22 combined configuration tests.
- PASS: 8 native protocol tests against the rebuilt image and its personal Memory smoke check.
- PASS: installed-source checks; 400 of 400 runtime components accepted by the licence gate.
- PASS: full typecheck, final computer typecheck, event catalogue, knip, changed-file
  ESLint, Markdown and changelog checks.
- PASS: earlier server Memory, key and member-isolation tests; web tests and build.
- PASS: package licence checks, four source-review tests and 14 native-helper checksum tests.

The exact-commit application approval also passed the full package-layer check.
Reply storage, the report journal and egress remain unchanged. Neither failed turn
proved a reply-saving failure. The 390 px turn, retained reply and live key refusal
remain NOT RUN. This slice is not ready to merge.
