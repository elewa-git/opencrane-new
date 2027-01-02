# Memory readiness contracts

This guide lists the entries, inputs, checks and failures of the package. Start with the [package guide](README.md) for the overall process.

## Entries

| Import | Source | Export |
| --- | --- | --- |
| `@opencrane/isolation-workloads-readiness` | [src/package-readiness.ts](src/package-readiness.ts) | `personalMemoryReadiness` |
| `@opencrane/isolation-workloads-readiness/refusal` | [src/loaded-memory-refused.ts](src/loaded-memory-refused.ts) | `LoadedMemoryRefused` |

The `/refusal` entry does not load projections.

## Readiness contract

`personalMemoryReadiness(directory?)` is asynchronous. The directory defaults to the trimmed value of `MEMORY_KEY_DIRECTORY`. An explicit argument is used as supplied.

It resolves to an object with two fields.

| Field | Contract |
| --- | --- |
| `directoryId` | The device and inode numbers of the directory, joined by a colon |
| `confirm()` | Synchronous function that repeats every check against the original directory identity |

The function calls `confirm()` once before it returns. Each call makes these checks in order.

1. The path is a directory. A symbolic link is refused because `lstatSync` does not follow it.
2. The directory owner matches `process.getuid()`.
3. The device and inode match the values first read.
4. `memoryKeys` from `@opencrane/projections-memory-key-custody` accepts the directory.
5. `checkMemberKeyFiles` from `@opencrane/projections-conversations-key-custody/custody` accepts the directory.

## Failures

| Condition | Result |
| --- | --- |
| Directory setting is missing or empty | `LoadedMemoryRefused` |
| Path is the wrong type, has the wrong owner or was replaced | `LoadedMemoryRefused` |
| The path cannot be read | The file system error passes through |
| A projections check throws | The original error passes through |

`LoadedMemoryRefused` extends `Error` with the fixed message `memory_context_unavailable`. It accepts `ErrorOptions`, so a service can keep the cause internally while showing the member the safe message.

## Limitations

- Each check describes the directory at that moment. Call `confirm()` again when a fresh check is needed.
- The owner check needs a platform that provides `process.getuid`. Other platforms are refused.
- The package never creates keys or changes permissions.

## Verification

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-workloads-readiness
```

This command checks types. It does not exercise directory ownership at runtime.
