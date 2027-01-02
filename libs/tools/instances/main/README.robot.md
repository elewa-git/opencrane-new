# Hosted instance operations

## Direct imports

Import these operations from `@opencrane/tools-instances`. Keep
`src/mcp-instance.ts` private to commands and worker observations.

| Subpath | Responsibility |
| --- | --- |
| `/commands` | Check the member or administrator before reading or stopping a run. |
| `/stop` | Stop the requested instance after checking its current run. |
| `/observation` | Check a worker registration or record an observation. |

## Stopping an instance

[stopMcpInstanceHandler](src/mcp-stop.ts) checks that the stored request
matches the event and current run, including its Pod identity. A missing or stale
request performs no work. After Isolation stops the workload the handler checks
again before saving its absence. It rechecks after a conflicting append, up to
three attempts. [The Kubernetes tests](../../../../apps/ops/test/tools/cluster/mcp-personal-k3d.test.ts)
require a claimed secondary slot and `MCP_PERSONAL_K3D=1` for live workloads.

## Instance access

[Members and administrators](src/commands.ts) can recover an earlier
change by its original reference. A reference to another member's instance
does not grant access. [Worker reports](src/mcp-instance-observation.ts)
must match the saved run and the permission supplied by Server.

## Verification

The [tests](test/README.md) check private status, conflicts and command recovery.
[Dependency tests](../../../../scripts/dependency-graph.test.mjs) refuse a
second route to the history reader, including a forwarding export.

## Personal instance commands and reads (P3-10 PR 2, first part)

`mcpInstanceCommand`, `mcpInstanceStatus` and `mcpInstanceChange` take the checked
binding/member separately from an exact instance/profile/server reference.
Saved starts use `startupAccessGeneration`, the positive integer version of the
profile's startup access material. The fold checks it as part of the fixed instance id.
They read only that instance before checking current membership. Reads use
`readActiveMember`; writes use `authorityFence` over small membership streams and
one conditional append to the instance. No conversation history is read or watched.
Stop binds the expected sequence, run and original start. An unchanged retry returns
its original receipt even after a later run. Changed payloads conflict.
After an append, the command reads the returned position and checks the saved silo,
subject, command id, event type, principal and exact stop payload before returning a receipt.
This also applies when concurrent duplicate recovery returns another request's position.
Change reads report applied intent for that original reference, never current readiness.
A missing change is unknown. Missing instance history is refused without terminal proof.
Status excludes workload addresses, Pod ids and credential material; expired waking
intent reads as unavailable. Wake always refuses `profile_or_admission_unavailable`.
The server now exposes these commands through member HTTP routes.
Commands may omit `runGeneration`; a new command uses the current run and an
unchanged retry uses its saved original run. Explicit runs remain checked for internal callers.
`McpInstanceRefused` distinguishes foreign or missing references, conflicting input
and unavailable profile/admission prerequisites. Unexpected dependency errors stay unavailable.
`mcpAdminInstanceStop` checks the owner or admin role before reading another member's
instance. It loads the instance, membership and ownership histories before the two-second
write check. Instance history has a ten-second limit; membership and ownership histories
share a separate ten-second limit. The write check watches
`member-<adminId>` and compares it with the prepared membership position. An Admin's
stop does not watch `ownership-<silo>`, so another person's ownership change cannot
refuse it. A caller using the Owner role also watches `ownership-<silo>` and compares
its prepared position. Both roles still need current permission and applied access events.
The final check refuses an acting admin's demotion or a change to an Owner's authority.
The event records `admin_stop` and the admin's human principal. One conditional append
saves it. An unchanged retry returns the saved run and sequence after later runs.
`mcpAdminInstanceChange` checks the role once, then returns only stops made by that
admin. An owner's start or stop and another admin's stop remain unknown to the reader.
Both admin routes accept opaque ids only; the server supplies silo, actor and run.
`mcpInstanceWorkerRegistration` checks the fixed identity, original start, run,
workload digest, known Pod UID and exact revision before issuing a worker pass.
`mcpInstanceObservation` accepts the checked registration separately from report input.
It rechecks saved facts, rejects changed retries and saves one conditional append.
The append deadline uses the worker pass's remaining lifetime. Replacing the worker
cancels pending backoff and prevents later publish attempts.
It checks the saved result before returning a receipt, including duplicate recovery.
Reports store their checked `expectedSequence`; older observations may omit it.
No membership or conversation streams decide this internal worker permission.
Admin stop commands complete the command part of design row 2. Credential actions stay closed.
No worker runs a saved stop yet.
Every MCP continues to use the shared hosted installation path.

Source checks, 11 October 2026: `03e136e4f8080b154bee7b35fd2e45bafbd2cd88`.
Environment: Linux worktree after `npm ci`; disposable NATS, PostgreSQL and OpenFGA.
This was not a fresh install. Tests-first commit `07a944f6` failed all ten new tests.
PASS: both final focused runs, 277 tests each; `PG_TEST_URL` set, one worker, `nice -n 10`.
PASS: full lint, typecheck, event catalogue (116 types), Knip and changelog checks.
Both authority test files are unchanged. No full root suite ran.
Logs: `/tmp/p3-10-pr2-final-tests-{1,2}.log`, `/tmp/p3-10-pr2-lint.log`,
`/tmp/p3-10-pr2-final-typecheck.log`, `/tmp/p3-10-pr2-events.log`.
NOT RUN: independent review, HTTP journeys, live Kubernetes and fresh-install qualification.
