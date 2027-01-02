# Gateway route confirmations

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Tool events](../README.md) › Gateway route confirmations

**Making a published tool available**

Publish the reviewed tools → **Confirm the gateway loaded them** → Check the route before a call

## What this is

Publishing a tool server only starts the change. The gateway that carries tool calls must
load the new routes before an assistant can use them. These records show what was requested
and exactly what the running gateway confirmed.

## Where it fits

This [tool event package](../README.md) supplies the
[registry](../../main/src/registry.ts) with three records.
[Tools](../../../tools/gateway/configuration/src/gateway-configuration.ts) turns reviewed
entries into a request and [delivery](../../../tools/gateway/delivery/src/gateway-delivery.ts)
checks the response of the running process. [Models](../../../tools/gateway/publication/src/gateway-admission.ts)
checks the active generation before a call. The validators run in memory.
They start no service and grant no permission.

```mermaid
flowchart LR
  review["Tool catalogue<br/>reviewed entries"] -.-> checks["Events<br/>gateway routes"]
  checks -.-> fields["Events<br/>identifiers and digests"]
  registry["Registry<br/>saved records"] -.-> checks
  delivery["Gateway delivery<br/>check active routes"] -.-> checks
  process["Agent Gateway<br/>running configuration"] -->|confirms load| delivery
  models["Models<br/>check a call"] -.-> checks
  table["Projections<br/>publication status"] -.-> checks
```

### Business logic

```mermaid
flowchart TD
  decision{"Has the running gateway confirmed this version?"} -->|Yes| yesPath["Continue with the call checks"]
  decision -->|No| noPath["Keep the route unavailable"]
```

- All routes are prepared together as one numbered version that includes every reviewed
  entry.
- A restart clears the live confirmation, so the running process must be checked before a
  route is used again.

## What it is responsible for

- Check the requested generation and every reviewed entry in it.
- Identify the gateway process and the exact configuration it loaded.
- Tie each server receipt to the version of its published tools.

## Processes it handles

An administrator publishes a tool server. A worker prepares all routes
together and records the requested generation. After the gateway confirms
the load, delivery records the observation and the receipt for each server.
A restart clears the live confirmation, so readers must check the running
process before using a route again.

## How to run or test it

Run the following commands from the root. The checks need no running gateway.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-tools-gateway
nice -n 10 npx vitest run libs/events/tools/gateway/test tests/events/contracts/test/registry.test.ts
```

For example, read the generation in the registered request example.

```ts
import {
  gatewayConfigurationEvent, gatewayConfigurationSchema,
} from '@opencrane/events-tools-gateway';

const request = gatewayConfigurationSchema.parse(gatewayConfigurationEvent.example);
```

## Where to read more

Read the [record fields](README.robot.md), [validator guide](src/README.md),
[wire examples](test/README.md)
and [tool publication process](../../../tools/catalogue/README.md).
