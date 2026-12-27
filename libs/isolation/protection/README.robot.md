# Process protection contracts

For people, read [README.md](README.md) first. Network, workload and qualification contracts are in the [Isolation technical guide](../README.robot.md).

## Exports

The package is `@opencrane/isolation-protection`. Use one of its four explicit entry points.

| Import path | Source | Use |
| --- | --- | --- |
| `@opencrane/isolation-protection/service` | [service-protection.ts](src/service-protection.ts) | `prepareServiceProtection` for Server and Computer |
| `@opencrane/isolation-protection/roles` | [service-protection.types.ts](src/service-protection.types.ts) | `ProtectionRole` and the `ServiceRole` type |
| `@opencrane/isolation-protection/failure` | [protection-failure.ts](src/protection-failure.ts) | Fixed failure codes for the collector |
| `@opencrane/isolation-protection/runner` | [runner-protection.ts](src/runner-protection.ts) | `runnerProtected` for the collector |

The code imports only Node.js built-ins and files in this package. Importing `roles` gives a caller the shared process names without loading the native helper.

## Service preparation

Call `prepareServiceProtection(role, ready)` when the service starts.

- The helper disables process dumps once, then checks identity, core limits and dumpability again.
- A later identity change cannot reset protection.
- Missing or failed protection returns `undefined`.
- Only successful preparation returns `address` and `accept`.

The [Server](../../../apps/server/src/service-protection.ts) and [Computer](../../../apps/computer/src/supervisor/service-protection.ts) applications create the listeners. Any error binding the local socket rejects startup.

## Socket challenge

The abstract Linux socket is `opencrane-private-${role}`.

| Item | Contract |
| --- | --- |
| Request | One lowercase UUID followed by a newline |
| Request limit | 64 bytes for each client |
| Inactivity timeout | Two seconds |
| Reply | The challenge, a vertical bar, the current result and a newline |
| Refusal | The service closes a client with an invalid request or a false readiness check |

The caller checks the identity of the peer.

## Native helper

Both images compile [runner-protection.c](src/runner-protection.c) next to the TypeScript loader as `runner-protection.node`. The probes link to the same file. The compiled helper must be present for protection to pass.

## Boundary with container checks

Server owns the [supervisor](../../../apps/server/src/qualification/supervisor.mjs) that runs a check in the selected container and cleans up its process group. The [Server qualification guide](../../../apps/server/src/qualification/README.md) covers the launcher.

## Limitations

- Process protection and the abstract sockets depend on Linux.
- This package creates no listeners. The calling app opens the socket and handles startup errors.
- A socket reply does not prove who sent it, so the caller must check the peer.

## Verification

Run from the repository root with local socket access.

```sh
nice -n 10 npm run typecheck -w libs/isolation/protection
nice -n 10 npx vitest run --config scripts/private-memory-qualification/vitest.config.mjs service-protection.test.ts
```

The [collector tests](../../../scripts/private-memory-qualification/README.md) include local socket tests and restricted Docker tests of the native helper. The Docker tests need local Docker access.
