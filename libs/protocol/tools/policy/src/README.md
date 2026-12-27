# Tool policy source

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Saved tool policies and review choices](../README.md) › Tool policy source

This folder defines saved tool policies, tool mode commands and the check for save replies.

## Main file

[`integrations.ts`](integrations.ts) holds the runtime schemas and is the package root export. `toolPolicySchema` checks a policy, and `readSavedToolPolicy` returns one from a confirmed save reply.

[`integrations.types.ts`](integrations.types.ts) holds the `ToolPolicy` and `ToolModeCommand` types. It is the type-only `/types` export.

## Boundaries

The code checks supplied data and describes its types. Saving choices and enforcing them happen in the calling code. Integration facts and hosted admission are defined outside this folder.

## Who uses it

The main projections parse policies here when reading and updating them. The server overview checks recorded policies, and the tool catalogue uses the `ToolPolicy` type.

## Check a change

```sh
nice -n 10 npm run typecheck -w libs/protocol/tools/policy
```

See the [technical guide](../README.robot.md) for the full contract and the [test guide](../test/README.md) for the covered behaviour.
