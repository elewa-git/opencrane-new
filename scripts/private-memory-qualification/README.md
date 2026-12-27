# Private memory evidence collector

[OpenCrane](../../README.md) › [Scripts](../README.md) › Private memory evidence collector

**Checking private memory deployments**

Build checked images → **Run deployment checks** → Recheck saved results

## What this is

Operators use this tool to avoid turning on private memory on a machine that could leak
private text or leave background processes behind. It builds local images from a clean
commit and runs limited checks on a permitted deployment, recording partial results without
claiming that all live private memory behaviour has been proved. Private memory admission
stays off while recall, tool and storage checks remain unfinished.

## Where it fits

It uses Docker and Server's container launcher to run the checks, then saves a protected
record of the results for Isolation to verify again.

The collector belongs to the developer tools layer, beside the local qualification checker.
It uses Docker on the deployment host and reads the deployment's event store.
It runs the same [supervisor](../../apps/server/src/qualification/README.md)
as Server so a cancelled check cannot leave private processes running.

```mermaid
flowchart LR
  scripts["scripts<br/>developer tools"] -.-> collector["private-memory-qualification<br/>builds checked images and checks results"]
  collector -.-> isolation["libs/isolation<br/>installation checks"]
  server["apps/server<br/>Memory and supervised checks"] -.-> isolation
  collector -.->|uses the container launcher| server
  config["/etc/opencrane<br/>permitted deployment"] -->|sets target| collector
  collector -->|reads process records| docker
  server -->|starts and stops checks| docker["Docker<br/>running image and host"]
  docker -->|checks services, Codex and canary helper| deployment["deployment<br/>services and journey runner"]
  collector -->|checks held native calls and storage outside the container| computer["computer container<br/>root and native launch records"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Do the host settings and built images pass initial checks?"} -->|Yes| yesPath["Run the controlled checks"]
  decision -->|No| noPath["Stop before collecting results"]
```

- Checks stop straight away if the host allows swap, crash dumps or processes that permit
  memory dumps, or if the deployment has changed or its event store is out of date, keeping
  private locations out of error messages.
- The controlling process stops any check and its child processes if it times out or is
  cancelled, and will not allow another try until the previous run has exited.
- Private-turn checks run against a local server without making paid calls and record only
  partial progress, because recall checks are still unfinished.
- Failed builds save nothing, older check files can never approve a deployment, and any
  result record that has been copied, edited, outdated or taken from another deployment is
  rejected.

<details>
<summary>Technical details</summary>

This developer tool builds checked local images and collects private memory test
results from a running deployment.
It reads the deployment identity itself and starts each check inside that image.
It also checks older evidence files, which cannot qualify a deployment.
Admission remains off. The runner checks host settings, saved memory invalidation,
separation between sessions and saved Stop delivery after reconnect. It also checks
two native processes and their cleanup before private-turn or recall checks can proceed.
It reports unfinished journeys without qualifying them. The supervised canary
journey helper checks its own live protection before and after work.
The [runner](native-persistence.ts) checks every [instruction](native-persistence-request.ts)
against the [same eight tools](persistence-tools.types.ts) as the driver.
It keeps the turn open for inspection until the driver asks it to stop.

</details>

## What it is responsible for

- [Check process replies](process-reply.ts) against the installation and the challenge.
  The supervisor must be the first process. The bridge and proxy must be other processes.
- Build images from one clean commit and save their checked identities in a spare slot.
  Pilot updates can build just the computer, with the same licence checks
  and checks that the computer user can read the source.
