# Provider admission

Check the selected provider before allowing a model call.

## What it is responsible for

Keep a queued turn with its payer. Pause new work before switching on managed
calls and refuse the change while existing spending remains unsettled.

## Main files

- [decision-provider.ts](decision-provider.ts) checks the selected connection for a call.
- [provider-drain.ts](provider-drain.ts) pauses new work before switch-on.
- [provider-switch-on.ts](provider-switch-on.ts) checks open work and spending before enabling managed calls.
- [provider-turns.ts](provider-turns.ts) finds the payer and provider choice for a turn.
- [provider-verification.ts](provider-verification.ts) checks reachability and model test results.

## How it connects

The [provider catalogue](../../selection/providers/README.md) supplies the saved settings.
The [decision service](../../decision.ts) uses the result to check requests from the gateway.

## How to run or test it

Start the [Models test services](../../../README.robot.md#run-and-test) and run
`nice -n 10 npx vitest run apps/server/test/provider-switch-on.test.ts`
from the repository root.
