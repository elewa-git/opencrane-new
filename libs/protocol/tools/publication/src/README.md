# Tool publication messages

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Tool publication](../README.md) › Tool publication messages

**Making a reviewed tool available**

Request publication → **Match the receipt to the review** → Report the result in Web

An administrator needs to know whether the gateway has applied a saved review. These checks
cover the request, its progress and the evidence returned with a ready result. They make no
calls to the gateway or tool server.

## What it is responsible for

Check the request, the progress of a change and the evidence returned
with a ready result. Leave permission decisions to the services.

## Main files

[Publication checks](tool-publication.ts) validate the command and reply,
then match the receipt to the review and the gateway’s configuration.

## How it connects

Web uses the result to decide whether it can show the reviewed settings as ready.

[Events](../../../../events/tools/catalogue/src/publication.ts) supplies the
intent fields. [Protocol](../../policy/src/integrations.ts) owns the policy
type. This package makes no calls to the gateway or the tool server.

### Business logic

- A ready result must match both the review and the gateway's configuration.
- Permission decisions remain with the services.

<details>
<summary>Technical details</summary>

[Web](../../../../../apps/web/state/tools/details/README.md) needs to know
whether the gateway has applied a saved review.

</details>

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-publication`
and see the [test guide](../test/README.md).
