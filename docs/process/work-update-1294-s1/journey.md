# Packaged in-place update repair

Journey on a fresh dev stack: NOT RUN

## Why the journey could not run

The original shell has `OPENCRANE_FLEET_TASK` set. The production update entrypoint
calls `requirePilotOperator`, which refuses every fleet marker, including an empty
one, before it reads the installation. This task requires keeping that marker and
honouring any development-stack guard. The marker was not removed or changed.

Calling the production `upgradePackage` entrypoint with `DEV_STACK_ID=1` confirmed
its refusal: "Fleet tasks cannot update or roll back a pilot." This ran before any
installation read or change. The raw output is in `journey-guard.log`. This confirms
the guard, not a successful package journey.

The required package install and update from the previous release could not be
qualified in this shell. No secondary slot was claimed or started. No teardown was
needed. The live pilot in slot 2 and the owner stack were not accessed.

| Required live condition | Verdict |
| --- | --- |
| Fresh secondary stack | NOT RUN |
| Install the previous release as a package | NOT RUN |
| Guarded update with no hand changes | NOT RUN |
| Models container stays Ready | NOT RUN |
| `/chat` returns HTTP 200 | NOT RUN |
| Browser journey at 1280 px and 390 px | NOT RUN |
| Browser screenshots | NOT RUN |
| Installed-scanner expiry refusal on a running package | NOT RUN |

There are no browser screenshots because no browser journey ran. No provider calls
were made, so the cost was zero euro cents.

## Steps and source checks

1. Read issue #1294 and the operator's read-only `events.jsonl`. The updater reused
   the old runtime Secret. Fresh preparation had added the Memory address there.
2. Commit the failing regression tests first. The old code omitted model defaults
   and accepted an expired installed scanner even though rollback would reject it.
3. Use `modelRuntimeSettings` for both preparation and updates. Both Helm update
   steps pass the complete result into the models container. Keep the runtime Secret
   reference and completed bootstrap Job unchanged.
4. Remove the installed-scanner expiry exception. Refuse before backup and again
   before Helm if the previous approval has less than an hour left. Keep its normal
   hash, release and expiry checks. Refresh must happen first; an older layout that
   cannot refresh needs an operator recovery plan.
5. Render a synthetic future setting through real Helm. Check that every setting
   reaches the models container and the bootstrap Job remains unchanged.
6. Temporarily omit `MEMORY_MCP_UPSTREAM`. All three model-mode tests fail on that
   exact setting. Restore the code. Temporarily bypass the installed-scanner check.
   The expiry-refusal test fails. Restore the code before the passing runs.

Preflight refusal is the smaller safe repair. Approval when installed does not make
an expired virus list safe for later uploads. The update now explains why rollback
would be unavailable before it starts. It still cannot promise rollback if an
operation outlasts the reserved hour; an unconfirmed rollback keeps the backup and
maintenance lock for recovery.

## Checks

| Check | Verdict | Evidence |
| --- | --- | --- |
| Focused package and existing chart tests | PASS | 350 tests |
| Final changed tests, first run | PASS | 66 tests |
| Final changed tests, second run | PASS | 66 tests |
| Public scanner refusal, after the logging cleanup | PASS | Two tests, twice |
| Deliberate missing-Memory change | PASS | All three mode tests rejected it |
| Deliberate scanner-check bypass | PASS | The expiry test rejected it |
| Full repository typecheck | PASS | Workspaces, package and development stack |
| Event catalogue | PASS | 179 event types agree |
| knip | PASS | No unused code finding; two existing configuration hints |
| Changelog and README checks | PASS | Branch note and current package guides |
| Supplemental ESLint | PASS | No errors or warnings on changed code |
| Markdown checks | PASS | All configured Markdown files |
| Public privacy and secret scan | PASS | No finding |
| Web tests and build | NOT RUN | No web code changed |

All tests, typechecks and lint commands ran under `nice -n 10`. No full root test
suite or local fleet batch ran. The first failing-test commit is `66d75bbcc`.
The operator log and all task logs were treated as read-only evidence or saved
outside the repository; no private pilot file was read.

The normal ESLint configuration excludes infrastructure. A temporary configuration
outside the repository applies the installed recommended JavaScript and TypeScript
rules, plus the existing size, complexity and parameter limits, to the changed code.
It reports no errors or warnings. No repository lint configuration or limit changed.
The chart regression has its own small test file rather than adding to the already
large chart test file. CI runs that file in its existing Node test job.

The runtime change adds and removes 54 lines in total, plus three lines in the CI
workflow. Tests, fixtures and documentation are excluded from that count. The
changed functions remain under 80 counted lines and five parameters. No dependency
was added. Both package guides and their detailed guides describe the current rules.

Raw command logs stay outside the repository. The public receipt contains no
credentials or private directory names. No independent review was run or claimed.
