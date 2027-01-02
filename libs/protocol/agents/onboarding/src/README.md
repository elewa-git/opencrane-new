# Setup pages and HTTP paths

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about assistants](../../README.md) › [Personal setup pages and routes](../README.md) › Setup pages and HTTP paths

**Defining setup pages and addresses**

Receive name or identifier → **Check name or build address** → Return result to caller

The website and server must agree on a member's next setup step and where each request goes.
These source files hold the shared page names, welcome states and request addresses. They do
not send requests, open screens or grant access.

## What it is responsible for

Keep page choices separate from URLs. Share the saved welcome states and
give each request one path, including lookups by revision or command ID.

## Main files

- [entry.ts](entry.ts) checks the next page and names the saved welcome states.
- [routes.ts](routes.ts) gives Web and Server matching paths and encodes each identifier.

## How it connects

The website uses a checked page name to choose a local screen, and the progress code uses
the welcome states when reading saved answers.

The [Web entry check](../../../../../apps/web/state/onboarding/entry.ts) maps
page names to local addresses. [Progress](../../progress/README.md) uses
the saved states when reading answers. Neither contract sends a request.

<details>
<summary>Technical details</summary>

[Onboarding](../README.md) gives Server and Web the same names for
the next screen and the requests it sends.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/onboarding/test`
from the repository root. The [test guide](../test/README.md) describes the page choices.
