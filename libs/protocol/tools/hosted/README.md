# Hosted tool admission protocol

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Protocol](../../README.md) › [Tool messages](../README.md) › Hosted tool admission protocol

Check hosted image -> **Validate admission record** -> Serve or capture hosted tool

## What this is

Hosted tool integrations move through admission checks before running, and several services read, inspect, and return the resulting admission record. Sharing one strict Zod schema keeps status names, the `queuedAt` timestamp, and accepted keys consistent across every caller.

`apps/server/src/integrations/routes.ts` imports `hostedAdmissionSchema` from `@opencrane/protocol-tools-hosted` to parse an admission payload before sending an HTTP reply. `libs/tools/hosted/admission`, `libs/tools/hosted/capture`, and `apps/ops/src/dispatcher/images/image-walk.ts` import the same schema to read status literals and infer the TypeScript admission type.

## Where it fits

This package sits between the hosted image check event schema and the services that track, serve, or capture admitted hosted tools.

```mermaid
flowchart LR
  server["apps/server integrations routes"]
  ops["apps/ops image walk"]
  admission["libs/tools/hosted/admission"]
  admissionTypes["hosted-admission.types.ts"]
  capture["libs/tools/hosted/capture"]
  pkg["@opencrane/protocol-tools-hosted"]
  events["@opencrane/events-tools-images"]
  zod["zod"]

  server -->|"parse reply"| pkg
  ops -->|"read checking status"| pkg
  admission -->|"read status enum"| pkg
  capture -->|"read admitted status"| pkg
  admissionTypes -.-> pkg
  pkg -.-> events
  pkg -.-> zod
```

### Business logic

- Every admission record carries the base fields from `hostedImageCheckedSchema` in `@opencrane/events-tools-images`.
- `queuedAt` is a required ISO 8601 datetime string.
- `status` must be one of `checking`, `rejected`, `unavailable`, `admitted`, or `expired`.
- `checks` is optional and follows `hostedImageCheckedSchema.shape.checks` when present.
- Strict object parsing via `z.strictObject` rejects any unrecognised keys.

```mermaid
flowchart TD
  input["Candidate admission object"]
  base{"Base image-check fields and ISO queuedAt valid?"}
  status{"Status in allowed five values?"}
  checks{"Checks field present?"}
  checksValid{"Checks match image check schema?"}
  unknown{"Any unrecognised keys present?"}
  accept["Return parsed admission record"]
  reject["Fail validation"]

  input --> base
  base -->|"No"| reject
  base -->|"Yes"| status
  status -->|"No"| reject
  status -->|"Yes"| checks
  checks -->|"No"| unknown
  checks -->|"Yes"| checksValid
  checksValid -->|"No"| reject
  checksValid -->|"Yes"| unknown
  unknown -->|"Yes"| reject
  unknown -->|"No"| accept
```

## What it is responsible for

- Exporting `hostedAdmissionSchema` from `@opencrane/protocol-tools-hosted` via [admission.ts](./src/admission.ts).
- Extending `hostedImageCheckedSchema.shape` with `queuedAt`, the five-value `status` enum, and an optional `checks` field inside `z.strictObject`.
- Providing one canonical schema for runtime payload parsing, status literal lookups, and TypeScript type inference.

## Processes it handles

- Validating hosted admission payloads before `apps/server/src/integrations/routes.ts` returns an HTTP reply.
- Supplying the `checking`, `admitted`, and full status enum literals used by `apps/ops/src/dispatcher/images/image-walk.ts`, `libs/tools/hosted/admission`, and `libs/tools/hosted/capture`.
- Supplying the schema shape used for TypeScript type inference in `libs/tools/hosted/admission/src/hosted-admission.types.ts` and `apps/ops/src/dispatcher/images/image-walk.ts`.

## How to run or test it

This package contains no tests. Run the workspace typecheck from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/protocol/tools/hosted
```

## Where to read more

- [Technical guide](./README.robot.md) for exact contract fields, callers, and limitations.
- [Source folder guide](./src/README.md) for the layout of `src/`.
- [admission.ts](./src/admission.ts) for the schema definition.
