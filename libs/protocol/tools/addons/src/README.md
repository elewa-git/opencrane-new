# Fields for add-on requests

The [add-on package](../README.md) checks what a member can send and
what an administrator can return.

## What it is responsible for

Give Web and Server the same paths and recognised replies. Keep identity
and permission checks in Server and Tools.

## Main files

[Request checks](addon-requests.ts) name the paths, validate commands and
check list and result messages. The [types](addon-requests.types.ts) follow
the checked fields so callers receive trimmed text.

## How it connects

[Request events](../../../../events/tools/requests/README.md) supply command
fields. [Receipts](../../../record/receipts/README.md) name the saved result.
Neither check makes a request or saves an event.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-addons`
from the repository root and see the [test guide](../test/README.md).