- Read the permitted container and silo from deployment-owned configuration.
- Stop each journey and its children when it exceeds a limit or the collector exits.
- Measure the source revision, image, host, silo and installation before collecting results.
- Refuse an old or used event store, changed deployment, or missing check.
- Refuse swap, crash dumps, unsafe process limits and unreadable host settings.
- Refuse container journeys while any process that can hold private text lacks protection proof.
- Check the live bridge and root supervisor inside the owner-selected computer container.
- Check the proxy in that same process while a private tool reply is still open.
- Require the expected computer image before accepting this separate proxy check.
- Check the supervisor again after each awaited journey; refuse a replacement or lost check.
- Mark missing process proof as incomplete in the runner and saved collector result.
- Reject a missing-process refusal unless it says `complete: false`.
- Save protection refusals with a fixed message naming the failed check.
- Accept results only from processes it starts in the measured image.
- Check two private Codex processes from the deployment image without a model call.
- Bind the canary journey helper to the supervisor launch record and check its own
  swap, core dump and dumpability controls before and after work.
- Require one matching set of live process records before a journey and check the
  same set again before saving a result. Each record must match a measured launch,
  process namespace and dumpability result. A missing or changed group stops collection.
- Hold one private Codex turn while checking its wrapper and native child against
  protected launch records and live kernel settings.
- Provide a helper for two process reads and two storage scans during one proposed
  persistence attempt. It keeps the first failure and records later failures too.
  An unknown tool reply or unreadable folder stays unfinished.
- Run that attempt only for a claimed secondary installation whose image, processes
  and writable storage can be measured. Keep its native process and canary helper
  alive through the live scan, then inspect storage again after Stop.
- Claim and start the secondary stack through the owning launcher, then release it
  even when startup, the attempt or cancellation fails.
- Save the result in a protected file. [Isolation](../../libs/isolation/README.md) rechecks it on use.
- Refuse copied, edited, stale or foreign receipts.
- Keep failures free of private paths and child process output.

## Processes it handles

The image builder checks licences and imports from both production images before
saving their identities in the claimed spare slot. It reads its licence checks from
the same committed source as the images. A failed or cancelled build saves no record.

The deployment owner records the permitted container and silo in a protected file.
The collector reads that file, Docker and the event store, then starts each check with a new random
challenge. [Isolation](../../libs/isolation/main/src/protection/README.md)
runs the check through Docker. The collector checks the deployment again around every run. Each child must complete
within two minutes. A supervisor inside the container stops the journey and its
children on timeout, excessive output or collector exit. A retry cannot start until
the previous journey has stopped. Only complete, matching results can pass.

