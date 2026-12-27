# Setup pages and HTTP paths

[Onboarding](../README.md) gives Server and Web the same names for
the next screen and the requests it sends.

## What it is responsible for

Keep page choices separate from URLs. Share the saved welcome states and
give each request one path, including lookups by revision or command ID.

## Main files

- [entry.ts](entry.ts) checks the next page and names the saved welcome states.
- [routes.ts](routes.ts) gives Web and Server matching paths and encodes each identifier.

## How it connects

The [Web entry check](../../../../../apps/web/state/onboarding/entry.ts) maps
page names to local addresses. [Progress](../../progress/README.md) uses
the saved states when reading answers. Neither contract sends a request.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/onboarding/test`
from the repository root. The [test guide](../test/README.md) describes the page choices.
