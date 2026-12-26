# Built-in tools for a private turn

Check which Memory tools a personal assistant may offer to the requester.
The selected tool must match both the saved catalogue and the reviewed definition.

## What it is responsible for

Require an active private turn, a matching caller and permission for the member and
assistant. Recheck those conditions after reading the catalogue. Verify the advertised
input against the parser without executing a tool.

## Main files

- [Recall](../../../personal-recall-tools.test.ts) checks a read offer and its size limit.
- [Remember](../../../personal-remember-tools.test.ts) checks which facts a member can save.
- [Correct](../../../personal-correct-tools.test.ts) binds an edit to the expected revision.
- [Forget](../../../personal-forget-tools.test.ts) identifies the exact fact to withdraw.
- [Examples](../native-examples.ts) name the expected catalogue fields, evidence and changes
  to the registered caller.

## How it connects

The [tool offer builder](../../../../../../libs/tools/offers/README.md) checks the
turn, permissions and recorded installation evidence. These tests keep the catalogue
local. [Private Memory tools](../README.md) also cover delivery through the Gateway.

## How to run or test it

Run the tests from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/personal-recall-tools.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/personal-remember-tools.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/personal-correct-tools.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/personal-forget-tools.test.ts
```
