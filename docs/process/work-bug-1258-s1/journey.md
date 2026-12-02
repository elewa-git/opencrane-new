# Computer volumes during an in-place update

Journey on a fresh dev stack: NOT RUN

## Why the journey did not run

The guarded update refused this fleet task with:

> Fleet tasks cannot update or roll back a pilot

The check called the exported `upgradePackage` entry with `DEV_STACK_ID=1` and
kept the existing `OPENCRANE_FLEET_TASK` marker. `requirePilotOperator` in
`infra/dev-stack/packaged.ts` refused before reading or changing the cluster.
This is the maintenance guard, not a missing image approval.
The task instructions prohibit bypassing this guard.

No slot was claimed or started. Slot 2 is the live pilot and was not accessed.
No computer, namespace, image, provider setting or forwarder was changed.
There was no stack to tear down and no startup or service logs to collect.
The safe refusal output is kept outside the repository as `update-entry.log`.

## Required live steps

| Step | Verdict | Evidence |
| --- | --- | --- |
| Fresh slot-1 package from `bfdf8dc11` or earlier | NOT RUN | The guarded update cannot run from this task. |
| Create a member and start their computer on that release | NOT RUN | No slot was started. |
| Update to this branch's approved build | NOT RUN | The fleet maintenance guard refused the entry. |
| Existing member answers a chat at 1280 px | NOT RUN | No browser journey ran. |
| The same member answers a chat at 390 px | NOT RUN | No browser journey ran. |
| Live readiness failure restores the earlier release | NOT RUN | Covered by local fixtures only. |

There are no screenshots. The old-release update and both browser sizes remain
required before merge. This receipt does not qualify a packaged installation.

## Local regression checks

The first test commit failed in all three new cases because the existing Sandbox
kept its old volume list. The cases cover a running computer, a suspended computer,
and rollback after a computer readiness failure. A separate test then failed
because a previously running computer could stay suspended and skip readiness.
These failures were observed before their fixes. A further test failed because a
computer created during the image build was absent from the saved computer list.

The fixtures read the volume and mount lists from the packaged computer template.
They check the new web volume, removal of a retired volume and mount, preservation
of a member-specific home mount and home claim, and unchanged claim templates.
They also check that a computer which becomes idle during the build stays asleep.

## Local gates

All tests and checks ran under `nice -n 10`. No root test suite ran.

| Check | Verdict | Result |
| --- | --- | --- |
| Update regression suite | PASS | 57 tests. |
| Repeat changed behaviour checks | PASS | All six behaviour cases passed again. |
| Rollback error cause | PASS | The focused test passed twice after its observed failure. |
| Repository typecheck | PASS | All workspaces, package and dev-stack checks. |
| Event catalogue | PASS | 179 event types agree. |
| knip | PASS | No unused code finding; two existing configuration hints. |
| Changelog check | PASS | A branch release note was added. |
| ESLint on changed code | PASS | The supplemental invocation found no errors or warnings. |
| Markdown checks | PASS | All configured Markdown files. |
| Public privacy and secret scan | PASS | No private text or secret finding. |
| Web tests and build | NOT RUN | No web code changed. |

The repository ESLint configuration ignores `infra/**`, so its ordinary invocation
only reported four ignored files. A temporary configuration outside the repository
applied the installed JavaScript and TypeScript recommended rules to all four
changed code files. No repository lint rule or size limit was changed.
That check found an existing AggregateError without a `cause` property. A failing
test was committed first. The error now logs and retains the rollback cause as
well as both errors in its list.

## Make it right

Update and rollback share `replaceComputerTemplates` and the small volume-list
helper. The image-only replacement function was renamed and extended; there is
no second update path. The existing ownership, backup, identity, image and rollback
checks remain in use. No dependency or event contract was added.

Changed functions stay below 80 counted lines and five parameters. No size limit
was raised. Existing catches retain and log the cause. Both package guides and
both detailed guides describe the new behaviour.

## Work log

1. Read the issue and traced the guarded update and rollback paths.
2. Committed failing checks for stale volumes, a computer that never resumes,
   a computer created during the build, and the rollback error cause.
3. Reused the guarded replacement step for both release directions. Kept the
   member home and claim templates, and added Sandbox readiness to the existing
   Pod and image checks.
4. Updated the package guides, diagrams and release note. Ran the local gates
   and recorded the fleet guard refusal without bypassing it.

Shipped code: 91 added plus deleted lines in two files. Tests, documentation,
release notes and this receipt are excluded from that count.
