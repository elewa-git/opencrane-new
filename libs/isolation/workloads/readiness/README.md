# Personal Memory readiness checks

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Isolation](../../README.md) › [Computer and tool workloads](../README.md) › Personal Memory readiness checks

Prepare private Memory keys → **Check the keys again** → Start the personal turn

## What this is

A personal turn depends on Memory keys held in a private directory. That directory could be replaced, or its files could stop meeting the access rules, after it was prepared.

This package checks the directory again before personal work starts. The service code that admits a personal turn gets the directory's identity and a `confirm` function for repeating the check. If personal context is unavailable, callers can share one refusal with a message that is safe for the member.

## Where it fits

```mermaid
flowchart LR
  Caller[Personal turn admission] -.->|imports| Ready[Readiness check]
  Other[Other personal Memory checks] -.->|imports| Refusal[Shared refusal]
  Ready -.->|imports| Refusal
  Ready -.->|imports| Projections[Projections key checks]
  Ready -->|reads directory identity| Directory[Private key directory]
  Projections -->|checks key files| Directory
```

The refusal has its own entry, so a caller can use it without loading projections.

### Business logic

- A key directory must be configured.
- It must be a real directory owned by the user running the process.
- It must remain the same directory throughout the checks.
- Its key files must pass the projections checks.

```mermaid
flowchart TD
  A[Check personal Memory] --> B{Directory configured?}
  B -->|No| X[Refuse]
  B -->|Yes| C{Same directory with the right owner?}
  C -->|No| X
  C -->|Yes| D{Key files pass their checks?}
  D -->|No| Y[Pass on the failure]
  D -->|Yes| E[Return the identity and confirm function]
```

## What it is responsible for

- Tying personal work to the directory checked at admission.
- Refusing a missing setting, a replaced directory or the wrong owner.
- Providing the shared refusal for unavailable keys and context.

It never creates a key or changes key permissions.

## Processes it handles

- Checking the key directory when a personal turn is admitted.
- Repeating the check when the caller uses `confirm`.
- Reporting unavailable personal context through one error type.

## How to run or test it

Run the type check from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-workloads-readiness
```

## Where to read more

- [Technical guide](README.robot.md)
- [Source guide](src/README.md)
