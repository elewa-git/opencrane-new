# Tool request checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Tool events](../../README.md) › [Tool requests](../README.md) › Tool request checks

**Asking an organisation for a new tool**

Member submits a suggestion → **Check the fields and writer** → Save the request or answer

When someone suggests a tool, the organisation needs a clear record of what they asked for
and who answered. These checks cover the saved fields and confirm that the person writing
the record matches the event.

## What it is responsible for

Validate saved fields and the writer. The command decides who may answer.

## Main files

[Add-on requests](addon-requests.ts) provides the input checks, saved event definitions
and the check that matches the actor to the event.

## How it connects

[Commands](../../../../tools/addons/README.md) and the [parser](../../../main/src/parse.ts)
import the same checks. Neither the schemas nor the examples write to the event store.

### Business logic

- Matching the writer to the event does not give that person permission to answer, because
  the command decides who may do so.
- These checks save nothing themselves, so a valid record still has to be saved by other
  code.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/tools/test/addon-requests.test.ts`.
The [package guide](../README.md) shows how to check a decision.
