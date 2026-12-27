# Private Memory installation checks technical guide

For people, read [README.md](README.md) first.

## Entry points

| Entry point | Purpose |
| --- | --- |
| `@opencrane/isolation-qualification/checks` | Lists nine checks and both required qualifications. Keep their order for receipt checks. |
| `@opencrane/isolation-qualification/deployment` | Checks a saved result against the current installation. Used by the server and deployment collector. |

## Deployment contract

`readDeploymentQualification` has these requirements.

- The silo matches.
- The result is complete and passing.
- Receipt digests are distinct.
- The container identity and event stream creation time match when checked again.

Call `confirm` before use to detect a changed target or result.

The collector alone runs the journeys and saves the result.

## Inspection inputs

The [Server adapter](../../../apps/server/src/qualification/reader.ts) supplies `deploymentReader` to the collector and the live result check.

Isolation supplies the container, image and host schemas. It also chooses the command and the strict schema for the event stream response.

Server runs the [supervisor](../../../apps/server/src/qualification/supervisor.mjs) in the selected container. A failed probe or malformed response refuses the check.

## Limits

| Operation | Limit |
| --- | --- |
| Local inspection through `/var/run/docker.sock` | 120 seconds and 64 KiB of output |
| Supervised process group | 120 seconds and 64 KiB of combined output |
| Docker client, covering the check and cleanup | 130 seconds |

## Supervisor lifecycle

- The supervisor starts one process group under `/run/opencrane-memory-qualification.lock`.
- It cancels on input closure, when the 120-second deadline passes or when combined output exceeds 64 KiB.
- Only a successful result or a recognised host refusal may return after cleanup.
- If cleanup fails, the supervisor keeps the lock to prevent a second check from overlapping.

## Verification

Run the type check and saved result fixtures from the repository root. These do not need a live installation.

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-qualification
nice -n 10 npx vitest run --config scripts/private-memory-qualification/vitest.config.mjs result.test.ts
```

Run the [container tests](../../../scripts/private-memory-qualification/container-process.test.ts) with the collector's Vitest configuration on a machine with local Docker access.
