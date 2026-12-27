# Saved tool policies and review choices

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Protocol](../../README.md) › [Tool messages](../README.md) › Saved tool policies and review choices

Discover an integration's tools → **Check the saved policy** → Show or apply the choices

## What this is

This package checks the saved policy for an integration's tools. A policy records each tool's mode, whether it has been reviewed and what the review suggests.

People need to trust that the choice on screen is the choice that was saved. A damaged policy or an uncertain save reply could mislead them. This package refuses those replies and gives callers a complete policy to work with.

## Where it fits

The projection code in `libs/projections/main` checks policies as it reads and updates them. It gets a typed `ToolPolicy` with missing defaults filled in. The server overview in `apps/server/src/overview/routes.ts` checks the policy in each record it reads, and the tool catalogue uses the `ToolPolicy` type.

```mermaid
flowchart LR
  Projections["Main projections"]
  Overview["Server overview"]
  Catalogue["Tool catalogue facts"]
  Policy["@opencrane/protocol-tools-policy"]
  Events["Tool catalogue and gateway event schemas"]
  Receipts["@opencrane/protocol-record-receipts/progress"]
  Zod["zod"]

  Projections -.->|imports| Policy
  Overview -.->|imports| Policy
  Catalogue -.->|imports type| Policy
  Policy -.->|imports| Events
  Policy -.->|imports| Receipts
  Policy -.->|imports| Zod
  Projections -->|passes a saved policy| Policy
  Overview -->|passes a saved policy| Policy
```

### Business logic

- A saved tool mode can be Allow, Ask or Block.
- A review suggestion can only be Allow or Ask.
- A tool's cost may be left out. If present, it must be zero.
- A save counts only when its status confirms the append and its reply includes a valid policy.

```mermaid
flowchart TD
  Start["Reply after saving a tool choice"] --> Present{"Is a policy included?"}
  Present -->|No| Missing["Report that the reply has no policy"]
  Present -->|Yes| Saved{"Does the status confirm an append?"}
  Saved -->|No| Missing
  Saved -->|Yes| Valid{"Is the policy valid?"}
  Valid -->|No| Invalid["Report the invalid fields"]
  Valid -->|Yes| Return["Return the saved policy"]
```

## What it is responsible for

The package owns the policy shape, the tool mode command type and the check applied to a save reply. Import the `ToolPolicy` and `ToolModeCommand` types from `@opencrane/protocol-tools-policy/types`. Runtime checks stay at the package root.

Callers store policies, apply choices and control access. [Integration facts](../facts/README.md) have their own package, and hosted admission is handled separately.

## Processes it handles

1. Check a saved policy and fill in its defaults.
2. Describe the command used to change one tool's mode.
3. Read a save reply and return its policy once the append is confirmed.

## How to run or test it

Run the type check from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/protocol/tools/policy
```

The behaviour tests are described in the [test guide](test/README.md).

## Where to read more

- [Technical guide](README.robot.md)
- [Source guide](src/README.md)
- [Test guide](test/README.md)
