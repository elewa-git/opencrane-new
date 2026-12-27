# Tool publication messages

[Web](../../../../../apps/web/state/tools/details/README.md) needs to know
whether the gateway has applied a saved review.

## What it is responsible for

Check the request, the progress of a change and the evidence returned
with a ready result. Leave permission decisions to the services.

## Main files

[Publication checks](tool-publication.ts) validate the command and reply,
then match the receipt to the review and the gateway’s configuration.

## How it connects

[Events](../../../../events/tools/catalogue/src/publication.ts) supplies the
intent fields. [Protocol](../../../main/src/integrations.ts) owns the policy
type. This package makes no calls to the gateway or the tool server.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-publication`
and see the [test guide](../test/README.md).
