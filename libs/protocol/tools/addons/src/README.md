# Fields for add-on requests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Add-on requests and decisions](../README.md) › Fields for add-on requests

**Requesting a new tool**

Member fills in a request → **Check and trim fields** → Send to Server

When a member asks for a calendar, Web and Server must read the request in the same way.
Both sides use the same addresses, field checks and recognised replies. Callers receive
tidied text with surrounding spaces removed.

## What it is responsible for

Give Web and Server the same paths and recognised replies. Keep identity
and permission checks in Server and Tools.

## Main files

[Request checks](addon-requests.ts) name the paths, validate commands and
check list and result messages. The [types](addon-requests.types.ts) follow
the checked fields so callers receive trimmed text.

## How it connects

Web and Server use the checked fields and replies, while identity and permission checks stay
in Server and Tools.

[Request events](../../../../events/tools/requests/README.md) supply command
fields. [Receipts](../../../record/receipts/README.md) name the saved result.
Neither check makes a request or saves an event.

### Business logic

- Commands, lists and results are all checked against recognised fields.
- Checking a message neither sends a request nor saves an event.

<details>
<summary>Technical details</summary>

The [add-on package](../README.md) checks what a member can send and
what an administrator can return.

</details>

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-addons`
from the repository root and see the [test guide](../test/README.md).
