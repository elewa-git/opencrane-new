# Gateway runtime

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model gateway](../../README.md) › [Gateway setup and usage](../README.md) › Gateway runtime

Start with the configuration to see which checks each route requires. Then follow the process, its
log lines and the records saved for Budget.

## Main files

- [gateway-config.logic.ts](gateway-config.logic.ts) — Build the routes that send each request through its
  permission check
- [gateway-process.infra.ts](gateway-process.infra.ts) — Check the program, prepare its launch and watch it
  while it runs
- [gateway-log.logic.ts](gateway-log.logic.ts) — Turn the gateway's log lines into safe usage records
- [gateway.ts](gateway.ts) — Save each usage record as spending or as a refusal
- [gateway.types.ts](gateway.types.ts) — Define route, process and usage reporting contracts

[Verification](../README.robot.md#verification)