The fixed journey runner is copied into the deployment image by the existing image build.
It reads kernel settings and process core limits itself. Even safe host settings cannot
complete a journey. The runner shares its assertions with server tests to check
correction and forgetting against the measured event store. It checks that unrelated
facts and other sessions keep their recorded state. It saves encrypted fixture facts
using the deployment's memory key store. It also checks exact saved Stop delivery,
refusal of other identities and retry after a failed send. Recorded sends do not prove
that a native process or browser cleared memory. The replacement check records a
lost computer and a new generation. It checks that a pending server reply is cleared,
new subscribers cannot recover it, and delayed old output is refused. Cold reads
retain saved references and status without granting execution or restoring private input. It records these checks as PARTIAL and missing
journeys as NOT RUN. For private turns, it requires the pinned Codex executable,
two fresh empty threads, disabled tools, separate homes in RAM and safe process limits.
It holds one private turn with a local response server, without a paid model call.
During that turn it checks both process identities, their parent and child link, their
protected launch record, zero core limits, dumpability after each executable starts,
and the container's zero swap allowance. A closed model response ends the held-turn
proof. A later wait needs a new request; the closed response cannot satisfy it.
Executed processes that remain dumpable refuse the check, even when their core
limits are zero.
It closes the first process and checks that its home is gone while the second still
answers with its original identity. It then closes and checks the second before returning
PARTIAL for private turns. Recall checks require the same native observations and
the matching silo before and after the work. The shipped recall journey still returns NOT RUN: empty
threads cannot prove that an answer used a stored fact. Missing native files refuse
both checks. Cleanup checks process start times before signalling and keeps its first
result, so another cleanup call leaves reused process IDs alone. Memory tool calls
and live storage checks are still pending. The live inventory reader asks the
server delivery, computer supervisor, bridge and proxy for process identity and
protection results in their measured containers. It checks the full process identity
seen during protection, including the executable, before reporting a protected process.
The reader also checks the native pair and canary helper against their launch records.
The joined check still stops the journey because these processes are not held through
both inventory reads.
The server package image does not contain Codex or its launch helpers, so its native
check refuses. Tests put the qualification scripts into a disposable copy of the
packaged computer image. They do not change the deployment image.
Tests build the package image and run all six memory checks against a disposable event store.
Another test stores facts for two people, then uses a scripted native peer and the
real server, bridge and gateway to recall only the requester's fact. It checks the
saved reference before delivery and refuses the other person's scope. This test
does not generate a model answer or qualify the deployment. A separate one-use checker
compares native answer notifications with the saved fact and its reference in memory.
It refuses another person's known test fact in an answer, even when the answer also
contains the requester's fact. It also refuses answer text from another native turn.
It refuses changed identities, revisions, expired grants and missing output. Tests feed
it scripted native notifications; connecting it to measured native execution is still pending.
A storage scanner now checks named folders for private test bytes, including hidden files.
It reports private text found in storage separately from an inspection that could not finish.
Missing folders, unreadable files and redirected paths keep the inspection unfinished.
It checks once during simulated work and again after it stops, without printing file names
or private text.
The persistence caller uses the protected target for one claimed secondary stack.
It measures both images and the computer's writable mounts, asks Codex to try each
forbidden tool once, and scans the named stores outside the computer. The canary
helper stays open until both process reads and the live scan finish. A lost request,
changed image or unreadable store leaves the result unfinished. A confirmed write
remains a failure. One clean attempt is still only partial evidence; the full
fresh-install journeys remain separate.
Image builds stop their child processes when cancelled. A five-second grace period
ends with forced termination if a child ignores the stop signal.
Other tests use simulated observations and disposable containers to check refusal and cleanup.
They do not qualify a deployment or enable memory.

The container alternative reads the runner's own Linux control group, which limits
memory and swap. The [Isolation library](../../libs/isolation/main/src/protection/README.md)
uses a helper in the image to disable dumps in that Node process and
measure its dumpability and core limits. The runner also reads `kernel.core_pattern`
and `fs.suid_dumpable`. It refuses a crash dump helper unless `fs.suid_dumpable` is 0.
Unreadable settings refuse too. It never changes host settings.
It reads the runner's process identity before and after the helper check. The
server and computer bridge each protect their own process and answer a local live
check. The runner records their command arguments with their process identity before
checking which script they run. For the bridge, it also requires the root entrypoint's
record of the process launched in the computer container. It checks the process again
after its answer. An early client disconnect closes only that client's protection socket. The
collector accepts the computer's fixed data volumes, including `/home/agent`,
while keeping its code paths inside the checked image. A container test starts
the packaged bridge through the root entrypoint to check this path. The
computer bridge lives in another container, so the current server-container runner
cannot see it. The collector still refuses the container path before a journey:
the bridge, supervisor, proxy, native wrapper, native child and canary helpers lack
complete proof there. The safe-host path keeps its existing checks.

## How to run or test it

From the repository root, on the deployment host:

```sh
nice -n 10 node --experimental-strip-types scripts/private-memory-qualification/run.mjs
nice -n 10 node --experimental-strip-types scripts/private-memory-qualification/persistence-run.mjs
nice -n 10 npx vitest run --config scripts/private-memory-qualification/vitest.config.mjs
nice -n 10 npx tsc -p scripts/private-memory-qualification/tsconfig.json
```

The first command needs the protected deployment configuration described in the contract below.
It prints safe measurements and results, or a fixed message naming the failed protection.
It also saves its own result in a protected file. Initial loading reads that file
and checks the current deployment again. Recall preparation uses the same checked
measurements to build its tool list. Callers cannot upload replacement evidence.

## Where to read more

- [Collector contract](README.robot.md): deployment requirements, limits and live journeys.
- [Server contract](../../apps/server/README.robot.md): existing recall checks.
